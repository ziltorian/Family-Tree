"""Portable data-only archives: no executable database schema from outside."""
import hashlib
import json
import math
import re
import stat
import zlib
import tempfile
import zipfile
from pathlib import Path
from uuid import UUID
from collections import defaultdict
from pydantic import ValidationError,TypeAdapter
from .domain import PersonInput, RelationshipInput, RecordInput, Position, LayoutInput,TypeDefinition,CustomLink,SavedViewInput,SavedLensInput,SavedGroupInput
from .extensions import validate_values,normalized_link
from .media import inspect_file, MAX_MEDIA, asset_kind
from .storage import Archives, StoreError, encode

MAX_ARCHIVE=512*1024*1024
MAX_METADATA=32*1024*1024
MAX_FILES=10005
FORMAT=9
AVATAR_COLORS={"green","blue","purple","orange","gray"}
HASH=re.compile(r"[0-9a-f]{64}\Z")
FIXED_ENTRIES={"manifest.json","data.json","legacy/original.fgraph","legacy/report.json","legacy/original.ged","legacy/gedcom-report.json"}

def fail(message):
    return StoreError("portable_invalid",message,422)

def digest(data):
    return hashlib.sha256(data).hexdigest()

def strict_json(raw):
    # Duplicate keys, NaN/Infinity and floating-point overflow must not be
    # silently normalized into a different family archive.
    def pairs(items):
        result={}
        for key,value in items:
            if key in result:raise fail("Duplicate JSON object key")
            result[key]=value
        return result
    def constant(value):
        raise fail("Non-finite JSON value")
    def finite(value):
        number=float(value)
        if not math.isfinite(number):raise fail("Non-finite JSON value")
        return number
    return json.loads(raw,object_pairs_hook=pairs,parse_constant=constant,parse_float=finite)

def valid_entry(info):
    name=info.filename
    mode=(info.external_attr>>16)&0xffff
    return (name==info.orig_filename and not info.is_dir() and
            (name in FIXED_ENTRIES or (name.startswith("assets/") and HASH.fullmatch(name[7:]))) and
            stat.S_IFMT(mode) in (0,stat.S_IFREG) and
            not info.flag_bits&1 and info.compress_type in (zipfile.ZIP_STORED,zipfile.ZIP_DEFLATED))

def write_archive(store: Archives,pid: UUID,target: Path):
    total=0
    checksums={}
    with store.connection(pid) as db, zipfile.ZipFile(target,"w",compression=zipfile.ZIP_DEFLATED,compresslevel=3) as z:
        def put(name,raw):
            nonlocal total
            total+=len(raw)
            if total>MAX_ARCHIVE or len(checksums)>=MAX_FILES-1:
                raise StoreError("archive_size","Portable archive exceeds 512 MiB or file count limit",413)
            z.writestr(name,raw)
            checksums[name]={"sha256":digest(raw),"size":len(raw)}
        project=dict(db.execute("SELECT id,name,revision FROM project").fetchone())
        people=[]
        for r in db.execute("SELECT * FROM people"):
            person=json.loads(r["data"])
            person.setdefault("avatar_color",None)
            people.append({"id":r["id"],"deleted":r["deleted"],"person":person})
        positions=[dict(r) for r in db.execute("SELECT * FROM positions")]
        relations=[dict(r) for r in db.execute("SELECT * FROM relationships")]
        records=[{"id":r["id"],"deleted":r["deleted"],"record":json.loads(r["data"])} for r in db.execute("SELECT * FROM records")]
        layouts=[{"id":r["id"],"layout":json.loads(r["data"])} for r in db.execute("SELECT * FROM layouts")]
        types=[{"id":r["id"],"definition":json.loads(r["data"])} for r in db.execute("SELECT * FROM extension_types")]
        custom_links=[{**dict(r),"details":json.loads(r["details"])} for r in db.execute("SELECT * FROM custom_links")]
        views=[{"id":row["id"],"view":json.loads(row["data"])} for row in db.execute("SELECT * FROM saved_views")]
        payload=encode({"saved_views":views,"types":types,"custom_links":custom_links,"layouts":layouts,"project":project,"people":people,"positions":positions,"relationships":relations,"records":records}).encode()
        if len(payload)>MAX_METADATA:
            raise StoreError("archive_size","Archive metadata too large",413)
        put("data.json",payload)
        referenced={r["record"]["asset_hash"] for r in records if r["record"].get("asset_hash")}
        for h in sorted(referenced):
            row=db.execute("SELECT content FROM assets WHERE hash=?",(h,)).fetchone()
            if row is None or digest(row[0])!=h:
                raise fail("Missing or damaged asset")
            put("assets/"+h,bytes(row[0]))
        if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='legacy_source'").fetchone():
            row=db.execute("SELECT content,report FROM legacy_source").fetchone()
            if row:
                put("legacy/original.fgraph",bytes(row[0]))
                put("legacy/report.json",row[1].encode())
        if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='gedcom_source'").fetchone():
            row=db.execute("SELECT content,report FROM gedcom_source").fetchone()
            if row:
                put("legacy/original.ged",bytes(row[0]))
                put("legacy/gedcom-report.json",row[1].encode())
        manifest=encode({"format":"FamilyTree","version":FORMAT,"files":checksums,
                         "includes_deleted":True,"history_included":False}).encode()
        if total+len(manifest)>MAX_ARCHIVE:
            raise StoreError("archive_size","Archive exceeds size limit",413)
        z.writestr("manifest.json",manifest)

def uid(value):
    if not isinstance(value,str):
        raise fail("Expected UUID")
    parsed=str(UUID(value))
    if parsed!=value:
        raise fail("Noncanonical UUID")
    return parsed

def rows(data,key,maximum):
    value=data.get(key)
    if not isinstance(value,list) or len(value)>maximum:
        raise fail("Invalid or oversized "+key)
    return value

def unique(items,key):
    seen=set()
    for row in items:
        value=uid(row[key])
        if value in seen:
            raise fail("Duplicate ID")
        seen.add(value)
    return seen

def import_archive(store: Archives,source: Path,name_override: str|None=None,*,preview_only=False):
    try:
        with zipfile.ZipFile(source) as z:
            infos=z.infolist()
            names=[i.filename for i in infos]
            if len(infos)>MAX_FILES or len(names)!=len(set(names)) or sum(i.file_size for i in infos)>MAX_ARCHIVE:
                raise fail("Archive size or duplicate entry")
            if any(not valid_entry(i) for i in infos):
                raise fail("Invalid archive entry, encryption or compression")
            if "manifest.json" not in names or z.getinfo("manifest.json").file_size>MAX_METADATA:
                raise fail("Missing or oversized manifest")
            manifest=strict_json(z.read("manifest.json"))
            if (not isinstance(manifest,dict) or manifest.get("format")!="FamilyTree" or
                type(manifest.get("version")) is not int or manifest["version"] not in (1,2,3,4,5,6,7,8,FORMAT)):
                raise fail("Unsupported portable archive format")
            entries=manifest["files"]
            if not isinstance(entries,dict) or set(entries)!=set(names)-{"manifest.json"} or "data.json" not in entries:
                raise fail("Manifest mismatch")
            for name,entry in entries.items():
                if (not isinstance(entry,dict) or type(entry.get("size")) is not int or
                    entry["size"]<0 or entry["size"]!=z.getinfo(name).file_size or
                    not isinstance(entry.get("sha256"),str) or not HASH.fullmatch(entry["sha256"])):
                    raise fail("Invalid manifest entry")
            def read(path,limit):
                info=z.getinfo(path)
                if info.file_size>limit or info.file_size!=entries[path]["size"]:
                    raise fail("Invalid entry size")
                raw=z.read(path)
                if digest(raw)!=entries[path]["sha256"]:
                    raise fail("Checksum mismatch")
                return raw
            data=strict_json(read("data.json",MAX_METADATA))
            if not isinstance(data,dict):raise fail("Invalid archive data")
            name=(name_override or data["project"]["name"]).strip()
            if not name or len(name)>200:
                raise fail("Invalid project name")
            people=rows(data,"people",10000)
            positions=rows(data,"positions",10000)
            relations=rows(data,"relationships",50000)
            records=rows(data,"records",20000)
            ids=unique(people,"id")
            unique(positions,"id")
            unique(relations,"id")
            record_ids=unique(records,"id")
            record_kinds={r["id"]:r["record"]["kind"] for r in records}
            normalized_people=[]
            for row in people:
                if row["deleted"] not in (0,1):
                    raise fail("Invalid deleted flag")
                raw_person=row["person"]
                if not isinstance(raw_person,dict):
                    raise fail("Invalid person")
                person=dict(raw_person)
                color=None
                if manifest["version"]==FORMAT:
                    if "avatar_color" not in person:
                        raise fail("Missing avatar color")
                    color=person.pop("avatar_color")
                    if color is not None and (not isinstance(color,str) or color not in AVATAR_COLORS):
                        raise fail("Invalid avatar color")
                normalized=PersonInput.model_validate(person).model_dump(mode="json")
                normalized["avatar_color"]=color
                normalized_people.append((uid(row["id"]),encode(normalized),int(row["deleted"])))
            normalized_positions=[]
            for row in positions:
                p=Position.model_validate(row)
                if str(p.id) not in ids:
                    raise fail("Position references missing person")
                normalized_positions.append((str(p.id),p.x,p.y))
            normalized_relations=[]
            children=defaultdict(set)
            seen=set()
            indegree={i:0 for i in ids}
            for row in relations:
                rel=RelationshipInput.model_validate({k:v for k,v in row.items() if k!="id"})
                a,b=str(rel.from_id),str(rel.to_id)
                if a not in ids or b not in ids:
                    raise fail("Relation references missing person")
                if rel.kind=="partner":
                    a,b=sorted((a,b))
                key=(a,b,rel.kind,rel.subtype)
                if key in seen:
                    raise fail("Duplicate relation")
                seen.add(key)
                if rel.kind=="parent" and b not in children[a]:
                    children[a].add(b)
                    indegree[b]+=1
                normalized_relations.append((uid(row["id"]),a,b,rel.kind,rel.subtype,rel.note))
            queue=[i for i,d in indegree.items() if d==0]
            for a in queue:
                for b in children[a]:
                    indegree[b]-=1
                    if indegree[b]==0:
                        queue.append(b)
            if len(queue)!=len(ids):
                raise fail("Ancestry cycle")
            types=data.get("types",[]);custom_links=data.get("custom_links",[])
            if not isinstance(types,list) or len(types)>500 or not isinstance(custom_links,list) or len(custom_links)>50000:
                raise fail("Invalid custom types or links")
            unique(types,"id");unique(custom_links,"id")
            schemas={uid(r["id"]):TypeAdapter(TypeDefinition).validate_python(r["definition"]) for r in types}
            if len({(t.category,t.name.strip().casefold()) for t in schemas.values()})!=len(schemas):
                raise fail("Duplicate custom type name")
            normalized_types=[(id,encode(t.model_dump(mode="json"))) for id,t in schemas.items()]
            endpoint_ids={"person":ids,"record":record_ids}
            normalized_custom_links=[]
            seen_custom=set()
            for row in custom_links:
                link=CustomLink.model_validate({k:v for k,v in row.items() if k!="id"})
                if str(link.from_id) not in endpoint_ids[link.from_kind] or str(link.to_id) not in endpoint_ids[link.to_kind]:
                    raise fail("Custom link endpoint missing")
                if any(str(id) not in record_ids for id in link.details.source_ids):
                    raise fail("Custom link source missing")
                values=normalized_link(link,schemas.get(str(link.type_id)))
                if values[:5] in seen_custom:
                    raise fail("Duplicate custom link")
                seen_custom.add(values[:5])
                normalized_custom_links.append((uid(row["id"]),*values))
            normalized_records=[]
            asset_kinds=defaultdict(set)
            for row in records:
                if row["deleted"] not in (0,1):
                    raise fail("Invalid deleted flag")
                record=RecordInput.model_validate(row["record"])
                if record.kind=="custom":validate_values(record,schemas.get(str(record.custom_type_id)))
                if any(str(p) not in ids for p in record.people):
                    raise fail("Record references missing person")
                for link in record.links:
                    target=str(link.target_id)
                    if target not in record_ids or target==row["id"]:
                        raise fail("Record links to missing or identical record")
                    target_kind=record_kinds[target]
                    if (link.kind=="source" and target_kind not in ("source","document","photo","audio","video")) or (link.kind=="place" and target_kind!="place"):
                        raise fail("Wrong linked record type")
                if record.asset_hash:
                    asset_kinds[record.asset_hash].add(record.kind)
                normalized_records.append((uid(row["id"]),encode(record.model_dump(mode="json")),int(row["deleted"])))
            views=data.get("saved_views",[])
            if not isinstance(views,list) or len(views)>200:
                raise fail("Invalid saved views")
            unique(views,"id")
            normalized_views=[]
            for row in views:
                view=TypeAdapter(SavedViewInput).validate_python(row["view"])
                if not view.name.strip():
                    raise fail("Empty view name")
                if isinstance(view,SavedLensInput):
                    kind,id=view.center.split(":")
                    if id not in (ids if kind=="p" else record_ids):
                        raise fail("Saved view center missing")
                if isinstance(view,SavedGroupInput):
                    for member in view.members:
                        kind,id=member.split(":")
                        if id not in (ids if kind=="p" else record_ids):
                            raise fail("Group member missing")
                normalized_views.append((uid(row["id"]),encode(view.model_dump(mode="json"))))
            layouts=data.get("layouts",[])
            if not isinstance(layouts,list) or len(layouts)>100:
                raise fail("Invalid layouts")
            unique(layouts,"id")
            normalized_layouts=[]
            for row in layouts:
                layout=LayoutInput.model_validate(row["layout"])
                if any(str(p.id) not in ids for p in layout.positions) or (layout.focus_id and str(layout.focus_id) not in ids):
                    raise fail("Layout references missing person")
                if any(str(p.id) not in record_ids for p in layout.record_positions):
                    raise fail("Layout references missing record")
                normalized_layouts.append((uid(row["id"]),encode(layout.model_dump(mode="json"))))
            expected={"data.json"}|{"assets/"+h for h in asset_kinds}
            legacy={"legacy/original.fgraph","legacy/report.json"}
            if legacy<=set(entries):
                expected|=legacy
            gedcom={"legacy/original.ged","legacy/gedcom-report.json"}
            if gedcom<=set(entries):
                expected|=gedcom
            if set(entries)!=expected:
                raise fail("Unexpected or missing archive entries")
            def checked_assets():
                for h,kinds in asset_kinds.items():
                    raw=read("assets/"+h,MAX_MEDIA)
                    if digest(raw)!=h:
                        raise fail("Asset hash mismatch")
                    mime,preview=inspect_file(raw)
                    if any(asset_kind(mime)!=kind for kind in kinds):
                        raise fail("Asset kind mismatch")
                    yield h,mime,raw,preview,len(raw)

            def checked_source(original,report_path):
                raw=read(original,20*1024*1024)
                report=read(report_path,MAX_METADATA)
                strict_json(report)
                return raw,report.decode()

            if preview_only:
                # Exactly the same graph/media validation as the real import.
                # No archive creation, migrations or writes to the archive root.
                for _ in checked_assets():
                    pass
                if legacy<=set(entries):
                    checked_source("legacy/original.fgraph","legacy/report.json")
                if gedcom<=set(entries):
                    checked_source("legacy/original.ged","legacy/gedcom-report.json")
                return {"suggested_name":name,"version":manifest["version"],
                        "people":sum(not r["deleted"] for r in people),
                        "relationships":len(relations),
                        "records":sum(not r["deleted"] for r in records),
                        "deleted_people":sum(bool(r["deleted"]) for r in people),
                        "deleted_records":sum(bool(r["deleted"]) for r in records),
                        "assets":len(asset_kinds),
                        "asset_bytes":sum(entries["assets/"+h]["size"] for h in asset_kinds),
                        "warnings":[],"warning_count":0}

            with tempfile.TemporaryDirectory(prefix=".portable-",dir=store.root) as folder:
                staged=Archives(Path(folder))
                project=staged.create(name)
                pid=UUID(project["id"])
                with staged.connection(pid,write=True) as db:
                    db.executemany("INSERT INTO people(id,data,deleted) VALUES (?,?,?)",normalized_people)
                    db.executemany("INSERT INTO positions VALUES (?,?,?)",normalized_positions)
                    db.executemany("INSERT INTO layouts VALUES (?,?)",normalized_layouts)
                    db.executemany("INSERT INTO saved_views VALUES (?,?)",normalized_views)
                    db.executemany("INSERT INTO relationships VALUES (?,?,?,?,?,?)",normalized_relations)
                    for asset in checked_assets():
                        db.execute("INSERT INTO assets VALUES (?,?,?,?,?)",asset)
                    db.executemany("INSERT INTO extension_types VALUES (?,?)",normalized_types)
                    db.executemany("INSERT INTO records(id,data,deleted) VALUES (?,?,?)",normalized_records)
                    db.executemany("INSERT INTO custom_links VALUES (?,?,?,?,?,?,?,?)",normalized_custom_links)
                    if legacy<=set(entries):
                        raw,report=checked_source("legacy/original.fgraph","legacy/report.json")
                        db.execute("CREATE TABLE legacy_source (sha256 TEXT PRIMARY KEY, content BLOB NOT NULL, report TEXT NOT NULL)")
                        db.execute("INSERT INTO legacy_source VALUES (?,?,?)",(digest(raw),raw,report))
                    if gedcom<=set(entries):
                        raw,report=checked_source("legacy/original.ged","legacy/gedcom-report.json")
                        db.execute("CREATE TABLE gedcom_source (content BLOB NOT NULL, report TEXT NOT NULL)")
                        db.execute("INSERT INTO gedcom_source VALUES (?,?)",(raw,report))
                    db.execute("UPDATE project SET revision=1")
                (staged.root/str(pid)).rename(store.root/str(pid))
            return {**project,"revision":1}
    except StoreError:
        raise
    except (zipfile.BadZipFile,zlib.error,EOFError,RuntimeError,ValueError,TypeError,KeyError,AttributeError,RecursionError,ValidationError,UnicodeError) as exc:
        raise fail("Invalid portable archive") from exc
