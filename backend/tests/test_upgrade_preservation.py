"""Synthetic v7/v8 release fixtures: preserve bytes, graph, receipts and undo.

No production archives or migrations of user files are used by these tests.
"""
import io
import sqlite3
from contextlib import closing
from uuid import UUID,uuid4
import pytest
from PIL import Image
from fastapi.testclient import TestClient
from familytree.api import create_app
from familytree.storage import Archives
from familytree.transfer import restore_backup

TABLES=("people","positions","relationships","records","assets","layouts","extension_types","custom_links","saved_views","history","commands")

def rows(path):
    with closing(sqlite3.connect(path)) as db:
        assert db.execute("PRAGMA integrity_check").fetchone()[0]=="ok"
        assert db.execute("PRAGMA foreign_key_check").fetchone() is None
        return {name:db.execute(f"SELECT * FROM {name} ORDER BY rowid").fetchall() for name in TABLES}

@pytest.mark.parametrize("version",[7,8])
def test_rich_archive_upgrade_and_restore(tmp_path,version):
    root=tmp_path/"archives"
    with TestClient(create_app(root),base_url="http://localhost") as c:
        c.headers["x-familytree-session"]=c.get("/api/v1/session").json()["token"]
        pid=c.post("/api/v1/projects",json={"name":"Synthetic archive"}).json()["id"]
        url=f"/api/v1/projects/{pid}"
        a,b,r,g,l=map(str,(uuid4(),uuid4(),uuid4(),uuid4(),uuid4()))
        rev=0
        def cmd(op,**kw):
            nonlocal rev
            out=c.post(url+"/commands",json={"op":op,"command_id":str(uuid4()),"expected_revision":rev,**kw})
            assert out.status_code==200,out.text
            rev=out.json()["revision"]
        cmd("add_person",id=a,person={"given_names":"Синтетический","birth":{"precision":"year","original_text":"1970"}},position={"id":a,"x":12,"y":34})
        cmd("add_person",id=b,person={"given_names":"Example"})
        cmd("add_relationship",id=str(uuid4()),relationship={"from_id":a,"to_id":b,"kind":"parent"})
        image=io.BytesIO()
        Image.new("RGB",(20,30),"red").save(image,"PNG")
        raw=image.getvalue()
        asset=c.post(url+"/assets",content=raw).json()
        cmd("add_record",id=r,record={"kind":"photo","title":"Synthetic photo","people":[a,b],"asset_hash":asset["hash"],"original_name":"test.png"})
        cmd("add_view",id=g,view={"kind":"group","name":"Family","members":["p:"+a,"r:"+r]})
        cmd("add_layout",id=l,layout={"name":"Saved layout","positions":[{"id":a,"x":12,"y":34}]})
        cmd("delete_record",id=r)
        cmd("undo")
        graph=c.get(url+"/graph").json()
        assert graph["can_redo"]
    store=Archives(root)
    path=store.path(UUID(pid))
    # Model the v7 schema before optional appearance metadata was introduced.
    # It has the same tables; genuine old person payloads need not have color.
    if version==7:
        with closing(sqlite3.connect(path)) as db:
            db.execute("UPDATE people SET data=json_remove(data,'$.avatar_color')")
            db.execute("PRAGMA user_version=7")
            db.commit()
    expected=rows(path)
    with TestClient(create_app(root),base_url="http://localhost") as c:
        c.headers["x-familytree-session"]=c.get("/api/v1/session").json()["token"]
        assert c.get(url+"/graph").json()==graph
        assert c.get(url+f"/records/{r}/file").content==raw
        assert rows(path)==expected
        automatic=list((root/".backups"/pid).glob("*.sqlite"))
        assert len(automatic)==(1 if version==7 else 0)
        if automatic:
            with closing(sqlite3.connect(automatic[0])) as db:
                assert db.execute("PRAGMA user_version").fetchone()[0]==7
            assert rows(automatic[0])==expected
        backup=c.post(url+"/backup").json()["filename"]
        copy=c.post(url+"/restore",json={"filename":backup,"name":"Restored"}).json()["id"]
        assert copy!=pid
        assert rows(store.path(UUID(copy)))==expected
        new=f"/api/v1/projects/{copy}"
        assert c.get(new+f"/records/{r}/file").content==raw
        for offset,op,count in [(0,"redo",0),(1,"undo",1)]:
            result=c.post(new+"/commands",json={"op":op,"expected_revision":rev+offset,"command_id":str(uuid4())})
            assert result.status_code==200,result.text
            assert len(c.get(new+"/graph").json()["records"])==count
        assert c.get(url+"/graph").json()==graph
        assert rows(path)==expected

def test_failed_migration_keeps_original_version_and_backup(tmp_path,monkeypatch):
    import familytree.storage as storage
    store=Archives(tmp_path)
    pid=UUID(store.create("Synthetic")["id"])
    with closing(sqlite3.connect(store.path(pid))) as db:
        db.execute("PRAGMA user_version=7")
        db.commit()
    expected=rows(store.path(pid))
    def interrupted(db):
        db.execute("UPDATE project SET name='Must roll back'")
        db.execute("PRAGMA user_version=8")
        raise RuntimeError("Synthetic interrupted migration")
    monkeypatch.setattr(storage,"migrate_v7",interrupted)
    with pytest.raises(RuntimeError,match="interrupted migration"):
        store.graph(pid)
    with closing(sqlite3.connect(store.path(pid))) as db:
        assert db.execute("PRAGMA user_version").fetchone()[0]==7
        assert db.execute("SELECT name FROM project").fetchone()[0]=="Synthetic"
    assert rows(store.path(pid))==expected
    backups=list((tmp_path/".backups"/str(pid)).glob("*.sqlite"))
    assert len(backups)==1 and rows(backups[0])==expected
