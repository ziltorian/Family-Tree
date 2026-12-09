from uuid import uuid4,UUID
from fastapi.testclient import TestClient
from familytree.api import create_app
from familytree.storage import Archives
import json
import sqlite3

def test_rich_link_roundtrip_undo_and_v5_history(tmp_path):
    c=TestClient(create_app(tmp_path),base_url="http://localhost")
    c.headers["x-familytree-session"]=c.get("/api/v1/session").json()["token"]
    pid=c.post("/api/v1/projects",json={"name":"Synthetic"}) .json()["id"]
    url=f"/api/v1/projects/{pid}";rev=0
    def cmd(op,status=200,**kw):
        nonlocal rev
        r=c.post(url+"/commands",json={"command_id":str(uuid4()),"expected_revision":rev,"op":op,**kw})
        assert r.status_code==status,r.text
        if status==200:rev=r.json()["revision"]
    a,b,source,t,l=[str(uuid4()) for _ in range(5)]
    cmd("add_person",id=a,person={"given_names":"Example"})
    cmd("add_record",id=b,record={"kind":"place","title":"Factory"})
    cmd("add_record",id=source,record={"kind":"source","title":"Employment record"})
    schema={"category":"link","name":"Worked at","from_kinds":["person"],"to_kinds":["record"]}
    link={"type_id":t,"from_kind":"person","from_id":a,"to_kind":"record","to_id":b}
    cmd("add_custom_link",id=l,link=link,new_type=schema)
    # Reproduce a v5 database with pre-details history rows.
    store=Archives(tmp_path)
    db=sqlite3.connect(store.path(UUID(pid)))
    try:
        for seq,before,after in db.execute("SELECT seq,before_state,after_state FROM history").fetchall():
            states=[json.loads(before),json.loads(after)]
            for state in states:
                for row in state:
                    if row["table"]=="custom_links" and row["row"]:row["row"].pop("details",None)
            db.execute("UPDATE history SET before_state=?,after_state=? WHERE seq=?",(*map(json.dumps,states),seq))
        db.execute("ALTER TABLE custom_links DROP COLUMN details")
        db.execute("PRAGMA user_version=5");db.commit()
    finally:db.close()
    cmd("undo");cmd("redo")
    details={"role":"Engineer","start":{"precision":"year","original_text":"1971"},"end":{"precision":"year","original_text":"1994"},"status":"supported","source_ids":[source],"fields":[{"label":"Department","kind":"key_value","value":"Example"}]}
    cmd("update_custom_link",id=l,link={**link,"details":{**details,"source_ids":[str(uuid4())]}},status=422)
    cmd("update_custom_link",id=l,link={**link,"details":details})
    g=c.get(url+"/graph").json()
    assert g["custom_links"][0]["details"]["role"]=="Engineer"
    assert g["relationships"]==[]
    r=c.post("/api/v1/portable/import",content=c.get(url+"/portable").content)
    assert r.status_code==201,r.text
    assert c.get("/api/v1/projects/"+r.json()["id"]+"/graph").json()["custom_links"]==g["custom_links"]
    cmd("undo");assert c.get(url+"/graph").json()["custom_links"][0]["details"]["role"]==""
    cmd("redo");assert c.get(url+"/graph").json()["custom_links"]==g["custom_links"]
