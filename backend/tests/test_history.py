from uuid import uuid4
import sqlite3
from fastapi.testclient import TestClient
from familytree.api import create_app

def connect(path):
    c=TestClient(create_app(path),base_url="http://localhost")
    c.headers["x-familytree-session"]=c.get("/api/v1/session").json()["token"]
    return c

def test_history_persists_and_redo_branch(tmp_path):
    with connect(tmp_path) as c:
        pid=c.post("/api/v1/projects",json={"name":"Семья"}).json()["id"]
        a,b,r=(str(uuid4()) for _ in range(3))
        def cmd(rev,op,**payload):
            out=c.post(f"/api/v1/projects/{pid}/commands",json={"command_id":str(uuid4()),"expected_revision":rev,"op":op,**payload})
            assert out.status_code==200,out.text
        cmd(0,"add_person",id=a,person={"given_names":"A"},position={"id":a,"x":1,"y":2})
        cmd(1,"add_person",id=b,person={"given_names":"B"})
        cmd(2,"add_relationship",id=r,relationship={"from_id":a,"to_id":b,"kind":"parent"})
        cmd(3,"delete_person",id=a)
        cmd(4,"undo")
        graph=c.get(f"/api/v1/projects/{pid}/graph").json()
        assert len(graph["people"])==2 and len(graph["relationships"])==1 and graph["can_redo"]
        cmd(5,"undo")
        cmd(6,"undo")
    with connect(tmp_path) as c:
        url=f"/api/v1/projects/{pid}"
        def cmd(rev,op,**payload):
            out=c.post(url+"/commands",json={"command_id":str(uuid4()),"expected_revision":rev,"op":op,**payload})
            assert out.status_code==200,out.text
        g=c.get(url+"/graph").json()
        assert len(g["people"])==1 and g["revision"]==7
        cmd(7,"redo")
        cmd(8,"redo")
        assert len(c.get(url+"/graph").json()["relationships"])==1
        cmd(9,"update_person",id=b,person={"given_names":"Changed"})
        assert not c.get(url+"/graph").json()["can_redo"]
        cmd(10,"undo")
        assert next(p for p in c.get(url+"/graph").json()["people"] if p["id"]==b)["given_names"]=="B"

def test_v1_migration_creates_backup(tmp_path):
    with connect(tmp_path) as c:
        pid=c.post("/api/v1/projects",json={"name":"Old"}).json()["id"]
    db=sqlite3.connect(tmp_path/pid/"archive.sqlite")
    try:
        db.execute("DROP TABLE saved_views")
        db.execute("DROP TABLE custom_links")
        db.execute("DROP TABLE extension_types")
        db.execute("DROP TABLE history")
        db.execute("DROP TABLE records")
        db.execute("DROP TABLE assets")
        db.execute("DROP TABLE layouts")
        db.execute("PRAGMA user_version=1")
        db.commit()
    finally:
        db.close()
    with connect(tmp_path) as c:
        result=c.get(f"/api/v1/projects/{pid}/graph")
        assert result.status_code==200,result.text
        assert not result.json()["can_undo"]
        assert len(c.get(f"/api/v1/projects/{pid}/backups").json())==1
    db=sqlite3.connect(tmp_path/pid/"archive.sqlite")
    try:
        assert db.execute("PRAGMA user_version").fetchone()[0]==8
    finally:
        db.close()

def test_v7_migration_changes_only_version_marker(tmp_path):
    with connect(tmp_path) as c:
        pid=c.post("/api/v1/projects",json={"name":"Synthetic"}).json()["id"]
        person_id=str(uuid4())
        assert c.post(f"/api/v1/projects/{pid}/commands",json={"command_id":str(uuid4()),"expected_revision":0,"op":"add_person","id":person_id,"person":{"given_names":"Synthetic"}}).status_code==200
    path=tmp_path/pid/"archive.sqlite"
    db=sqlite3.connect(path)
    try:
        before_schema=db.execute("SELECT type,name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name").fetchall()
        before_people=db.execute("SELECT id,data,deleted FROM people ORDER BY id").fetchall()
        db.execute("PRAGMA user_version=7")
        db.commit()
    finally:
        db.close()
    with connect(tmp_path) as c:
        graph=c.get(f"/api/v1/projects/{pid}/graph")
        assert graph.status_code==200,graph.text
    db=sqlite3.connect(path)
    try:
        assert db.execute("PRAGMA user_version").fetchone()[0]==8
        assert db.execute("SELECT type,name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name").fetchall()==before_schema
        assert db.execute("SELECT id,data,deleted FROM people ORDER BY id").fetchall()==before_people
    finally:
        db.close()
