import io
from uuid import uuid4
from PIL import Image
from fastapi.testclient import TestClient
from familytree.api import create_app

def test_photo_dedup_and_undo_restore(tmp_path):
    c=TestClient(create_app(tmp_path),base_url="http://localhost")
    c.headers["x-familytree-session"]=c.get("/api/v1/session").json()["token"]
    pid=c.post("/api/v1/projects",json={"name":"Test"}).json()["id"]
    url=f"/api/v1/projects/{pid}"
    person,rid=str(uuid4()),str(uuid4())
    def cmd(rev,op,**payload):
        res=c.post(url+"/commands",json={"command_id":str(uuid4()),"expected_revision":rev,"op":op,**payload})
        assert res.status_code==200,res.text
    cmd(0,"add_person",id=person,person={"given_names":"A"})
    image=io.BytesIO()
    Image.new("RGB",(20,30),"red").save(image,"PNG")
    raw=image.getvalue()
    a=c.post(url+"/assets",content=raw)
    assert a.status_code==200,a.text
    assert c.post(url+"/assets",content=raw).json()==a.json()
    assert c.post(url+"/assets",content=b"<html>").status_code==422
    cmd(1,"add_record",id=rid,record={"kind":"photo","title":"Photo","people":[person],"asset_hash":a.json()["hash"],"original_name":"photo.png"})
    assert c.get(url+f"/records/{rid}/file").content==raw
    assert c.get(url+f"/records/{rid}/preview").headers["content-type"]=="image/jpeg"
    cmd(2,"delete_record",id=rid)
    assert c.get(url+f"/records/{rid}/file").status_code==404
    cmd(3,"undo")
    assert len(c.get(url+"/graph").json()["records"])==1
    cmd(4,"add_record",id=str(uuid4()),record={"kind":"story","title":"Story","people":[person]})
    assert len(c.get(url+"/graph").json()["records"])==2
    backup=c.post(url+"/backup").json()["filename"]
    copy=c.post(url+"/restore",json={"filename":backup,"name":"Copy"}).json()["id"]
    assert c.get(f"/api/v1/projects/{copy}/records/{rid}/file").content==raw
