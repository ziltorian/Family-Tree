from uuid import uuid4
from io import BytesIO
from PIL import Image
from fastapi.testclient import TestClient
from familytree.api import create_app
import familytree.api as api_module

def test_opt_in_region_detection(tmp_path,monkeypatch):
    c=TestClient(create_app(tmp_path),base_url="http://localhost")
    c.headers["x-familytree-session"]=c.get("/api/v1/session").json()["token"]
    pid=c.post("/api/v1/projects",json={"name":"Synthetic"}).json()["id"]
    rid=str(uuid4())
    url=f"/api/v1/projects/{pid}"
    image=BytesIO()
    Image.new("RGB",(10,10)).save(image,"PNG")
    asset=c.post(url+"/assets",content=image.getvalue()).json()
    result=c.post(url+"/commands",json={"op":"add_record","command_id":str(uuid4()),"expected_revision":0,
        "id":rid,"record":{"kind":"photo","title":"Synthetic","asset_hash":asset["hash"]}})
    assert result.status_code==200
    assert c.post(url+f"/records/{rid}/detect-regions").status_code==403
    monkeypatch.setattr(api_module,"detect_faces",lambda raw:{"regions":[{"x":0.1,"y":0.1,"width":0.5,"height":0.5}],"method":"synthetic","identity_inference":False})
    enabled=TestClient(create_app(tmp_path,enable_face_detection=True),base_url="http://localhost")
    enabled.headers["x-familytree-session"]=enabled.get("/api/v1/session").json()["token"]
    result=enabled.post(url+f"/records/{rid}/detect-regions")
    assert result.status_code==200
    assert result.json()["identity_inference"] is False
    assert enabled.get(url+"/graph").json()["records"][0]["faces"]==[]
