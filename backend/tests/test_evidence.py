from uuid import uuid4
from fastapi.testclient import TestClient
from familytree.api import create_app

def test_linked_claims_and_relation_edit(tmp_path):
    c=TestClient(create_app(tmp_path),base_url="http://localhost")
    c.headers["x-familytree-session"]=c.get("/api/v1/session").json()["token"]
    p=c.post("/api/v1/projects",json={"name":"Test"}).json()["id"]
    url=f"/api/v1/projects/{p}"
    a,b,rel,source,claim,other=[str(uuid4()) for _ in range(6)]
    def cmd(rev,op,**kw):
        return c.post(url+"/commands",json={"expected_revision":rev,"command_id":str(uuid4()),"op":op,**kw})
    assert cmd(0,"add_person",id=a,person={}).status_code==200
    assert cmd(1,"add_person",id=b,person={}).status_code==200
    assert cmd(2,"add_relationship",id=rel,relationship={"from_id":a,"to_id":b,"kind":"parent"}).status_code==200
    assert cmd(3,"update_relationship",id=rel,relationship={"from_id":b,"to_id":a,"kind":"parent"}).status_code==200
    assert cmd(4,"undo").status_code==200
    assert c.get(url+"/graph").json()["relationships"][0]["from_id"]==a
    assert cmd(5,"add_record",id=source,record={"kind":"source","title":"Archive register"}).status_code==200
    data={"kind":"claim","title":"1890","claim_key":"Birth year","people":[a],"links":[{"target_id":source,"kind":"source","note":"page 2"}]}
    assert cmd(6,"add_record",id=claim,record=data).status_code==200
    assert cmd(7,"add_record",id=other,record={**data,"title":"1891","claim_status":"disputed"}).status_code==200
    assert cmd(8,"update_record",id=claim,record={**data,"links":[{"target_id":claim,"kind":"related"}]}).status_code==422
    assert len(c.get(url+"/graph").json()["records"])==3
    raw=c.get(url+"/portable").content
    copy=c.post("/api/v1/portable/import",content=raw)
    assert copy.status_code==201,copy.text
    records=c.get(f"/api/v1/projects/{copy.json()['id']}/graph").json()["records"]
    assert next(r for r in records if r["id"]==claim)["links"][0]["note"]=="page 2"
