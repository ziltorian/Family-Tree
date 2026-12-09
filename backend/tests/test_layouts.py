from uuid import uuid4
from fastapi.testclient import TestClient
from familytree.api import create_app

def test_layouts_independent_and_portable(tmp_path):
    c=TestClient(create_app(tmp_path),base_url="http://localhost")
    c.headers["x-familytree-session"]=c.get("/api/v1/session").json()["token"]
    pid=c.post("/api/v1/projects",json={"name":"Synthetic"}).json()["id"]
    url=f"/api/v1/projects/{pid}"
    p,l,r=str(uuid4()),str(uuid4()),str(uuid4())
    def cmd(rev,op,**kw):
        return c.post(url+"/commands",json={"command_id":str(uuid4()),"expected_revision":rev,"op":op,**kw})
    assert cmd(0,"add_person",id=p,person={}).status_code==200
    assert cmd(1,"add_record",id=r,record={"kind":"story","title":"Story","people":[p]}).status_code==200
    layout={"name":"Branch","positions":[{"id":p,"x":200,"y":400}],"record_positions":[{"id":r,"x":800,"y":90}],"focus_id":p}
    assert cmd(2,"add_layout",id=l,layout=layout).status_code==200
    g=c.get(url+"/graph").json()
    assert g["people"][0]["position"]=={"x":0,"y":0}
    assert g["layouts"][0]["positions"][0]["x"]==200
    assert g["layouts"][0]["record_positions"][0]["x"]==800
    assert cmd(3,"update_layout",id=l,layout={**layout,"focus_id":str(uuid4())}).status_code==422
    assert cmd(3,"delete_layout",id=l).status_code==200
    assert cmd(4,"undo").status_code==200
    copy=c.post("/api/v1/portable/import",content=c.get(url+"/portable").content)
    assert copy.status_code==201,copy.text
    assert c.get(f"/api/v1/projects/{copy.json()['id']}/graph").json()["layouts"]==g["layouts"]
