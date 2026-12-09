from uuid import uuid4
from fastapi.testclient import TestClient
from familytree.api import create_app

def test_custom_types_dependencies_undo_and_portable(tmp_path):
    c=TestClient(create_app(tmp_path),base_url="http://localhost")
    c.headers["x-familytree-session"]=c.get("/api/v1/session").json()["token"]
    pid=c.post("/api/v1/projects",json={"name":"Synthetic"}).json()["id"]
    url=f"/api/v1/projects/{pid}"
    rev=0
    def cmd(op,status=200,**kw):
        nonlocal rev
        r=c.post(url+"/commands",json={"command_id":str(uuid4()),"expected_revision":rev,"op":op,**kw})
        assert r.status_code==status,r.text
        if status==200:rev=r.json()["revision"]
    a,b,typ,field,rec,link_type,link=[str(uuid4()) for _ in range(7)]
    cmd("add_person",id=a,person={"given_names":"A"})
    cmd("add_person",id=b,person={"given_names":"B"})
    schema={"category":"node","name":"Образование","fields":[{"id":field,"name":"Учебное заведение","kind":"text"}]}
    cmd("add_type",id=typ,definition=schema)
    record={"kind":"custom","title":"Школа","custom_type_id":typ,"custom_values":{field:"Школа 1"},"people":[a,b]}
    cmd("add_record",id=rec,record=record)
    cmd("update_type",422,id=typ,definition={**schema,"fields":[]})
    cmd("delete_type",409,id=typ)
    cmd("update_type",id=typ,definition={**schema,"name":"Учёба","fields":[{"id":field,"name":"Школа","kind":"text"}]})
    link_definition={"category":"link","name":"Друзья","symmetric":True}
    value={"type_id":link_type,"from_kind":"person","from_id":a,"to_kind":"person","to_id":b}
    cmd("add_custom_link",id=link,link=value,new_type=link_definition)
    cmd("add_custom_link",409,id=str(uuid4()),link={**value,"from_id":b,"to_id":a})
    cmd("delete_type",409,id=link_type)
    cmd("update_type",422,id=link_type,definition={**link_definition,"symmetric":False})
    cmd("update_type",id=link_type,definition={**link_definition,"name":"Дружба","retired":True})
    g=c.get(url+"/graph").json()
    assert g["relationships"]==[] and len(g["custom_links"])==1
    assert g["records"][0]["custom_values"][field]=="Школа 1"
    cmd("undo")
    assert not next(t for t in c.get(url+"/graph").json()["types"] if t["id"]==link_type)["retired"]
    cmd("redo")
    cmd("delete_person",id=a)
    assert not c.get(url+"/graph").json()["custom_links"]
    cmd("restore_person",id=a)
    g=c.get(url+"/graph").json()
    imported=c.post("/api/v1/portable/import",content=c.get(url+"/portable").content)
    assert imported.status_code==201,imported.text
    copy=c.get(f"/api/v1/projects/{imported.json()['id']}/graph").json()
    for key in ("types","custom_links","people","records","relationships"):
        assert copy[key]==g[key]
