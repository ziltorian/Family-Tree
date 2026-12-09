"""Machine-local, read-only matching of managed media to approved originals.

Bindings are hints keyed by content hash, not archive records or proof that a
file remains available. Never remove the managed copy or trust a filename.
"""
import hashlib
import json
import os
from pathlib import Path,PurePosixPath
import stat
from uuid import UUID
from pydantic import BaseModel,ConfigDict,Field
from .storage import Archives,StoreError
from .preferences import Preferences
from .local_library import LocalLibrary,reparse
from .media import MAX_MEDIA

MAX_CANDIDATES=500
MAX_HASH_BYTES=128*1024*1024
MAX_MATCHES=30

class SourceRoot(BaseModel):
    model_config=ConfigDict(extra="forbid")
    root: str=Field(min_length=1,max_length=4096)

class SourceBinding(SourceRoot):
    relative: str=Field(min_length=1,max_length=4096)

def asset_identity(store:Archives,pid:UUID,rid:UUID):
    with store.connection(pid) as db:
        row=db.execute("SELECT data FROM records WHERE id=? AND deleted=0",(str(rid),)).fetchone()
        if row is None:raise StoreError("record_missing","Record not found",404)
        record=json.loads(row["data"])
        h=record.get("asset_hash")
        asset=db.execute("SELECT size,mime FROM assets WHERE hash=?",(h,)).fetchone()
        if not h or not asset:raise StoreError("asset_missing","Media identity unavailable",404)
        return {"hash":h,"size":asset["size"],"mime":asset["mime"],"name":record.get("original_name","")}

def approved_library(store,root):
    if root not in Preferences(store).media_roots()["roots"]:
        raise StoreError("media_root","Select a folder approved in Settings",403)
    return LocalLibrary(Path(root),store.root)

def binding_table(db):
    db.execute("""CREATE TABLE IF NOT EXISTS media_sources (
        hash TEXT PRIMARY KEY,root TEXT NOT NULL,relative TEXT NOT NULL
    )""")

def saved_binding(store,identity):
    with Preferences(store).connection() as db:
        binding_table(db)
        row=db.execute("SELECT root,relative FROM media_sources WHERE hash=?",(identity["hash"],)).fetchone()
        return dict(zip(("root","relative"),row)) if row else None

def verify_file(library,relative,identity):
    rel=PurePosixPath(relative)
    if (rel.is_absolute() or rel.as_posix()!=relative or not rel.parts or
        any(p in (".","..") or ":" in p or "\\" in p for p in rel.parts)):
        raise StoreError("media_path","Invalid relative source path",422)
    path=library.root.joinpath(*rel.parts)
    try:
        # Refuse symlinks and junctions in every ancestor, including root.
        if any(reparse(p.lstat()) for p in [path,*path.parents]):
            raise StoreError("media_path","Link or reparse point rejected",403)
        if not path.resolve(strict=True).is_relative_to(library.root):
            raise StoreError("media_path","File outside approved root",403)
        before=path.lstat()
        if not stat.S_ISREG(before.st_mode):
            raise StoreError("media_path","Not a regular file",422)
        if before.st_size!=identity["size"] or not 0<before.st_size<=MAX_MEDIA:
            raise StoreError("media_changed","File size does not match",409)
        def stamp(s):return s.st_dev,s.st_ino,s.st_size,s.st_mtime_ns,s.st_ctime_ns
        flags=os.O_RDONLY|getattr(os,"O_BINARY",0)|getattr(os,"O_NOFOLLOW",0)|getattr(os,"O_NONBLOCK",0)
        h=hashlib.sha256()
        with os.fdopen(os.open(path,flags),"rb") as source:
            current=os.fstat(source.fileno())
            if not stat.S_ISREG(current.st_mode) or stamp(current)!=stamp(before):
                raise StoreError("media_changed","File changed during verification",409)
            count=0
            while chunk:=source.read(65536):
                count+=len(chunk)
                if count>before.st_size:raise StoreError("media_changed","File changed during verification",409)
                h.update(chunk)
            if count!=before.st_size or stamp(os.fstat(source.fileno()))!=stamp(before):
                raise StoreError("media_changed","File changed during verification",409)
        if h.hexdigest()!=identity["hash"]:
            raise StoreError("media_changed","Content hash does not match",409)
    except FileNotFoundError as exc:
        raise StoreError("media_missing","Original not found",404) from exc
    except (OSError,ValueError,RuntimeError) as exc:
        raise StoreError("media_unavailable","Original cannot be read",403) from exc
    return {"relative":relative,"size":identity["size"]}

def status(store,pid,rid):
    identity=asset_identity(store,pid,rid)
    binding=saved_binding(store,identity)
    if not binding:return {"state":"unlinked","binding":None}
    if binding["root"] not in Preferences(store).media_roots()["roots"]:
        return {"state":"not_approved","binding":binding}
    try:
        library=approved_library(store,binding["root"])
        verify_file(library,binding["relative"],identity)
        state="available"
    except StoreError as exc:
        state={"media_missing":"missing","media_changed":"changed","media_path":"unavailable","local_library":"unavailable"}.get(exc.code,"unavailable")
    return {"state":state,"binding":binding}

def search(store,pid,rid,root):
    identity=asset_identity(store,pid,rid)
    library=approved_library(store,root)
    report=library.scan()
    # Prefer the original basename, then exact size even if renamed.
    candidates=sorted((v for v in library.items.values() if v["size"]==identity["size"]),
        key=lambda v:(Path(v["relative"]).name.casefold()!=identity["name"].casefold(),v["relative"]))
    matches=[];checked=0;spent=0;errors=0;limited=False
    for item in candidates:
        if checked>=MAX_CANDIDATES or spent+item["size"]>MAX_HASH_BYTES or len(matches)>=MAX_MATCHES:
            limited=True;break
        checked+=1;spent+=item["size"]
        try:
            verified=verify_file(library,item["relative"],identity)
            matches.append(verified)
        except StoreError as exc:
            if exc.code!="media_changed":errors+=1
    return {"root":root,"matches":matches,"checked":checked,"candidates":len(candidates),
            "bytes_checked":spent,"complete":report["complete"] and not limited and not errors,
            "errors":report["errors"]+errors}

def bind(store,pid,rid,body):
    identity=asset_identity(store,pid,rid)
    library=approved_library(store,body.root)
    verify_file(library,body.relative,identity)
    # A local hint only: no asset or archive revision mutation.
    with Preferences(store).connection() as db:
        binding_table(db)
        db.execute("BEGIN IMMEDIATE")
        if body.root not in Preferences._read_roots(db):
            raise StoreError("media_root","Folder is no longer approved",403)
        db.execute("""INSERT INTO media_sources VALUES (?,?,?) ON CONFLICT(hash)
                      DO UPDATE SET root=excluded.root,relative=excluded.relative""",
                   (identity["hash"],body.root,body.relative))
    return {"state":"available","binding":{"root":body.root,"relative":body.relative}}

def unbind(store,pid,rid):
    identity=asset_identity(store,pid,rid)
    with Preferences(store).connection() as db:
        binding_table(db)
        db.execute("DELETE FROM media_sources WHERE hash=?",(identity["hash"],))
    return {"state":"unlinked","binding":None}
