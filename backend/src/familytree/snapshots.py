"""User-directed portable snapshot exchange through a local/synced directory.

No cloud credentials, live database syncing, remote API, or automatic deletion.
A snapshot is a data-only portable ZIP plus a size/hash sidecar published last.
"""
import argparse
import hashlib
import json
import os
import re
import tempfile
from datetime import datetime,timezone
from pathlib import Path
from uuid import UUID,uuid4
from platformdirs import user_data_path
from .portable import write_archive,import_archive,MAX_ARCHIVE
from .storage import Archives,StoreError

NAME=re.compile(r"familytree-[a-f0-9-]{36}-\d{8}T\d{6}Z-[a-f0-9]{12}\.familytree\.zip")
MAX_SIDECAR=8192

def hash_file(path: Path):
    digest=hashlib.sha256()
    size=0
    with path.open("rb") as stream:
        while chunk:=stream.read(1024*1024):
            size+=len(chunk)
            if size>MAX_ARCHIVE+1024*1024:
                raise StoreError("snapshot_size","Snapshot exceeds portable archive limit",413)
            digest.update(chunk)
    return size,digest.hexdigest()

def external_folder(store: Archives,folder: Path):
    folder=folder.expanduser().resolve(strict=True)
    if not folder.is_dir() or folder==store.root or store.root in folder.parents or folder in store.root.parents:
        raise StoreError("snapshot_path","Select a separate folder outside FamilyTree's data directory",422)
    return folder

def publish_snapshot(store: Archives,pid: UUID,folder: Path):
    folder=external_folder(store,folder)
    store.path(pid)
    stamp=datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    name=f"familytree-{pid}-{stamp}-{uuid4().hex[:12]}.familytree.zip"
    archive=folder/name
    sidecar=folder/(name+".manifest.json")
    # Build in a separate staging directory in the selected destination.
    # A sync client might copy staging files too, but readers only accept the
    # final sidecar and a matching complete ZIP.
    with tempfile.TemporaryDirectory(prefix=".familytree-stage-",dir=folder) as temp:
        tmp=Path(temp)/"archive.tmp"
        write_archive(store,pid,tmp)
        size,digest=hash_file(tmp)
        with tmp.open("rb+") as f:
            os.fsync(f.fileno())
        info={"format":"FamilyTreeSnapshot","version":1,"archive":name,
              "size":size,"sha256":digest,"created_utc":stamp,"project_id":str(pid)}
        manifest=Path(temp)/"manifest.tmp"
        with manifest.open("w",encoding="utf-8") as f:
            json.dump(info,f,ensure_ascii=False,sort_keys=True)
            f.flush()
            os.fsync(f.fileno())
        if archive.exists() or sidecar.exists():
            raise StoreError("snapshot_exists","Snapshot already exists",409)
        tmp.rename(archive)
        manifest.rename(sidecar)
    return {"filename":name,"manifest":sidecar.name,"size":size,"sha256":digest}

def read_sidecar(store: Archives,sidecar: Path):
    if sidecar.is_symlink():
        raise StoreError("snapshot_path","Symbolic link is not accepted",422)
    folder=external_folder(store,sidecar.parent)
    sidecar=folder/sidecar.name
    try:
        with sidecar.open("rb") as f:
            raw=f.read(MAX_SIDECAR+1)
        if len(raw)>MAX_SIDECAR:
            raise ValueError("Manifest too large")
        info=json.loads(raw)
        name=info["archive"]
        if info["format"]!="FamilyTreeSnapshot" or info["version"]!=1 or not NAME.fullmatch(name):
            raise ValueError("Unknown snapshot")
        if sidecar.name!=name+".manifest.json":
            raise ValueError("Manifest name mismatch")
        if type(info["size"]) is not int or not 0<info["size"]<=MAX_ARCHIVE+1024*1024 or not re.fullmatch(r"[a-f0-9]{64}",info["sha256"]):
            raise ValueError("Invalid size or digest")
        archive=folder/name
        if archive.is_symlink() or not archive.is_file():
            raise ValueError("Snapshot missing")
    except (ValueError,KeyError,TypeError,OSError,AttributeError,UnicodeError) as exc:
        raise StoreError("snapshot_invalid","Invalid or incomplete snapshot",422) from exc
    return info,archive

def verify_snapshot(store: Archives,sidecar: Path):
    info,archive=read_sidecar(store,sidecar)
    size,digest=hash_file(archive)
    if size!=info["size"] or digest!=info["sha256"]:
        raise StoreError("snapshot_checksum","Snapshot is incomplete or damaged",422)
    return {"filename":archive.name,"size":size,"sha256":digest}

def restore_snapshot(store: Archives,sidecar: Path,name: str|None=None):
    info,archive=read_sidecar(store,sidecar)
    # Copy to a private local temporary file before validation/import; cloud
    # sync may replace the source while a user is restoring it.
    with tempfile.TemporaryDirectory(prefix=".snapshot-",dir=store.root) as temp:
        local=Path(temp)/"archive.zip"
        digest=hashlib.sha256()
        size=0
        with archive.open("rb") as source,local.open("wb") as target:
            while chunk:=source.read(1024*1024):
                size+=len(chunk)
                if size>info["size"]:
                    raise StoreError("snapshot_checksum","Snapshot changed during restore",422)
                digest.update(chunk)
                target.write(chunk)
        if size!=info["size"] or digest.hexdigest()!=info["sha256"]:
            raise StoreError("snapshot_checksum","Snapshot is incomplete or damaged",422)
        return import_archive(store,local,name)

def main():
    parser=argparse.ArgumentParser(description="FamilyTree portable snapshot exchange")
    parser.add_argument("--data-dir",type=Path,default=user_data_path("FamilyTree")/"projects")
    sub=parser.add_subparsers(dest="op",required=True)
    save=sub.add_parser("save")
    save.add_argument("project",type=UUID)
    save.add_argument("folder",type=Path)
    sub.add_parser("verify").add_argument("manifest",type=Path)
    restore=sub.add_parser("restore")
    restore.add_argument("manifest",type=Path)
    restore.add_argument("--name")
    args=parser.parse_args()
    store=Archives(args.data_dir)
    try:
        if args.op=="save":
            result=publish_snapshot(store,args.project,args.folder)
        elif args.op=="verify":
            result=verify_snapshot(store,args.manifest)
        else:
            result=restore_snapshot(store,args.manifest,args.name)
        print(json.dumps(result,ensure_ascii=False,indent=2))
    except (StoreError,OSError) as exc:
        parser.exit(1,(exc.code if isinstance(exc,StoreError) else type(exc).__name__)+": "+str(exc)+"\n")

if __name__=="__main__":
    main()
