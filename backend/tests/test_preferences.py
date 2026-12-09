from uuid import UUID
from fastapi.testclient import TestClient
from familytree.api import create_app

def client(path):
    c=TestClient(create_app(path),base_url="http://localhost")
    c.headers["x-familytree-session"]=c.get("/api/v1/session").json()["token"]
    return c

def test_preferences_persist_without_archive_revision(tmp_path):
    with client(tmp_path) as c:
        p=c.post("/api/v1/projects",json={"name":"Synthetic"}).json()["id"]
        assert c.post("/api/v1/preferences",json={"theme":"dark"}).status_code==200
        url=f"/api/v1/projects/{p}/viewport?view=graph"
        assert c.get(url).json() is None
        assert c.post(url,json={"x":-100,"y":200,"zoom":0.8}).status_code==200
        assert c.post(url,json={"x":0,"y":0,"zoom":0}).status_code==422
        assert c.get(f"/api/v1/projects/{p}/graph").json()["revision"]==0
    with client(tmp_path) as c:
        assert c.get("/api/v1/preferences").json()=={"theme":"dark"}
        assert c.get(url).json()=={"x":-100,"y":200,"zoom":0.8}
        assert c.get(f"/api/v1/projects/{p}/viewport?view=tree").json() is None

def test_media_roots_local_and_persistent(tmp_path):
    folder=tmp_path/"Фотографии"
    folder.mkdir()
    root=tmp_path/"data"
    url="/api/v1/preferences/media-roots"
    with client(root) as c:
        p=c.post("/api/v1/projects",json={"name":"Synthetic"}).json()["id"]
        before=c.get(f"/api/v1/projects/{p}/graph").json()
        assert c.get(url).json()=={"roots":[]}
        for bad in ["relative",str(tmp_path/"missing"),str(tmp_path.anchor)]:
            assert c.post(url,json={"action":"add","path":bad}).status_code==422
        for _ in range(2):
            r=c.post(url,json={"action":"add","path":str(folder)})
            assert r.status_code==200
            assert r.json()=={"roots":[str(folder.resolve())]}
        assert c.get(f"/api/v1/projects/{p}/graph").json()==before
    folder.rmdir()
    with client(root) as c:
        assert c.get(url).json()=={"roots":[str(folder.resolve())]}
        assert c.post(url,json={"action":"remove","path":str(folder.resolve())}).json()=={"roots":[]}
