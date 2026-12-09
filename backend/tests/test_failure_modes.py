"""Regression tests for atomicity, concurrency, hostile imports and local access."""
from concurrent.futures import ThreadPoolExecutor
import hashlib
import io
import json
import sqlite3
import zipfile
from uuid import UUID,uuid4
import pytest
from pydantic import TypeAdapter
from fastapi.testclient import TestClient
from familytree.api import create_app
from familytree.domain import Command
from familytree.storage import Archives,StoreError

def client(root):
    c=TestClient(create_app(root),base_url="http://localhost")
    c.headers["x-familytree-session"]=c.get("/api/v1/session").json()["token"]
    return c

def add_command(rev=0):
    return {"op":"add_person","command_id":str(uuid4()),"expected_revision":rev,
            "id":str(uuid4()),"person":{"given_names":"Synthetic"}}

def test_simultaneous_archive_writes(tmp_path):
    store=Archives(tmp_path)
    pid=UUID(store.create("Synthetic")["id"])
    def send(body):
        try:
            return ("ok",store.apply(pid,TypeAdapter(Command).validate_python(body)))
        except StoreError as e:
            return (e.code,None)
    bodies=[add_command(),add_command()]
    with ThreadPoolExecutor(max_workers=2) as pool:
        results=list(pool.map(send,bodies))
    assert sorted(x[0] for x in results)==["ok","revision_conflict"]
    assert store.graph(pid)["revision"]==1
    assert len(store.graph(pid)["people"])==1
    winner=bodies[next(i for i,r in enumerate(results) if r[0]=="ok")]
    assert send(winner)[1]["revision"]==1
    assert store.graph(pid)["revision"]==1

def test_sqlite_full_rolls_back_uncommitted_write(tmp_path,monkeypatch):
    c=client(tmp_path)
    pid=c.post("/api/v1/projects",json={"name":"Synthetic"}).json()["id"]
    url=f"/api/v1/projects/{pid}"
    original=Archives.capture
    calls=0
    def broken(db,targets):
        nonlocal calls
        calls+=1
        if calls==2:
            exc=sqlite3.OperationalError("synthetic disk full")
            exc.sqlite_errorcode=sqlite3.SQLITE_FULL
            raise exc
        return original(db,targets)
    body=add_command()
    with monkeypatch.context() as m:
        m.setattr(Archives,"capture",staticmethod(broken))
        response=c.post(url+"/commands",json=body)
        assert response.status_code==507,response.text
    g=c.get(url+"/graph").json()
    assert g["revision"]==0 and not g["people"] and not g["can_undo"]
    assert c.post(url+"/commands",json=body).status_code==200
    assert c.get(url+"/graph").json()["revision"]==1

@pytest.mark.parametrize("version",[1,2,3,4,5,6,7])
def test_all_supported_migrations_keep_data(tmp_path,version):
    store=Archives(tmp_path)
    pid=UUID(store.create("Migration test")["id"])
    body=add_command()
    store.apply(pid,TypeAdapter(Command).validate_python(body))
    db=sqlite3.connect(store.path(pid))
    try:
        if version<=6:
            db.execute("DROP TABLE saved_views")
        if version<=4:
            db.execute("DROP TABLE custom_links")
            db.execute("DROP TABLE extension_types")
        elif version==5:
            db.execute("ALTER TABLE custom_links DROP COLUMN details")
        if version<=3:
            db.execute("DROP TABLE layouts")
        if version<=2:
            db.execute("DROP TABLE records")
            db.execute("DROP TABLE assets")
        if version==1:
            db.execute("DROP TABLE history")
        db.execute(f"PRAGMA user_version={version}")
        db.commit()
    finally:
        db.close()
    g=Archives(tmp_path).graph(pid)
    assert g["revision"]==1 and g["people"][0]["id"]==body["id"]
    assert g["records"]==[] and g["layouts"]==[]
    with store.connection(pid) as db:
        assert db.execute("PRAGMA user_version").fetchone()[0]==8
        assert db.execute("PRAGMA integrity_check").fetchone()[0]=="ok"
    snapshots=list((tmp_path/".backups"/str(pid)).glob("*.sqlite"))
    assert len(snapshots)==1
    db=sqlite3.connect(snapshots[0])
    try:
        assert db.execute("PRAGMA user_version").fetchone()[0]==version
    finally:
        db.close()

@pytest.mark.parametrize("headers",[
    {"host":"evil.example"},
    {"host":"localhost.evil.example"},
    {"origin":"https://evil.example"},
    {"sec-fetch-site":"cross-site"},
    {"x-familytree-session":"invalid"},
])
def test_mutation_rejects_untrusted_requests(tmp_path,headers):
    c=client(tmp_path)
    assert c.post("/api/v1/projects",json={"name":"Do not create"},headers=headers).status_code==403
    assert c.get("/api/v1/projects").json()["projects"]==[]

def mutate_zip(raw,change):
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        entries={name:z.read(name) for name in z.namelist()}
    data=json.loads(entries["data.json"])
    manifest=json.loads(entries["manifest.json"])
    change(data,entries,manifest)
    entries["data.json"]=json.dumps(data).encode()
    # Recompute checksums to ensure structural validation is exercised, not just hash checks.
    manifest["files"]={name:{"size":len(body),"sha256":hashlib.sha256(body).hexdigest()}
                       for name,body in entries.items() if name!="manifest.json"}
    entries["manifest.json"]=json.dumps(manifest).encode()
    out=io.BytesIO()
    with zipfile.ZipFile(out,"w") as z:
        for name,body in entries.items():
            z.writestr(name,body)
    return out.getvalue()

@pytest.mark.parametrize("case",["dangling","cycle","extra_path","duplicate_person","bad_layout","unsupported_version"])
def test_portable_invalid_structure_is_not_published(tmp_path,case):
    c=client(tmp_path)
    pid=c.post("/api/v1/projects",json={"name":"Synthetic"}).json()["id"]
    url=f"/api/v1/projects/{pid}"
    a,b=add_command(),add_command(1)
    assert c.post(url+"/commands",json=a).status_code==200
    assert c.post(url+"/commands",json=b).status_code==200
    raw=c.get(url+"/portable").content
    def change(data,entries,manifest):
        def edge(x,y):
            return {"id":str(uuid4()),"from_id":x,"to_id":y,"kind":"parent","subtype":"biological","note":""}
        if case=="dangling":
            data["relationships"].append(edge(a["id"],str(uuid4())))
        elif case=="cycle":
            data["relationships"]=[edge(a["id"],b["id"]),edge(b["id"],a["id"])]
        elif case=="extra_path":
            entries["../escape.txt"]=b"unexpected"
        elif case=="duplicate_person":
            data["people"].append(data["people"][0])
        elif case=="bad_layout":
            data["layouts"]=[{"id":str(uuid4()),"layout":{"name":"bad","positions":[{"id":str(uuid4()),"x":0,"y":0}]}}]
        else:
            manifest["version"]=999
    result=c.post("/api/v1/portable/import",content=mutate_zip(raw,change))
    assert result.status_code==422,result.text
    assert [p["id"] for p in c.get("/api/v1/projects").json()["projects"]]==[pid]
    assert not (tmp_path.parent/"escape.txt").exists()
