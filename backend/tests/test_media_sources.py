import io
import json
import zipfile
from uuid import uuid4
from PIL import Image
from fastapi.testclient import TestClient
from familytree.api import create_app

def client(path):
    c=TestClient(create_app(path),base_url="http://localhost")
    c.headers["x-familytree-session"]=c.get("/api/v1/session").json()["token"]
    return c

def test_local_source_match_bind_and_private_roundtrip(tmp_path):
    data=tmp_path/"data"
    folder=tmp_path/"Фотографии"
    folder.mkdir()
    buf=io.BytesIO()
    Image.new("RGB",(4,4),"red").save(buf,"PNG")
    raw=buf.getvalue()
    # Same basename and size, different bytes; renamed exact copy.
    (folder/"original.png").write_bytes(b"x"*len(raw))
    exact=folder/"переименовано.png"
    exact.write_bytes(raw)
    with client(data) as c:
        pid=c.post("/api/v1/projects",json={"name":"Synthetic"}).json()["id"]
        url=f"/api/v1/projects/{pid}"
        asset=c.post(url+"/assets",content=raw).json()
        rid=str(uuid4())
        result=c.post(url+"/commands",json={"op":"add_record","command_id":str(uuid4()),"expected_revision":0,"id":rid,"record":{"kind":"photo","title":"Synthetic","asset_hash":asset["hash"],"original_name":"original.png"}})
        assert result.status_code==200,result.text
        before=c.get(url+"/graph").json()
        source=url+f"/records/{rid}/media-source"
        root=str(folder.resolve())
        assert c.post(source+"/search",json={"root":root}).status_code==403
        assert c.post("/api/v1/preferences/media-roots",json={"action":"add","path":root}).status_code==200
        report=c.post(source+"/search",json={"root":root})
        assert report.status_code==200,report.text
        assert report.json()["matches"]==[{"relative":exact.name,"size":len(raw)}]
        assert c.post(source+"/bind",json={"root":root,"relative":"original.png"}).status_code==409
        assert c.post(source+"/bind",json={"root":root,"relative":"../escape.png"}).status_code==422
        assert c.post(source+"/bind",json={"root":root,"relative":exact.name}).json()["state"]=="available"
        assert c.get(url+"/graph").json()==before
        archive=c.get(url+"/portable")
        assert archive.status_code==200
        with zipfile.ZipFile(io.BytesIO(archive.content)) as z:
            payload=json.loads(z.read("data.json"))
            assert root not in json.dumps(payload,ensure_ascii=False)
            assert exact.name not in json.dumps(payload,ensure_ascii=False)
            assert z.read("assets/"+asset["hash"])==raw
    with client(data) as c:
        assert c.post(source+"/status",json={}).json()["state"]=="available"
        exact.write_bytes(b"y"*len(raw))
        assert c.post(source+"/status",json={}).json()["state"]=="changed"
        exact.unlink()
        assert c.post(source+"/status",json={}).json()["state"]=="missing"
        assert c.post("/api/v1/preferences/media-roots",json={"action":"remove","path":root}).status_code==200
        assert c.post(source+"/status",json={}).json()["state"]=="not_approved"
        assert c.post(source+"/unbind",json={}).json()["state"]=="unlinked"
        assert c.get(url+"/graph").json()==before
        assert c.get(url+f"/records/{rid}/file").content==raw
