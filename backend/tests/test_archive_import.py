import gzip
import hashlib
import io
import json
import zipfile
from fastapi.testclient import TestClient
from familytree.api import create_app

def test_unified_import_content_and_confirmation(tmp_path):
    c=TestClient(create_app(tmp_path),base_url="http://localhost")
    c.headers["x-familytree-session"]=c.get("/api/v1/session").json()["token"]
    pid=c.post("/api/v1/projects",json={"name":"Synthetic"}).json()["id"]
    url=f"/api/v1/projects/{pid}"
    before=c.get(url+"/graph").json()
    zip_data=c.get(url+"/portable").content
    legacy=json.dumps({"nodes":[],"edges":[]}).encode()
    ged=b"0 HEAD\n1 GEDC\n2 VERS 7.0\n0 @I1@ INDI\n1 NAME Synthetic /Example/\n0 TRLR\n"
    endpoint="/api/v1/archive-import"
    for kind,raw in (("portable",zip_data),("legacy",legacy),("legacy",gzip.compress(legacy)),("gedcom",ged)):
        count=len(c.get("/api/v1/projects").json()["projects"])
        preview=c.post(endpoint+"/preview",content=raw)
        assert preview.status_code==200,preview.text
        report=preview.json()
        assert report["kind"]==kind
        assert report["sha256"]==hashlib.sha256(raw).hexdigest()
        assert len(c.get("/api/v1/projects").json()["projects"])==count
        wrong=c.post(endpoint+"/confirm",params={"sha256":report["sha256"],"name":"Changed"},content=raw+b"x")
        assert wrong.status_code==409,wrong.text
        assert len(c.get("/api/v1/projects").json()["projects"])==count
        imported=c.post(endpoint+"/confirm",params={"sha256":report["sha256"],"name":"Copy "+kind},content=raw)
        assert imported.status_code==201,imported.text
        assert imported.json()["id"]!=pid
        assert len(c.get("/api/v1/projects").json()["projects"])==count+1
        assert c.get(url+"/graph").json()==before
    for raw in (b"SQLite format 3\x00",b"not an archive",b'{"nodes":[],"edges":null}',b"PK\x03\x04broken"):
        count=len(c.get("/api/v1/projects").json()["projects"])
        result=c.post(endpoint+"/preview",content=raw)
        assert result.status_code==422,result.text
        assert len(c.get("/api/v1/projects").json()["projects"])==count

def test_portable_preview_validates_media_and_does_not_create_archive(tmp_path):
    c=TestClient(create_app(tmp_path),base_url="http://localhost")
    c.headers["x-familytree-session"]=c.get("/api/v1/session").json()["token"]
    pid=c.post("/api/v1/projects",json={"name":"Synthetic"}).json()["id"]
    url=f"/api/v1/projects/{pid}"
    from PIL import Image
    from uuid import uuid4
    photo=io.BytesIO()
    Image.new("RGB",(4,4)).save(photo,"PNG")
    raw=photo.getvalue()
    asset=c.post(url+"/assets",content=raw).json()
    record=str(uuid4())
    result=c.post(url+"/commands",json={"op":"add_record","command_id":str(uuid4()),"expected_revision":0,"id":record,"record":{"kind":"photo","title":"Synthetic","asset_hash":asset["hash"]}})
    assert result.status_code==200,result.text
    exported=c.get(url+"/portable").content
    report=c.post("/api/v1/archive-import/preview",content=exported).json()
    assert report["assets"]==1 and report["asset_bytes"]==len(raw) and report["records"]==1
    invalid=io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(exported)) as z,zipfile.ZipFile(invalid,"w") as out:
        for name in z.namelist():
            out.writestr(name,b"corrupt" if name.startswith("assets/") else z.read(name))
    assert c.post("/api/v1/archive-import/preview",content=invalid.getvalue()).status_code==422
    assert len(c.get("/api/v1/projects").json()["projects"])==1
    assert not list(tmp_path.glob(".portable-*"))
