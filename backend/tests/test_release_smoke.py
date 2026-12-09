from uuid import uuid4
from fastapi.testclient import TestClient
from familytree.api import create_app

def test_health_does_not_touch_archives(tmp_path):
    root=tmp_path/"data"
    frontend=tmp_path/"frontend"
    c=TestClient(create_app(root,frontend),base_url="http://localhost")
    assert c.get("/api/v1/health").json()=={"status":"ready","frontend_ready":False}
    assert not list(root.iterdir())
    frontend.mkdir()
    (frontend/"index.html").write_text("<html>test</html>",encoding="utf-8")
    c=TestClient(create_app(root,frontend),base_url="http://localhost")
    assert c.get("/api/v1/health").json()["frontend_ready"] is True
    assert c.get("/").text=="<html>test</html>"

def test_backup_restores_history_independently(tmp_path):
    c=TestClient(create_app(tmp_path),base_url="http://localhost")
    c.headers["x-familytree-session"]=c.get("/api/v1/session").json()["token"]
    pid=c.post("/api/v1/projects",json={"name":"Original"}).json()["id"]
    url=f"/api/v1/projects/{pid}"
    person=str(uuid4())
    body={"op":"add_person","command_id":str(uuid4()),"expected_revision":0,"id":person,"person":{"given_names":"Test"}}
    assert c.post(url+"/commands",json=body).status_code==200
    backup=c.post(url+"/backup").json()["filename"]
    copy=c.post(url+"/restore",json={"filename":backup,"name":"Copy"}).json()["id"]
    new=f"/api/v1/projects/{copy}"
    assert c.get(new+"/graph").json()["can_undo"]
    assert c.post(new+"/commands",json=body).json()["revision"]==1
    for revision,op,count in [(1,"undo",0),(2,"redo",1)]:
        result=c.post(new+"/commands",json={"op":op,"command_id":str(uuid4()),"expected_revision":revision})
        assert result.status_code==200,result.text
        assert len(c.get(new+"/graph").json()["people"])==count
        assert len(c.get(url+"/graph").json()["people"])==1
    assert c.get(url+"/graph").json()["revision"]==1
