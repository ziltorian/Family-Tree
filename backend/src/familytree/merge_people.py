"""Conservative manual person merge. Plan under the archive transaction;
never change evidence/inbox receipts or infer identity from similarity."""
import json
import re
from collections import Counter,defaultdict,deque
from .domain import PersonInput,RecordInput,LayoutInput,SavedViewInput,RelationshipInput,CustomLink
from .extensions import normalized_link,definition
from pydantic import TypeAdapter

def plan_merge(db,command):
    from .storage import StoreError,encode
    target,source=str(command.id),str(command.source_id)
    people={r["id"]:dict(r) for r in db.execute("SELECT * FROM people")}
    if any(id not in people or people[id]["deleted"] for id in (target,source)):
        raise StoreError("merge_person_missing","Both people must be active",409)
    pattern=re.compile(r"(\[\[p:)"+re.escape(source)+r"(?=\||\]\])",re.I)
    def rewrite(value):
        if isinstance(value,str):return pattern.sub(lambda m:m[1]+target,value)
        if isinstance(value,list):return [rewrite(x) for x in value]
        if isinstance(value,dict):return {k:rewrite(v) for k,v in value.items()}
        return value
    changes={}
    def put(table,row,after):
        if after!=row:changes[(table,row["id"])]=after
    def update_json(table,row,data,model=None):
        if model:
            data=model.validate_python(data).model_dump(mode="json") if isinstance(model,TypeAdapter) else model.model_validate(data).model_dump(mode="json")
        put(table,row,{**row,"data":encode(data)})
    merged=rewrite(command.person.model_dump(mode="json"))
    merged["avatar_color"]=json.loads(people[target]["data"]).get("avatar_color")
    update_json("people",people[target],merged)
    # Preserve the original source card in the deleted list. Undo restores
    # every moved edge and record; normal restore alone does not undo a merge.
    put("people",people[source],{**people[source],"deleted":1})
    for id,row in people.items():
        if id in (target,source):continue
        data=json.loads(row["data"]);after=rewrite(data)
        if data!=after:update_json("people",row,after)
    def replace(id):return target if id==source else id
    def dedup(values):return list(dict.fromkeys(values))
    for raw in db.execute("SELECT * FROM records"):
        row=dict(raw);data=json.loads(row["data"]);after=rewrite(data)
        after["people"]=dedup([replace(id) for id in after.get("people",[])])
        for face in after.get("faces",[]):face["person_id"]=replace(face["person_id"])
        if data!=after:update_json("records",row,after,RecordInput)
    # Keep existing target-side edge IDs. Exact duplicates can be folded;
    # ambiguous subtype, note or evidence conflicts require manual review.
    relation_rows=[dict(r) for r in db.execute("SELECT * FROM relationships")]
    relation_rows.sort(key=lambda r:source in (r["from_id"],r["to_id"]))
    relation_index={}
    existing_subtypes=defaultdict(set)
    for row in relation_rows:
        a,b=replace(row["from_id"]),replace(row["to_id"])
        if a==b:raise StoreError("merge_self_link","Remove or resolve the relationship between these two cards before merging",409)
        if row["kind"]=="partner":a,b=sorted((a,b))
        after={**row,"from_id":a,"to_id":b,"note":rewrite(row["note"])}
        Relation=RelationshipInput.model_validate({k:v for k,v in after.items() if k!="id"})
        pair=(a,b,row["kind"])
        moved=source in (row["from_id"],row["to_id"])
        if not moved:
            existing_subtypes[pair].add(row["subtype"])
        elif existing_subtypes[pair] and row["subtype"] not in existing_subtypes[pair]:
            raise StoreError("merge_relationship_conflict","Relationships have different subtypes; resolve them before merging",409)
        key=(*pair,row["subtype"])
        prior=relation_index.get(key)
        if prior:
            if prior["note"]!=after["note"]:raise StoreError("merge_relationship_conflict","Duplicate relationships have different notes; resolve them first",409)
            put("relationships",row,None)
        else:
            relation_index[key]=after
            put("relationships",row,after)
    # Reject ancestry cycles, including relations of hidden people.
    outgoing=defaultdict(set);incoming={id:0 for id in people}
    for row in relation_index.values():
        if row["kind"]=="parent" and row["to_id"] not in outgoing[row["from_id"]]:
            outgoing[row["from_id"]].add(row["to_id"]);incoming[row["to_id"]]+=1
    q=deque(id for id,v in incoming.items() if not v);count=0
    while q:
        id=q.popleft();count+=1
        for other in outgoing[id]:
            incoming[other]-=1
            if incoming[other]==0:q.append(other)
    if count!=len(people):raise StoreError("merge_ancestry_cycle","Merge would create an ancestry cycle",409)
    link_rows=[dict(r) for r in db.execute("SELECT * FROM custom_links")]
    link_rows.sort(key=lambda r:(r["from_kind"]=="person" and r["from_id"]==source) or (r["to_kind"]=="person" and r["to_id"]==source))
    link_index={}
    for row in link_rows:
        data={k:v for k,v in row.items() if k!="id"}
        data["details"]=json.loads(data["details"])
        after=rewrite(data)
        for side in ("from","to"):
            if after[side+"_kind"]=="person":after[side+"_id"]=replace(after[side+"_id"])
        if (after["from_kind"],after["from_id"])==(after["to_kind"],after["to_id"]):
            raise StoreError("merge_self_link","Resolve the custom link between these cards first",409)
        if after==data:
            normalized=row
        else:
            link=CustomLink.model_validate(after)
            values=normalized_link(link,definition(db,link.type_id))
            normalized=dict(zip(("id","type_id","from_kind","from_id","to_kind","to_id","note","details"),(row["id"],*values)))
        key=tuple(normalized[k] for k in ("type_id","from_kind","from_id","to_kind","to_id"))
        prior=link_index.get(key)
        if prior:
            if prior["note"]!=normalized["note"] or json.loads(prior["details"])!=json.loads(normalized["details"]):
                raise StoreError("merge_custom_conflict","Custom links have conflicting details; resolve them first",409)
            put("custom_links",row,None)
        else:
            link_index[key]=normalized;put("custom_links",row,normalized)
    for raw in db.execute("SELECT * FROM layouts"):
        row=dict(raw);data=json.loads(row["data"]);after=rewrite(data)
        positions=after.get("positions",[])
        if any(p["id"]==target for p in positions):positions=[p for p in positions if p["id"]!=source]
        else:positions=[{**p,"id":replace(p["id"])} for p in positions]
        after["positions"]=positions
        if after.get("focus_id")==source:after["focus_id"]=target
        if data!=after:update_json("layouts",row,after,LayoutInput)
    for raw in db.execute("SELECT * FROM saved_views"):
        row=dict(raw);data=json.loads(row["data"]);after=rewrite(data)
        if after["kind"]=="lens" and after["center"]=="p:"+source:after["center"]="p:"+target
        if after["kind"]=="group":after["members"]=dedup(["p:"+target if id=="p:"+source else id for id in after["members"]])
        if data!=after:update_json("saved_views",row,after,TypeAdapter(SavedViewInput))
    if len(changes)>10000:raise StoreError("merge_limit","Merge affects too many rows; use a smaller archive or resolve manually",413)
    return [{"table":table,"id":id,"row":row} for (table,id),row in changes.items()]

def report_merge(changes):
    return {"rows":dict(Counter(x["table"] for x in changes)),
            "folded_edges":sum(x["row"] is None for x in changes),
            "warnings":["The source card remains in deleted people. Undo restores the entire merge; ordinary restore does not.",
                        "External research proposals and local research jobs retain their original references. Review them manually."]}
