"""Legacy imports and verified backup restoration into a new archive."""
import gzip
import hashlib
import io
import json
import math
import re
import sqlite3
import tempfile
from collections import defaultdict
from datetime import date
from pathlib import Path
from uuid import UUID, uuid4
from .domain import PersonInput, Position
from .storage import Archives, StoreError, SCHEMA_VERSION, encode, migrate_v1, migrate_v2, migrate_v3, migrate_v4, migrate_v5, migrate_v6, migrate_v7

MAX_UPLOAD = 20 * 1024 * 1024
MAX_JSON = 64 * 1024 * 1024
MAX_NODES = 5000
MAX_EDGES = 15000
BACKUP_NAME = re.compile(r"\d{8}T\d{6}-[a-f0-9]{10}\.sqlite\Z")

def bad(message):
    return StoreError("invalid_legacy", message)

def unique_object(pairs):
    result = {}
    for k, v in pairs:
        if k in result:
            raise bad("Duplicate JSON object key")
        result[k] = v
    return result

def reject_constant(value):
    raise bad("Non-finite JSON value")

def finite_float(value):
    number=float(value)
    if not math.isfinite(number):
        raise bad("Non-finite JSON value")
    return number

def as_text(value, limit=20000):
    if value is None:
        return ""
    text = value if isinstance(value, str) else encode(value)
    return text[:limit]

def canonical_id(value):
    try:
        return str(UUID(str(value)))
    except (ValueError, TypeError, AttributeError):
        return None

def legacy_date(value):
    text = as_text(value, 300).strip()
    if not text:
        return None
    try:
        normalized = date.fromisoformat(text).isoformat()
        if normalized == text:
            return {"precision":"exact","start":normalized,"original_text":text}
    except ValueError:
        pass
    return {"precision":"year" if re.fullmatch(r"\d{4}", text) else "about","original_text":text}

def parse_legacy(raw: bytes):
    if not raw or len(raw) > MAX_UPLOAD:
        raise StoreError("upload_size", "Legacy file must be 1 byte to 20 MiB", 413)
    try:
        if raw.startswith(b"\x1f\x8b"):
            with gzip.GzipFile(fileobj=io.BytesIO(raw)) as source:
                content = source.read(MAX_JSON + 1)
        else:
            content = raw
        if len(content) > MAX_JSON:
            raise StoreError("upload_size", "Expanded JSON exceeds 64 MiB", 413)
        data = json.loads(content.decode("utf-8-sig"), object_pairs_hook=unique_object, parse_constant=reject_constant, parse_float=finite_float)
    except (OSError, EOFError, UnicodeError, ValueError, RecursionError) as exc:
        raise bad("Invalid JSON or gzip archive") from exc
    if not isinstance(data, dict) or not isinstance(data.get("nodes"), list) or not isinstance(data.get("edges"), list):
        raise bad("Expected legacy graph with nodes and edges")
    if len(data["nodes"]) > MAX_NODES or len(data["edges"]) > MAX_EDGES:
        raise StoreError("upload_size", "Too many legacy nodes or relationships", 413)
    warnings = []
    warning_count = 0
    def warn(message):
        nonlocal warning_count
        warning_count += 1
        if len(warnings) < 100:
            warnings.append(message)
    people, positions, relations = {}, {}, []
    recognized = {"имя":"given_names","фамилия":"family_name","дата рождения":"birth","дата смерти":"death"}
    for i, node in enumerate(data["nodes"]):
        if not isinstance(node, dict) or node.get("type", "person") != "person":
            warn(f"Node {i}: non-person or malformed; original retained")
            continue
        pid = canonical_id(node.get("id"))
        if not pid or pid in people:
            warn(f"Node {i}: invalid or duplicate UUID; original retained")
            continue
        person = {"fields":[]}
        fields = node.get("fields", [])
        if not isinstance(fields, list):
            fields = []
            warn(f"Node {i}: invalid fields")
        for f in fields:
            if not isinstance(f, dict):
                warn(f"Node {i}: malformed field")
                continue
            label = as_text(f.get("key"),200).strip() or "Поле"
            value = f.get("value")
            key = recognized.get(label.casefold())
            if key and key not in person:
                person[key] = legacy_date(value) if key in ("birth","death") else as_text(value,300)
            elif len(person["fields"]) < 200:
                kind = f.get("type","text")
                person["fields"].append({"label":label,"value":as_text(value),"kind":kind if kind in ("text","key_value","text_with_title") else "text"})
            else:
                warn(f"Node {i}: field limit exceeded; original retained")
        people[pid] = PersonInput.model_validate(person).model_dump(mode="json")
        try:
            pos = node.get("position") or {}
            p = Position(id=pid,x=pos.get("x",0),y=pos.get("y",0))
            positions[pid] = (p.x,p.y)
        except (ValueError, TypeError, AttributeError):
            warn(f"Node {i}: invalid position reset")
    seen_ids, seen_pairs = set(), set()
    descendants = defaultdict(set)
    def reaches(start, target):
        visited, stack = set(), [start]
        while stack:
            current = stack.pop()
            if current == target:
                return True
            if current in visited:
                continue
            visited.add(current)
            stack.extend(descendants[current]-visited)
        return False
    for i, edge in enumerate(data["edges"]):
        if not isinstance(edge, dict):
            warn(f"Edge {i}: malformed; original retained")
            continue
        eid,a,b = (canonical_id(edge.get(k)) for k in ("id","source_id","target_id"))
        kind = {"parent-child":"parent","spouse":"partner"}.get(str(edge.get("type")))
        if not eid or eid in seen_ids or a not in people or b not in people or a==b or not kind:
            warn(f"Edge {i}: unsupported/invalid relation; original retained")
            continue
        if kind=="partner":
            a,b=sorted((a,b))
        pair=(a,b,kind)
        if pair in seen_pairs or (kind=="parent" and reaches(b,a)):
            warn(f"Edge {i}: duplicate or ancestry cycle; original retained")
            continue
        if kind=="parent":
            descendants[a].add(b)
        seen_ids.add(eid)
        seen_pairs.add(pair)
        relations.append((eid,a,b,kind,"unspecified",""))
    metadata = data.get("metadata")
    name = as_text(metadata.get("name"),200).strip() if isinstance(metadata,dict) else ""
    report = {"sha256":hashlib.sha256(raw).hexdigest(),"suggested_name":name or "Импортированный архив",
              "source_nodes":len(data["nodes"]),"source_edges":len(data["edges"]),
              "people":len(people),"relationships":len(relations),
              "unmapped_nodes":len(data["nodes"])-len(people),"unmapped_edges":len(data["edges"])-len(relations),
              "warning_count":warning_count,"warnings":warnings,"original_preserved":True}
    return report,people,positions,relations

def preview_legacy(raw: bytes):
    return parse_legacy(raw)[0]

def import_legacy(store: Archives, raw: bytes, expected_hash: str, name: str | None):
    report,people,positions,relations=parse_legacy(raw)
    if expected_hash != report["sha256"]:
        raise StoreError("import_changed","The file differs from preview",409)
    name = (name or report["suggested_name"]).strip()
    if not name or len(name)>200:
        raise StoreError("invalid_name","Invalid project name")
    # Build in a hidden temporary root. Publish only after the whole transaction commits.
    with tempfile.TemporaryDirectory(prefix=".import-",dir=store.root) as temp:
        staged=Archives(Path(temp))
        project=staged.create(name)
        pid=UUID(project["id"])
        with staged.connection(pid,write=True) as db:
            db.execute("CREATE TABLE legacy_source (sha256 TEXT PRIMARY KEY, content BLOB NOT NULL, report TEXT NOT NULL)")
            db.execute("INSERT INTO legacy_source VALUES (?,?,?)",(expected_hash,raw,encode(report)))
            db.executemany("INSERT INTO people(id,data) VALUES (?,?)",[(k,encode(v)) for k,v in people.items()])
            db.executemany("INSERT INTO positions VALUES (?,?,?)",[(k,x,y) for k,(x,y) in positions.items()])
            db.executemany("INSERT INTO relationships VALUES (?,?,?,?,?,?)",relations)
            db.execute("UPDATE project SET revision=1")
        (staged.root/str(pid)).rename(store.root/str(pid))
    return {"project":{**project,"revision":1},"report":report}

def original_source(store: Archives, pid: UUID):
    with store.connection(pid) as db:
        if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='legacy_source'").fetchone():
            raise StoreError("source_missing","No legacy source in this archive",404)
        row=db.execute("SELECT content FROM legacy_source").fetchone()
        if row is None:
            raise StoreError("source_missing","No legacy source in this archive",404)
        return bytes(row[0])

def backup_folder(store: Archives, pid: UUID):
    store.path(pid)
    parent=store.root/".backups"
    folder=parent/str(pid)
    if parent.is_symlink() or folder.is_symlink():
        raise StoreError("invalid_path","Unsafe backup path",403)
    return folder

def list_backups(store: Archives, pid: UUID):
    folder=backup_folder(store,pid)
    if not folder.is_dir():
        return []
    return [{"filename":p.name,"size":p.stat().st_size} for p in sorted(folder.iterdir(),reverse=True)
            if BACKUP_NAME.fullmatch(p.name) and not p.is_symlink() and p.is_file()]

def restore_backup(store: Archives, pid: UUID, filename: str, name: str):
    if not BACKUP_NAME.fullmatch(filename):
        raise StoreError("invalid_path","Invalid backup filename",422)
    name=name.strip()
    if not name or len(name)>200:
        raise StoreError("invalid_name","Invalid project name")
    source=backup_folder(store,pid)/filename
    if source.is_symlink() or not source.is_file():
        raise StoreError("backup_missing","Backup not found",404)
    new_id=uuid4()
    with tempfile.TemporaryDirectory(prefix=".restore-",dir=store.root) as temp:
        folder=Path(temp)/str(new_id)
        folder.mkdir()
        src=sqlite3.connect(source.as_uri()+"?mode=ro",uri=True)
        try:
            dst=sqlite3.connect(folder/"archive.sqlite")
            try:
                src.backup(dst)
                version=dst.execute("PRAGMA user_version").fetchone()[0]
                if version not in (1,2,3,4,5,6,7,SCHEMA_VERSION):
                    raise StoreError("schema_version","Unsupported backup schema",409)
                if dst.execute("PRAGMA integrity_check").fetchone()[0]!="ok" or dst.execute("PRAGMA foreign_key_check").fetchone():
                    raise StoreError("backup_invalid","Backup is damaged",422)
                row=dst.execute("SELECT id,revision FROM project").fetchone()
                if row is None or row[0]!=str(pid):
                    raise StoreError("backup_invalid","Backup belongs to another archive",422)
                dst.execute("BEGIN IMMEDIATE")
                if version==1:
                    migrate_v1(dst)
                if version in (1,2):
                    migrate_v2(dst)
                if version in (1,2,3):
                    migrate_v3(dst)
                if version in (1,2,3,4):
                    migrate_v4(dst)
                if version in (1,2,3,4,5):
                    migrate_v5(dst)
                if version<=6:
                    migrate_v6(dst)
                if version<=7:
                    migrate_v7(dst)
                dst.execute("UPDATE project SET id=?,name=?",(str(new_id),name))
                # Preserve command receipts and history: both are scoped to the new
                # project, and the snapshot contains every referenced asset and row.
                dst.commit()
                dst.execute("PRAGMA journal_mode=WAL")
                revision=row[1]
            finally:
                dst.close()
        finally:
            src.close()
        folder.rename(store.root/str(new_id))
    return {"id":str(new_id),"name":name,"revision":revision}
