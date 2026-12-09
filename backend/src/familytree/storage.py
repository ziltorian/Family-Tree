"""Versioned SQLite archives. Every command has one transaction and revision."""
import json
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from collections import Counter
from uuid import UUID, uuid4
from datetime import datetime, timezone
from pydantic import TypeAdapter,ValidationError
from .domain import Command, RecordInput,PersonInput,TypeDefinition,LinkDetails,SavedLensInput,SavedGroupInput,SavedViewInput
from .extensions import TYPES_SCHEMA,LINKS_SCHEMA,definition,usage,validate_definition,validate_values,normalized_link,endpoint_exists

SCHEMA_VERSION = 8
RECORD_SCHEMA = (
    """CREATE TABLE assets (
        hash TEXT PRIMARY KEY, mime TEXT NOT NULL, content BLOB NOT NULL,
        preview BLOB, size INTEGER NOT NULL
    )""",
    """CREATE TABLE records (
        id TEXT PRIMARY KEY, data TEXT NOT NULL,
        deleted INTEGER NOT NULL DEFAULT 0 CHECK(deleted IN (0,1))
    )""",
)
VIEW_SCHEMA = "CREATE TABLE IF NOT EXISTS saved_views (id TEXT PRIMARY KEY, data TEXT NOT NULL)"
HISTORY_SCHEMA = """CREATE TABLE history (
 seq INTEGER PRIMARY KEY AUTOINCREMENT, command_id TEXT NOT NULL UNIQUE,
 before_state TEXT NOT NULL, after_state TEXT NOT NULL,
 undone INTEGER NOT NULL DEFAULT 0 CHECK(undone IN (0,1))
)"""
LAYOUT_SCHEMA = "CREATE TABLE layouts (id TEXT PRIMARY KEY, data TEXT NOT NULL)"
SCHEMA = """
CREATE TABLE project (id TEXT PRIMARY KEY, name TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0);
CREATE TABLE people (id TEXT PRIMARY KEY, data TEXT NOT NULL, deleted INTEGER NOT NULL DEFAULT 0 CHECK(deleted IN (0,1)));
CREATE TABLE relationships (
 id TEXT PRIMARY KEY, from_id TEXT NOT NULL REFERENCES people(id), to_id TEXT NOT NULL REFERENCES people(id),
 kind TEXT NOT NULL CHECK(kind IN ('parent','partner')), subtype TEXT NOT NULL, note TEXT NOT NULL,
 CHECK(from_id <> to_id), UNIQUE(from_id,to_id,kind,subtype)
);
CREATE INDEX relationships_target ON relationships(to_id,kind);
CREATE INDEX relationships_source ON relationships(from_id,kind);
CREATE TABLE positions (id TEXT PRIMARY KEY REFERENCES people(id), x REAL NOT NULL, y REAL NOT NULL);
CREATE TABLE commands (id TEXT PRIMARY KEY, request TEXT NOT NULL, revision INTEGER NOT NULL);
""" + HISTORY_SCHEMA + ";\n" + ";\n".join(RECORD_SCHEMA) + ";\n" + LAYOUT_SCHEMA + ";\n" + TYPES_SCHEMA + ";\n" + LINKS_SCHEMA + ";\n" + VIEW_SCHEMA + ";\nPRAGMA user_version = 8;\n"

def migrate_v1(db):
    # Caller holds a write transaction. Old commands remain idempotent,
    # but cannot be undone because their original states were not recorded.
    db.execute(HISTORY_SCHEMA)
    db.execute("PRAGMA user_version=2")

def migrate_v2(db):
    for statement in RECORD_SCHEMA:
        db.execute(statement)
    db.execute("PRAGMA user_version=3")

def migrate_v3(db):
    db.execute(LAYOUT_SCHEMA)
    db.execute("PRAGMA user_version=4")

def migrate_v4(db):
    db.execute(TYPES_SCHEMA)
    db.execute(LINKS_SCHEMA)
    db.execute("PRAGMA user_version=5")

def migrate_v5(db):
    if "details" not in {r[1] for r in db.execute("PRAGMA table_info(custom_links)")}:
        db.execute("ALTER TABLE custom_links ADD COLUMN details TEXT NOT NULL DEFAULT '{}'")
    db.execute("PRAGMA user_version=6")

def migrate_v6(db):
    db.execute(VIEW_SCHEMA)
    db.execute('PRAGMA user_version=7')

def migrate_v7(db):
    # Appearance is an additive key inside person JSON; no data rewrite is needed.
    db.execute('PRAGMA user_version=8')

class StoreError(Exception):
    def __init__(self, code: str, message: str, status: int = 422):
        super().__init__(message)
        self.code, self.status = code, status

def encode(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)

def person_data(raw):
    data=json.loads(raw)
    color=data.pop("avatar_color",None)
    return {**PersonInput.model_validate(data).model_dump(mode="json"),"avatar_color":color}

class Archives:
    def __init__(self, root: Path):
        self.root = root.resolve()
        self.root.mkdir(parents=True, exist_ok=True)

    def path(self, project_id: UUID) -> Path:
        folder = self.root / str(project_id)
        path = folder / "archive.sqlite"
        if folder.is_symlink() or path.is_symlink() or not path.is_file():
            raise StoreError("project_missing", "Project not found", 404)
        return path

    @contextmanager
    def connection(self, project_id: UUID, write=False):
        db = sqlite3.connect(self.path(project_id).as_uri() + "?mode=rw", uri=True, timeout=5, isolation_level=None)
        db.row_factory = sqlite3.Row
        try:
            db.execute("PRAGMA foreign_keys=ON")
            db.execute("PRAGMA busy_timeout=5000")
            version = db.execute("PRAGMA user_version").fetchone()[0]
            if version in (1,2,3,4,5,6,7):
                db.execute("BEGIN IMMEDIATE")
                version = db.execute("PRAGMA user_version").fetchone()[0]
                if version in (1,2,3,4,5,6,7):
                    self.backup(project_id)
                    if version == 1:
                        migrate_v1(db)
                    if version in (1,2):
                        migrate_v2(db)
                    if version in (1,2,3):
                        migrate_v3(db)
                    if version in (1,2,3,4):
                        migrate_v4(db)
                    if version<=5:
                        migrate_v5(db)
                    if version <= 6:
                        migrate_v6(db)
                    if version <= 7:
                        migrate_v7(db)
                db.commit()
                version = db.execute("PRAGMA user_version").fetchone()[0]
            if version != SCHEMA_VERSION:
                raise StoreError("schema_version", "Unsupported archive schema", 409)
            db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
            yield db
            db.commit()
        except BaseException:
            db.rollback()
            raise
        finally:
            db.close()

    def create(self, name: str):
        name = name.strip()
        if not name:
            raise StoreError("invalid_name", "Project name is required")
        project_id = uuid4()
        folder = self.root / str(project_id)
        staging = self.root / (".new-" + str(project_id))
        staging.mkdir()
        try:
            db = sqlite3.connect(staging / "archive.sqlite")
            try:
                db.execute("PRAGMA journal_mode=WAL")
                db.execute("PRAGMA foreign_keys=ON")
                db.executescript(SCHEMA)
                db.execute("INSERT INTO project(id,name) VALUES (?,?)", (str(project_id), name))
                db.commit()
            finally:
                db.close()
            staging.rename(folder)
        except BaseException:
            import shutil
            shutil.rmtree(staging, ignore_errors=True)
            raise
        return {"id": str(project_id), "name": name, "revision": 0}

    def list(self):
        projects = []
        unavailable = 0
        for folder in sorted(self.root.iterdir()):
            if folder.is_symlink() or not folder.is_dir() or folder.name.startswith("."):
                continue
            try:
                project_id = UUID(folder.name)
                if str(project_id) != folder.name:
                    continue
            except ValueError:
                continue
            try:
                with self.connection(project_id) as db:
                    row = db.execute("SELECT id,name,revision FROM project").fetchone()
                    if row is None or row["id"] != folder.name:
                        raise StoreError("invalid_project", "Invalid project")
                    projects.append(dict(row))
            except (StoreError, sqlite3.Error):
                unavailable += 1
        return {"projects": projects, "unavailable": unavailable}

    def graph(self, project_id: UUID):
        with self.connection(project_id) as db:
            project = dict(db.execute("SELECT id,name,revision FROM project").fetchone())
            people = [{"id": row["id"], **person_data(row["data"]),
                       "position": {"x": row["x"] or 0, "y": row["y"] or 0}}
                      for row in db.execute("SELECT p.id,p.data,v.x,v.y FROM people p LEFT JOIN positions v ON p.id=v.id WHERE p.deleted=0 ORDER BY p.rowid")]
            relationships = [dict(row) for row in db.execute(
                "SELECT r.* FROM relationships r JOIN people a ON a.id=r.from_id JOIN people b ON b.id=r.to_id WHERE a.deleted=0 AND b.deleted=0 ORDER BY r.rowid")]
            deleted = [{"id": row["id"], **person_data(row["data"])}
                       for row in db.execute("SELECT id,data FROM people WHERE deleted=1 ORDER BY rowid")]
            can_undo = db.execute("SELECT 1 FROM history WHERE undone=0 LIMIT 1").fetchone() is not None
            can_redo = db.execute("SELECT 1 FROM history WHERE undone=1 LIMIT 1").fetchone() is not None
            records = [{"id":r["id"], "links":[], "faces":[], "claim_key":"", "claim_status":"unverified", "custom_type_id":None,"custom_values":{},"position":None,"geo":None,"transcript":"", **json.loads(r["data"])} for r in db.execute("SELECT id,data FROM records WHERE deleted=0 ORDER BY rowid")]
            deleted_records = [{"id":r["id"], "links":[], "faces":[], "claim_key":"", "claim_status":"unverified", "custom_type_id":None,"custom_values":{},"position":None,"geo":None,"transcript":"", **json.loads(r["data"])} for r in db.execute("SELECT id,data FROM records WHERE deleted=1 ORDER BY rowid")]
            layouts = [{"id":r["id"], "record_positions":[], **json.loads(r["data"])} for r in db.execute("SELECT * FROM layouts ORDER BY rowid")]
            all_custom_links=[{**dict(r),"details":LinkDetails.model_validate_json(r["details"]).model_dump(mode="json")} for r in db.execute("SELECT * FROM custom_links ORDER BY rowid")]
            counts=Counter(r["custom_type_id"] for r in records+deleted_records if r.get("custom_type_id"))
            counts.update(r["type_id"] for r in all_custom_links)
            types=[{"id":r["id"],**json.loads(r["data"]),"usage_count":counts[r["id"]]} for r in db.execute("SELECT * FROM extension_types ORDER BY rowid")]
            active_people={p["id"] for p in people};active_records={r["id"] for r in records}
            active={"person":active_people,"record":active_records}
            custom_links=[r for r in all_custom_links if r["from_id"] in active[r["from_kind"]] and r["to_id"] in active[r["to_kind"]]]
            views=[{"id":row["id"],**TypeAdapter(SavedViewInput).validate_json(row["data"]).model_dump(mode="json")} for row in db.execute("SELECT * FROM saved_views ORDER BY rowid")]
            return {**project, "saved_views":views,"types":types,"custom_links":custom_links,"layouts":layouts, "people": people, "relationships": relationships, "deleted_people": deleted,
                    "records":records,"deleted_records":deleted_records,
                    "can_undo": can_undo, "can_redo": can_redo}

    @staticmethod
    def active(db, person_id: str):
        if db.execute("SELECT 1 FROM people WHERE id=? AND deleted=0", (person_id,)).fetchone() is None:
            raise StoreError("person_missing", "Active person not found", 404)

    @staticmethod
    def position(db, p):
        db.execute("INSERT INTO positions(id,x,y) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET x=excluded.x,y=excluded.y",
                   (str(p.id), p.x, p.y))

    @staticmethod
    def targets(command):
        if command.op in ("add_view","update_view","delete_view"):
            return [("saved_views",str(command.id))]
        if command.op in ("add_type","update_type","delete_type"):
            return [("extension_types",str(command.id))]
        if command.op in ("add_custom_link","update_custom_link","delete_custom_link"):
            return [("custom_links",str(command.id))]+([("extension_types",str(command.link.type_id))] if getattr(command,"new_type",None) else [])
        if command.op=="move_graph":
            return [("positions",str(p.id)) for p in command.people]+[("records",str(p.id)) for p in command.records]
        if command.op=="add_person_from_record":
            return [("people",str(command.id)),("positions",str(command.id)),("records",str(command.record_id))]
        if command.op == "add_connected_person":
            return [("people",str(command.id)),("positions",str(command.id)),("relationships",str(command.relationship_id))]
        if command.op == "add_person":
            return [("people",str(command.id)),("positions",str(command.id))]
        if command.op in ("update_person","set_person_avatar_color","delete_person","restore_person"):
            return [("people",str(command.id))]
        if command.op=="add_union_child":
            return [("relationships",str(p.id)) for p in command.parents]
        if command.op in ("add_relationship","update_relationship","delete_relationship"):
            return [("relationships",str(command.id))]
        if command.op in ("add_record","update_record","delete_record","restore_record"):
            return [("records",str(command.id))]
        if command.op in ("add_layout","update_layout","delete_layout"):
            return [("layouts",str(command.id))]
        if command.op == "import_photos":
            return [("records",str(p.id)) for p in command.photos]
        if command.op == "move_people":
            return [("positions",str(p.id)) for p in command.positions]
        return []

    @staticmethod
    def capture(db, targets):
        result = []
        for table, row_id in targets:
            # Table names originate from targets(), never from request values.
            row = db.execute(f"SELECT * FROM {table} WHERE id=?", (row_id,)).fetchone()
            result.append({"table":table,"id":row_id,"row":dict(row) if row else None})
        return result

    @staticmethod
    def apply_state(db, state):
        columns = {
            "extension_types":("id","data"),
            "custom_links":("id","type_id","from_kind","from_id","to_kind","to_id","note","details"),
            "people":("id","data","deleted"),
            "records":("id","data","deleted"),
            "layouts":("id","data"),
            "saved_views":("id","data"),
            "positions":("id","x","y"),
            "relationships":("id","from_id","to_id","kind","subtype","note"),
        }
        for item in state:
            if item["table"] not in columns:
                raise StoreError("history_invalid","Invalid history record",500)
            row = item["row"]
            if item["table"]=="custom_links" and row is not None and "details" not in row:
                row["details"]="{}"  # pre-v6 undo receipts
            if row is not None and (set(row) != set(columns[item["table"]]) or row["id"] != item["id"]):
                raise StoreError("history_invalid","Invalid history row",500)
        for table in ("saved_views","custom_links","layouts","records","relationships","positions","people","extension_types"):
            for item in state:
                if item["table"]==table and item["row"] is None:
                    db.execute(f"DELETE FROM {table} WHERE id=?",(item["id"],))
        for table in ("extension_types","people","positions","relationships","records","layouts","custom_links","saved_views"):
            cols = columns[table]
            assignments = ",".join(f"{col}=excluded.{col}" for col in cols if col!="id")
            placeholders = ",".join("?" for _ in cols)
            for item in state:
                if item["table"]==table and item["row"] is not None:
                    row=item["row"]
                    db.execute(f"INSERT INTO {table} ({','.join(cols)}) VALUES ({placeholders}) ON CONFLICT(id) DO UPDATE SET {assignments}",
                               tuple(row[col] for col in cols))

    @classmethod
    def undo_redo(cls, db, op):
        if op == "undo":
            row = db.execute("SELECT seq,before_state AS state FROM history WHERE undone=0 ORDER BY seq DESC LIMIT 1").fetchone()
        else:
            row = db.execute("SELECT seq,after_state AS state FROM history WHERE undone=1 ORDER BY seq ASC LIMIT 1").fetchone()
        if row is None:
            raise StoreError("history_empty","No action to "+op,409)
        cls.apply_state(db,json.loads(row["state"]))
        db.execute("UPDATE history SET undone=? WHERE seq=?",(int(op=="undo"),row["seq"]))

    def apply(self, project_id: UUID, command: Command):
        request = encode(command.model_dump(mode="json"))
        command_id = str(command.command_id)
        with self.connection(project_id, write=True) as db:
            previous = db.execute("SELECT request,revision FROM commands WHERE id=?", (command_id,)).fetchone()
            if previous:
                if previous["request"] != request:
                    # Old receipts may omit additive JSON defaults. Normalize
                    # through the same command model before comparing.
                    try:
                        normalized=encode(TypeAdapter(Command).validate_json(previous["request"]).model_dump(mode="json"))
                    except ValidationError:
                        normalized=None
                    if normalized!=request:
                        raise StoreError("command_reused", "Command ID already used with another payload", 409)
                return {"revision": previous["revision"], "command_id": command_id}
            revision = db.execute("SELECT revision FROM project").fetchone()[0]
            if revision != command.expected_revision:
                raise StoreError("revision_conflict", "Project changed; reload before retrying", 409)
            op = command.op
            merge=None
            if op=="merge_person":
                from .merge_people import plan_merge
                try:merge=plan_merge(db,command)
                except ValueError as exc:raise StoreError("merge_invalid",str(exc),422) from exc
            targets = [(item["table"],item["id"]) for item in merge] if merge is not None else self.targets(command)
            before = self.capture(db,targets)
            try:
                if op in ("undo","redo"):
                    self.undo_redo(db,op)
                elif op=="merge_person":
                    self.apply_state(db,merge)
                elif op in ("add_type","update_type"):
                    prior=definition(db,command.id)
                    if (op=="add_type" and prior) or (op=="update_type" and not prior):
                        raise StoreError("type_exists","Type already exists or is missing",409)
                    if op=="add_type" and db.execute("SELECT count(*) FROM extension_types").fetchone()[0]>=500:
                        raise StoreError("type_limit","At most 500 user types")
                    validate_definition(db,command.id,command.definition,prior)
                    db.execute("INSERT INTO extension_types VALUES (?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data",
                               (str(command.id),encode(command.definition.model_dump(mode="json"))))
                elif op=="delete_type":
                    if usage(db,command.id):
                        raise StoreError("type_used","Type is used; retire it instead of deleting",409)
                    if db.execute("DELETE FROM extension_types WHERE id=?",(str(command.id),)).rowcount!=1:
                        raise StoreError("type_missing","Type not found",404)
                elif op in ("add_custom_link","update_custom_link"):
                    link=command.link
                    prior=db.execute("SELECT * FROM custom_links WHERE id=?",(str(command.id),)).fetchone()
                    if (op=="add_custom_link" and prior) or (op=="update_custom_link" and not prior):
                        raise StoreError("link_exists","Link already exists or is missing",409)
                    if command.new_type:
                        if definition(db,link.type_id) or db.execute("SELECT count(*) FROM extension_types").fetchone()[0]>=500:
                            raise StoreError("type_exists","Type ID exists or limit reached",409)
                        validate_definition(db,link.type_id,command.new_type)
                        db.execute("INSERT INTO extension_types VALUES (?,?)",(str(link.type_id),encode(command.new_type.model_dump(mode="json"))))
                    schema=definition(db,link.type_id)
                    if schema and schema.retired and (not prior or prior["type_id"]!=str(link.type_id)):
                        raise StoreError("type_retired","Retired types cannot create new links",409)
                    if not endpoint_exists(db,link.from_kind,link.from_id) or not endpoint_exists(db,link.to_kind,link.to_id):
                        raise StoreError("link_endpoint","Active endpoint not found",404)
                    old_sources=set(LinkDetails.model_validate_json(prior["details"]).source_ids) if prior else set()
                    for source in link.details.source_ids:
                        if not endpoint_exists(db,"record",source,active=source not in old_sources):
                            raise StoreError("link_source","Source material missing",422)
                    values=normalized_link(link,schema)
                    db.execute("""INSERT INTO custom_links VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
                      type_id=excluded.type_id,from_kind=excluded.from_kind,from_id=excluded.from_id,
                      to_kind=excluded.to_kind,to_id=excluded.to_id,note=excluded.note,details=excluded.details""",(str(command.id),*values))
                elif op=="delete_custom_link":
                    if db.execute("DELETE FROM custom_links WHERE id=?",(str(command.id),)).rowcount!=1:
                        raise StoreError("link_missing","Custom link not found",404)
                elif op in ("add_person","add_connected_person","add_person_from_record"):
                    db.execute("INSERT INTO people(id,data) VALUES (?,?)",
                               (str(command.id), encode(command.person.model_dump(mode="json"))))
                    if command.position:
                        self.position(db, command.position)
                    if op=="add_person_from_record":
                        row=db.execute("SELECT data FROM records WHERE id=? AND deleted=0",(str(command.record_id),)).fetchone()
                        if row is None:raise StoreError("record_missing","Active record not found",404)
                        record=RecordInput.model_validate_json(row["data"])
                        data=record.model_dump(mode="json")
                        data["people"].append(str(command.id))
                        if command.face:
                            if record.kind!="photo":raise StoreError("face_record","Face regions require a photo")
                            data["faces"].append(command.face.model_dump(mode="json"))
                        db.execute("UPDATE records SET data=? WHERE id=?",(encode(RecordInput.model_validate(data).model_dump(mode="json")),str(command.record_id)))
                    if op=="add_connected_person":
                        rel=command.relationship
                        a,b=str(rel.from_id),str(rel.to_id)
                        self.active(db,a);self.active(db,b)
                        if rel.kind=="partner": a,b=sorted((a,b))
                        db.execute("INSERT INTO relationships VALUES (?,?,?,?,?,?)",(str(command.relationship_id),a,b,rel.kind,rel.subtype,rel.note))
                elif op == "update_person":
                    self.active(db, str(command.id))
                    old = json.loads(db.execute("SELECT data FROM people WHERE id=?",(str(command.id),)).fetchone()[0])
                    data = command.person.model_dump(mode="json")
                    data["avatar_color"] = old.get("avatar_color")
                    db.execute("UPDATE people SET data=? WHERE id=?",
                               (encode(data), str(command.id)))
                elif op == "set_person_avatar_color":
                    self.active(db, str(command.id))
                    row=db.execute("SELECT data FROM people WHERE id=?",(str(command.id),)).fetchone()
                    data=json.loads(row["data"])
                    if data.get("avatar_color") == command.color:
                        db.execute("INSERT INTO commands VALUES (?,?,?)",(command_id,request,revision))
                        return {"revision":revision,"command_id":command_id}
                    data["avatar_color"] = command.color
                    db.execute("UPDATE people SET data=? WHERE id=?",(encode(data),str(command.id)))
                elif op == "delete_person":
                    self.active(db, str(command.id))
                    db.execute("UPDATE people SET deleted=1 WHERE id=?", (str(command.id),))
                elif op == "restore_person":
                    result = db.execute("UPDATE people SET deleted=0 WHERE id=? AND deleted=1", (str(command.id),))
                    if result.rowcount != 1:
                        raise StoreError("person_missing", "Deleted person not found", 404)
                elif op=="add_union_child":
                    union=db.execute("SELECT from_id,to_id FROM relationships WHERE id=? AND kind='partner'",(str(command.union_id),)).fetchone()
                    if union is None:
                        raise StoreError("union_missing","Partner relation not found",404)
                    child=str(command.child_id)
                    self.active(db,child)
                    for member in union:
                        self.active(db,member)
                    for selection in command.parents:
                        parent=str(selection.parent_id)
                        if parent not in tuple(union) or parent==child:
                            raise StoreError("union_parent","Selected parent must belong to this union")
                        if db.execute("SELECT 1 FROM relationships WHERE from_id=? AND to_id=? AND kind='parent'",(parent,child)).fetchone():
                            raise StoreError("union_duplicate","Parent relation already exists; edit it separately",409)
                        cycle=db.execute("""WITH RECURSIVE descendants(id) AS (
                              SELECT ? UNION SELECT r.to_id FROM relationships r JOIN descendants d ON r.from_id=d.id WHERE r.kind='parent'
                            ) SELECT 1 FROM descendants WHERE id=?""",(child,parent)).fetchone()
                        if cycle:
                            raise StoreError("ancestry_cycle","A parent cannot also be a descendant")
                        db.execute("INSERT INTO relationships VALUES (?,?,?,?,?,?)",(str(selection.id),parent,child,"parent",selection.subtype,""))
                elif op in ("add_relationship","update_relationship"):
                    if op=="update_relationship" and db.execute("DELETE FROM relationships WHERE id=?",(str(command.id),)).rowcount!=1:
                        raise StoreError("relationship_missing","Relationship not found",404)
                    rel = command.relationship
                    a, b = str(rel.from_id), str(rel.to_id)
                    self.active(db, a)
                    self.active(db, b)
                    if rel.kind == "partner":
                        a, b = sorted((a, b))
                    else:
                        # Include hidden relatives so restoring a person cannot introduce a cycle.
                        cycle = db.execute("""
                            WITH RECURSIVE descendants(id) AS (
                              SELECT ? UNION SELECT r.to_id FROM relationships r
                              JOIN descendants d ON r.from_id=d.id WHERE r.kind='parent'
                            ) SELECT 1 FROM descendants WHERE id=?
                        """, (b, a)).fetchone()
                        if cycle:
                            raise StoreError("ancestry_cycle", "A parent cannot also be a descendant")
                    db.execute("INSERT INTO relationships VALUES (?,?,?,?,?,?)",
                               (str(command.id), a, b, rel.kind, rel.subtype, rel.note))
                elif op == "delete_relationship":
                    if db.execute("DELETE FROM relationships WHERE id=?", (str(command.id),)).rowcount != 1:
                        raise StoreError("relationship_missing", "Relationship not found", 404)
                elif op in ("add_record","update_record"):
                    record = command.record
                    # Existing references to hidden people may be retained, but new
                    # references must point to active people.
                    current = db.execute("SELECT data,deleted FROM records WHERE id=?", (str(command.id),)).fetchone()
                    if op == "update_record" and (current is None or current["deleted"]):
                        raise StoreError("record_missing","Record not found",404)
                    current_data = json.loads(current["data"]) if op=="update_record" else {}
                    if current_data and current_data.get("asset_hash")!=record.asset_hash and record.faces:
                        raise StoreError("face_region","Clear face regions when replacing a photo",422)
                    if current_data and current_data["kind"] != record.kind:
                        raise StoreError("record_kind","Record type cannot be changed",422)
                    if record.kind=="custom":
                        schema=definition(db,record.custom_type_id)
                        if current_data and current_data.get("custom_type_id")!=str(record.custom_type_id):
                            raise StoreError("record_type","Existing record cannot change custom schema")
                        if schema and schema.retired and op=="add_record":
                            raise StoreError("type_retired","Retired type cannot create new records",409)
                        validate_values(record,schema)
                    prior = set(current_data.get("people",[]))
                    prior_links={(link["target_id"],link["kind"]) for link in current_data.get("links",[])}
                    for link in record.links:
                        target=str(link.target_id)
                        if target==str(command.id):
                            raise StoreError("record_link","A record cannot link to itself",422)
                        row=db.execute("SELECT data,deleted FROM records WHERE id=?",(target,)).fetchone()
                        if row is None or (row["deleted"] and (target,link.kind) not in prior_links):
                            raise StoreError("record_link","Linked record not found",422)
                        target_kind=json.loads(row["data"])["kind"]
                        if (link.kind=="source" and target_kind not in ("source","document","photo","audio","video")) or (link.kind=="place" and target_kind!="place"):
                            raise StoreError("record_link","Wrong linked record type",422)
                    for person_id in record.people:
                        if str(person_id) not in prior:
                            self.active(db,str(person_id))
                    if record.asset_hash:
                        asset=db.execute("SELECT mime FROM assets WHERE hash=?", (record.asset_hash,)).fetchone()
                        from .media import asset_kind
                        if asset is None or asset_kind(asset["mime"])!=record.kind:
                            raise StoreError("asset_missing","File not found or wrong type",422)
                    data=record.model_dump(mode="json")
                    if current_data and "position" not in record.model_fields_set:
                        data["position"]=current_data.get("position")
                    data=encode(data)
                    if op=="add_record":
                        db.execute("INSERT INTO records(id,data) VALUES (?,?)",(str(command.id),data))
                    else:
                        db.execute("UPDATE records SET data=? WHERE id=?",(data,str(command.id)))
                elif op in ("delete_record","restore_record"):
                    deleted=int(op=="delete_record")
                    result=db.execute("UPDATE records SET deleted=? WHERE id=? AND deleted=?",(deleted,str(command.id),1-deleted))
                    if result.rowcount!=1:
                        raise StoreError("record_missing","Record not found",404)
                elif op == "import_photos":
                    if command.person_id:
                        self.active(db,str(command.person_id))
                    hashes={json.loads(row["data"]).get("asset_hash") for row in db.execute("SELECT data FROM records WHERE deleted=0")}
                    for photo in command.photos:
                        if command.skip_duplicates and photo.asset_hash in hashes:
                            continue
                        asset=db.execute("SELECT mime FROM assets WHERE hash=?",(photo.asset_hash,)).fetchone()
                        if asset is None or not asset["mime"].startswith("image/"):
                            raise StoreError("asset_missing","Photo not found or wrong type",422)
                        record=RecordInput(kind="photo",title=photo.title,asset_hash=photo.asset_hash,
                                           original_name=photo.original_name,
                                           people=[command.person_id] if command.person_id else [])
                        db.execute("INSERT INTO records(id,data) VALUES (?,?)",(str(photo.id),encode(record.model_dump(mode="json"))))
                        hashes.add(photo.asset_hash)
                elif op in ("add_view","update_view"):
                    view=command.view
                    if not view.name.strip():
                        raise StoreError("view_name","View name required")
                    if isinstance(view,SavedLensInput):
                        kind,id=view.center.split(":")
                        if not endpoint_exists(db,"person" if kind=="p" else "record",id,active=False):
                            raise StoreError("view_center","Saved lens center does not exist")
                    if isinstance(view,SavedGroupInput):
                        for member in view.members:
                            kind,id=member.split(":")
                            if not endpoint_exists(db,"person" if kind=="p" else "record",id,active=False):
                                raise StoreError("group_member","Group member does not exist")
                    payload=encode(view.model_dump(mode="json"))
                    if op=="add_view":
                        if db.execute("SELECT count(*) FROM saved_views").fetchone()[0]>=200:
                            raise StoreError("view_limit","At most 200 saved views")
                        db.execute("INSERT INTO saved_views VALUES (?,?)",(str(command.id),payload))
                    elif db.execute("UPDATE saved_views SET data=? WHERE id=?",(payload,str(command.id))).rowcount!=1:
                        raise StoreError("view_missing","Saved view not found",404)
                elif op=="delete_view":
                    if db.execute("DELETE FROM saved_views WHERE id=?",(str(command.id),)).rowcount!=1:
                        raise StoreError("view_missing","Saved view not found",404)
                elif op in ("add_layout","update_layout"):
                    layout=command.layout
                    # Soft-deleted people may remain in saved layouts.
                    for person_id in {p.id for p in layout.positions}|({layout.focus_id} if layout.focus_id else set()):
                        if db.execute("SELECT 1 FROM people WHERE id=?",(str(person_id),)).fetchone() is None:
                            raise StoreError("person_missing","Layout references missing person",422)
                    for position in layout.record_positions:
                        if db.execute("SELECT 1 FROM records WHERE id=?",(str(position.id),)).fetchone() is None:
                            raise StoreError("record_missing","Layout references missing record",422)
                    payload=encode(layout.model_dump(mode="json"))
                    if op=="add_layout":
                        if db.execute("SELECT count(*) FROM layouts").fetchone()[0]>=100:
                            raise StoreError("layout_limit","At most 100 saved layouts",422)
                        db.execute("INSERT INTO layouts VALUES (?,?)",(str(command.id),payload))
                    elif db.execute("UPDATE layouts SET data=? WHERE id=?",(payload,str(command.id))).rowcount!=1:
                        raise StoreError("layout_missing","Layout not found",404)
                elif op=="delete_layout":
                    if db.execute("DELETE FROM layouts WHERE id=?",(str(command.id),)).rowcount!=1:
                        raise StoreError("layout_missing","Layout not found",404)
                elif op=="move_graph":
                    for p in command.people:
                        self.active(db,str(p.id));self.position(db,p)
                    for p in command.records:
                        row=db.execute("SELECT data FROM records WHERE id=? AND deleted=0",(str(p.id),)).fetchone()
                        if row is None:raise StoreError("record_missing","Active record not found",404)
                        data=json.loads(row["data"]);data["position"]={"x":p.x,"y":p.y}
                        db.execute("UPDATE records SET data=? WHERE id=?",(encode(data),str(p.id)))
                elif op == "move_people":
                    seen = set()
                    for p in command.positions:
                        if p.id in seen:
                            raise StoreError("duplicate_position", "Duplicate person in position batch")
                        seen.add(p.id)
                        self.active(db, str(p.id))
                        self.position(db, p)
            except ValueError as exc:
                raise StoreError("extension_invalid",str(exc),422) from exc
            except sqlite3.IntegrityError as exc:
                raise StoreError("constraint", "Duplicate or invalid relationship/entity", 409) from exc
            if op not in ("undo","redo"):
                after = self.capture(db,targets)
                db.execute("DELETE FROM history WHERE undone=1")
                db.execute("INSERT INTO history(command_id,before_state,after_state) VALUES (?,?,?)",
                           (command_id,encode(before),encode(after)))
            revision += 1
            db.execute("UPDATE project SET revision=?", (revision,))
            db.execute("INSERT INTO commands VALUES (?,?,?)", (command_id, request, revision))
            return {"revision": revision, "command_id": command_id}

    def backup(self, project_id: UUID):
        source = self.path(project_id)
        parent = self.root / ".backups"
        folder = parent / str(project_id)
        if parent.is_symlink() or folder.is_symlink():
            raise StoreError("invalid_path","Unsafe backup path",403)
        folder.mkdir(parents=True, exist_ok=True)
        stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S")
        filename = f"{stamp}-{uuid4().hex[:10]}.sqlite"
        target = folder / filename
        tmp = target.with_suffix(".tmp")
        try:
            src = sqlite3.connect(source.as_uri() + "?mode=ro", uri=True)
            try:
                dst = sqlite3.connect(tmp)
                try:
                    src.backup(dst)
                    if dst.execute("PRAGMA integrity_check").fetchone()[0] != "ok" or dst.execute("PRAGMA foreign_key_check").fetchone():
                        raise StoreError("backup_invalid", "Backup verification failed", 500)
                    revision = dst.execute("SELECT revision FROM project").fetchone()[0]
                finally:
                    dst.close()
            finally:
                src.close()
            tmp.replace(target)
        finally:
            tmp.unlink(missing_ok=True)
        return {"filename": filename, "revision": revision}
