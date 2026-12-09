import json
from uuid import uuid4,UUID
from fastapi.testclient import TestClient
from familytree.api import create_app
from familytree.storage import Archives

def test_legacy_names_and_receipts_and_portable(tmp_path):
    c=TestClient(create_app(tmp_path),base_url="http://localhost")
    c.headers["x-familytree-session"]=c.get("/api/v1/session").json()["token"]
    pid=c.post("/api/v1/projects",json={"name":"Test"}).json()["id"]
    url=f"/api/v1/projects/{pid}"
    id=str(uuid4())
    body={"command_id":str(uuid4()),"expected_revision":0,"op":"add_person","id":id,"person":{"given_names":"Анна","family_name":"Примерова","aliases":["Аня"]}}
    assert c.post(url+"/commands",json=body).status_code==200
    store=Archives(tmp_path)
    with store.connection(UUID(pid),write=True) as db:
        for table,col,key in [("people","data",id),("commands","request",body["command_id"])]:
            raw=json.loads(db.execute(f"SELECT {col} FROM {table} WHERE id=?",(key,)).fetchone()[0])
            target=raw if table=="people" else raw["person"]
            for k in ("patronymic","birth_family_name","name_history","life_status"):target.pop(k,None)
            db.execute(f"UPDATE {table} SET {col}=? WHERE id=?",(json.dumps(raw),key))
    assert c.post(url+"/commands",json=body).json()["revision"]==1
    legacy=c.get(url+"/graph").json()["people"][0]
    assert legacy["life_status"]=="unknown" and legacy["aliases"]==["Аня"]
    person={**body["person"],"patronymic":"Ивановна","birth_family_name":"Ранняя","life_status":"alive","name_history":[
       {"given_names":"Анна","family_name":"Ранняя","reason":"birth","end":{"precision":"year","original_text":"2010"}},
       {"given_names":"Анна","family_name":"Вторая","reason":"marriage","start":{"precision":"year","original_text":"2010"}}]}
    def update(rev,data):
        return c.post(url+"/commands",json={"command_id":str(uuid4()),"expected_revision":rev,"op":"update_person","id":id,"person":data})
    assert update(1,person).status_code==200
    assert update(2,{**person,"death":{"precision":"exact","start":"2020-01-01"}}).status_code==422
    graph=c.get(url+"/graph").json()
    assert graph["revision"]==2 and len(graph["people"][0]["name_history"])==2
    imported=c.post("/api/v1/portable/import",content=c.get(url+"/portable").content)
    assert imported.status_code==201,imported.text
    copy=c.get(f"/api/v1/projects/{imported.json()['id']}/graph").json()
    assert copy["people"]==graph["people"]
    assert c.post(url+"/commands",json={"command_id":str(uuid4()),"expected_revision":2,"op":"undo"}).status_code==200
    assert c.get(url+"/graph").json()["people"][0]["life_status"]=="unknown"

def test_person_avatar_color_set_reset_history_and_old_update(tmp_path):
    c=TestClient(create_app(tmp_path),base_url="http://localhost")
    c.headers["x-familytree-session"]=c.get("/api/v1/session").json()["token"]
    pid=c.post("/api/v1/projects",json={"name":"Synthetic"}).json()["id"]
    url=f"/api/v1/projects/{pid}"
    person_id=str(uuid4())
    def command(rev,op,**payload):
        return c.post(url+"/commands",json={"command_id":str(uuid4()),"expected_revision":rev,"op":op,**payload})
    assert command(0,"add_person",id=person_id,person={"given_names":"Synthetic"}).status_code==200
    set_color={"command_id":str(uuid4()),"expected_revision":1,"op":"set_person_avatar_color","id":person_id,"color":"purple"}
    assert c.post(url+"/commands",json=set_color).status_code==200
    assert c.post(url+"/commands",json=set_color).json()["revision"]==2
    same_color={"command_id":str(uuid4()),"expected_revision":2,"op":"set_person_avatar_color","id":person_id,"color":"purple"}
    same_result=c.post(url+"/commands",json=same_color)
    assert same_result.status_code==200 and same_result.json()["revision"]==2
    assert c.post(url+"/commands",json=same_color).json()["revision"]==2
    assert c.get(url+"/graph").json()["people"][0]["avatar_color"]=="purple"
    assert command(2,"update_person",id=person_id,person={"given_names":"Older client"}).status_code==200
    assert c.get(url+"/graph").json()["people"][0]["avatar_color"]=="purple"
    assert command(3,"undo").status_code==200
    assert c.get(url+"/graph").json()["people"][0]["avatar_color"]=="purple"
    assert command(4,"undo").status_code==200
    assert c.get(url+"/graph").json()["people"][0]["avatar_color"] is None
    assert command(5,"redo").status_code==200
    assert c.get(url+"/graph").json()["people"][0]["avatar_color"]=="purple"
    invalid=command(6,"set_person_avatar_color",id=person_id,color="#ff0000")
    assert invalid.status_code==422
    assert command(6,"set_person_avatar_color",id=person_id,color=None).status_code==200
    assert c.get(url+"/graph").json()["people"][0]["avatar_color"] is None
