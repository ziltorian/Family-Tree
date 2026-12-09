import io
import zipfile
import json
import hashlib
from uuid import uuid4
from PIL import Image
from fastapi.testclient import TestClient
from familytree.api import create_app

def test_portable_roundtrip(tmp_path):
    c=TestClient(create_app(tmp_path),base_url="http://localhost")
    c.headers["x-familytree-session"]=c.get("/api/v1/session").json()["token"]
    pid=c.post("/api/v1/projects",json={"name":"Test"}).json()["id"]
    url=f"/api/v1/projects/{pid}"
    p,r=str(uuid4()),str(uuid4())
    def cmd(rev,op,**kw):
        response=c.post(url+"/commands",json={"command_id":str(uuid4()),"expected_revision":rev,"op":op,**kw})
        assert response.status_code==200,response.text
    cmd(0,"add_person",id=p,person={"given_names":"A"},position={"id":p,"x":12,"y":34})
    assert c.post(url+"/commands",json={"command_id":str(uuid4()),"expected_revision":1,"op":"set_person_avatar_color","id":p,"color":"blue"}).status_code==200
    img=io.BytesIO()
    Image.new("RGB",(4,4)).save(img,"PNG")
    raw=img.getvalue()
    asset=c.post(url+"/assets",content=raw).json()
    cmd(2,"add_record",id=r,record={"kind":"photo","title":"Photo","people":[p],"asset_hash":asset["hash"]})
    response=c.get(url+"/portable")
    assert response.status_code==200,response.text
    with zipfile.ZipFile(io.BytesIO(response.content)) as archive:
        manifest=json.loads(archive.read("manifest.json"))
        assert manifest["version"]==9
        data=json.loads(archive.read("data.json"))
        assert data["people"][0]["person"]["avatar_color"]=="blue"
    imported=c.post("/api/v1/portable/import",content=response.content)
    assert imported.status_code==201,imported.text
    copy=imported.json()["id"]
    assert copy!=pid
    graph=c.get(f"/api/v1/projects/{copy}/graph").json()
    assert graph["people"][0]["id"]==p and graph["people"][0]["position"]=={"x":12,"y":34}
    assert graph["people"][0]["avatar_color"]=="blue"
    assert graph["records"][0]["people"]==[p]
    assert c.get(f"/api/v1/projects/{copy}/records/{r}/file").content==raw
    assert not graph["can_undo"]
    bad=io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(response.content)) as z,zipfile.ZipFile(bad,"w") as out:
        for name in z.namelist():
            out.writestr(name,b"broken" if name=="data.json" else z.read(name))
    assert c.post("/api/v1/portable/import",content=bad.getvalue()).status_code==422
    assert len(c.get("/api/v1/projects").json()["projects"])==2

    def rewrite_portable(version, mutate):
        output=io.BytesIO()
        with zipfile.ZipFile(io.BytesIO(response.content)) as source,zipfile.ZipFile(output,"w",zipfile.ZIP_DEFLATED) as target:
            manifest=json.loads(source.read("manifest.json"))
            data=json.loads(source.read("data.json"))
            mutate(data)
            raw=json.dumps(data,ensure_ascii=False,separators=(",",":")).encode()
            manifest["version"]=version
            manifest["files"]["data.json"]={"sha256":hashlib.sha256(raw).hexdigest(),"size":len(raw)}
            target.writestr("data.json",raw)
            for name in source.namelist():
                if name not in ("manifest.json","data.json"):
                    target.writestr(name,source.read(name))
            target.writestr("manifest.json",json.dumps(manifest,separators=(",",":")))
        return output.getvalue()
    for version in range(1,9):
        legacy=rewrite_portable(version,lambda data:data["people"][0]["person"].pop("avatar_color"))
        legacy_import=c.post("/api/v1/portable/import",content=legacy)
        assert legacy_import.status_code==201,legacy_import.text
        legacy_graph=c.get(f"/api/v1/projects/{legacy_import.json()['id']}/graph").json()
        assert legacy_graph["people"][0]["avatar_color"] is None
    for invalid_color in ("unknown",[],{"color":"blue"}):
        invalid=rewrite_portable(9,lambda data,color=invalid_color:data["people"][0]["person"].update(avatar_color=color))
        projects_before=len(c.get("/api/v1/projects").json()["projects"])
        rejected=c.post("/api/v1/portable/import",content=invalid)
        assert rejected.status_code==422
        assert len(c.get("/api/v1/projects").json()["projects"])==projects_before
    malformed_person={
        9:lambda data:data["people"][0].update(person=[["given_names","A"],["avatar_color","orange"],["avatar_color","blue"]]),
        8:lambda data:data["people"][0].update(person=[["given_names","A"],["given_names","B"]]),
    }
    for version in (9,8):
        malformed=rewrite_portable(version,malformed_person[version])
        projects_before=len(c.get("/api/v1/projects").json()["projects"])
        rejected=c.post("/api/v1/portable/import",content=malformed)
        assert rejected.status_code==422
        assert len(c.get("/api/v1/projects").json()["projects"])==projects_before


def test_portable_rejects_ambiguous_manifest_and_nonstandard_entries(tmp_path):
    c=TestClient(create_app(tmp_path),base_url="http://localhost")
    c.headers["x-familytree-session"]=c.get("/api/v1/session").json()["token"]
    pid=c.post("/api/v1/projects",json={"name":"Synthetic"}).json()["id"]
    url=f"/api/v1/projects/{pid}"
    graph=c.get(url+"/graph").json()
    response=c.get(url+"/portable")
    assert response.status_code==200
    with zipfile.ZipFile(io.BytesIO(response.content)) as source:
        manifest=json.loads(source.read("manifest.json"))
        data=source.read("data.json")

    def build(m=None,payload=data,extra=None,compression=zipfile.ZIP_DEFLATED):
        output=io.BytesIO()
        value=json.loads(json.dumps(manifest))
        value["files"]["data.json"]={"sha256":hashlib.sha256(payload).hexdigest(),"size":len(payload)}
        if callable(m):m(value)
        raw=m if isinstance(m,bytes) else json.dumps(value).encode()
        with zipfile.ZipFile(output,"w",compression=compression) as z:
            z.writestr("manifest.json",raw)
            z.writestr("data.json",payload)
            if extra:z.writestr(*extra)
        return output.getvalue()

    bad=[
        build(b'{"format":"FamilyTree","format":"FamilyTree","version":9,"files":{}}'),
        build(lambda m:m.update(version=9.0)),
        build(lambda m:m.update(version=True)),
        build(lambda m:m["files"]["data.json"].update(size=str(len(data)))),
        build(lambda m:m["files"]["data.json"].update(sha256="x"*64)),
        build(lambda m:m.update(files=[])),
        build(payload=data[:-1]+b',"people":[]}'),
        build(payload=data[:-1]+b',"unknown":NaN}'),
        build(payload=data[:-1]+b',"unknown":1e999}'),
        build(extra=("../escape.txt",b"synthetic")),
        build(compression=zipfile.ZIP_BZIP2),
    ]
    symlink=zipfile.ZipInfo("legacy/original.ged")
    symlink.create_system=3
    symlink.external_attr=0o120777<<16
    bad.append(build(extra=(symlink,b"synthetic")))
    for raw in bad:
        rejected=c.post("/api/v1/portable/import",content=raw)
        assert rejected.status_code==422,rejected.text
        assert len(c.get("/api/v1/projects").json()["projects"])==1
        assert c.get(url+"/graph").json()==graph
    assert not (tmp_path/"escape.txt").exists()
    assert not list(tmp_path.glob(".portable-*"))
