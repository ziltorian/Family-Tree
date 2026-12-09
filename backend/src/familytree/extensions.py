"""Project-scoped schema and custom-link validation. No executable user schemas."""
import json
import math
from pydantic import TypeAdapter
from .domain import TypeDefinition,NodeType,LinkType,DateValue,CustomLink

TYPES_SCHEMA="CREATE TABLE IF NOT EXISTS extension_types (id TEXT PRIMARY KEY, data TEXT NOT NULL)"
LINKS_SCHEMA="""CREATE TABLE IF NOT EXISTS custom_links (
    id TEXT PRIMARY KEY, type_id TEXT NOT NULL REFERENCES extension_types(id),
    from_kind TEXT NOT NULL CHECK(from_kind IN ('person','record')),
    from_id TEXT NOT NULL, to_kind TEXT NOT NULL CHECK(to_kind IN ('person','record')),
    to_id TEXT NOT NULL, note TEXT NOT NULL, details TEXT NOT NULL DEFAULT '{}',
    UNIQUE(type_id,from_kind,from_id,to_kind,to_id),
    CHECK(from_kind<>to_kind OR from_id<>to_id)
)"""

def definition(db,id):
    row=db.execute("SELECT data FROM extension_types WHERE id=?",(str(id),)).fetchone()
    return TypeAdapter(TypeDefinition).validate_json(row[0]) if row else None

def usage(db,id):
    id=str(id)
    records=sum(json.loads(row[0]).get("custom_type_id")==id for row in db.execute("SELECT data FROM records"))
    links=db.execute("SELECT count(*) FROM custom_links WHERE type_id=?",(id,)).fetchone()[0]
    return records+links

def validate_definition(db,id,value,prior=None):
    for row in db.execute("SELECT id,data FROM extension_types"):
        other=TypeAdapter(TypeDefinition).validate_json(row["data"])
        if row["id"]!=str(id) and other.category==value.category and other.name.strip().casefold()==value.name.strip().casefold():
            raise ValueError("Type name already exists")
    if prior and prior.category!=value.category:
        raise ValueError("Type category cannot change")
    if prior and usage(db,id):
        if isinstance(prior,LinkType):
            if (prior.symmetric!=value.symmetric or set(prior.from_kinds)!=set(value.from_kinds) or set(prior.to_kinds)!=set(value.to_kinds)):
                raise ValueError("Used link type cannot change direction or endpoint rules; retire it and create another")
        elif isinstance(prior,NodeType):
            fields={f.id:f.kind for f in value.fields}
            if any(fields.get(f.id)!=f.kind for f in prior.fields):
                raise ValueError("Used node type cannot remove or change existing field types")
    return value

def validate_values(record,schema):
    if not isinstance(schema,NodeType):
        raise ValueError("Custom record schema missing")
    fields={f.id:f.kind for f in schema.fields}
    for id,value in record.custom_values.items():
        kind=fields.get(id)
        if kind is None:
            raise ValueError("Unknown custom field")
        if value is None:
            continue
        valid=(kind in ("text","long_text") and isinstance(value,str) and len(value)<=20000) or (
            kind=="number" and type(value) in (int,float) and math.isfinite(value)) or (
            kind=="boolean" and type(value) is bool) or (kind=="date" and isinstance(value,DateValue))
        if not valid:
            raise ValueError("Invalid custom field value for "+str(id))

def normalized_link(link,schema):
    if not isinstance(schema,LinkType):
        raise ValueError("Link type missing")
    a=(link.from_kind,str(link.from_id));b=(link.to_kind,str(link.to_id))
    if a[0] not in schema.from_kinds or b[0] not in schema.to_kinds:
        raise ValueError("Link endpoint category not allowed")
    if schema.symmetric and a>b:
        a,b=b,a
    return (str(link.type_id),*a,*b,link.note,json.dumps(link.details.model_dump(mode='json'),ensure_ascii=False,sort_keys=True,separators=(',',':')))

def endpoint_exists(db,kind,id,active=True):
    table="people" if kind=="person" else "records"
    return db.execute(f"SELECT 1 FROM {table} WHERE id=?"+(" AND deleted=0" if active else ""),(str(id),)).fetchone() is not None
