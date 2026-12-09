import gzip
import json
import sqlite3
from uuid import UUID,uuid4
import pytest
from fastapi.testclient import TestClient
from familytree.api import create_app

def client(path):
    c=TestClient(create_app(path),base_url="http://localhost")
    c.headers["x-familytree-session"]=c.get("/api/v1/session").json()["token"]
    return c

def test_import_preview_confirm_and_preserve(tmp_path):
    a,b,photo=map(str,(uuid4(),uuid4(),uuid4()))
    raw=gzip.compress(json.dumps({"metadata":{"name":"Семья"},"nodes":[
        {"id":a,"type":"person","fields":[{"key":"Имя","value":"Анна"},{"key":"Дата рождения","value":"1890"}],"position":{"x":5,"y":10}},
        {"id":b,"type":"person"},{"id":photo,"type":"photo","fields":[{"key":"Файл","value":"example.jpg"}]}
    ],"edges":[{"id":str(uuid4()),"source_id":a,"target_id":b,"type":"parent-child"},
               {"id":str(uuid4()),"source_id":b,"target_id":a,"type":"parent-child"}]},ensure_ascii=False).encode())
    with client(tmp_path) as c:
        preview=c.post("/api/v1/import/preview",content=raw)
        assert preview.status_code==200,preview.text
        report=preview.json()
        assert report["people"]==2 and report["relationships"]==1
        assert report["unmapped_nodes"]==1 and report["unmapped_edges"]==1
        assert c.get("/api/v1/projects").json()["projects"]==[]
        assert c.post("/api/v1/import/confirm",params={"sha256":"0"*64},content=raw).status_code==409
        result=c.post("/api/v1/import/confirm",params={"sha256":report["sha256"]},content=raw)
        assert result.status_code==200,result.text
        p=result.json()["project"]["id"]
        graph=c.get(f"/api/v1/projects/{p}/graph").json()
        assert graph["people"][0]["id"]==a
        assert graph["people"][0]["birth"]["precision"]=="year"
        assert graph["people"][0]["position"]=={"x":5,"y":10}
        assert c.get(f"/api/v1/projects/{p}/legacy-source").content==raw
        assert c.post("/api/v1/import/preview",content=b"not-json").status_code==422

def test_restore_is_new_archive(tmp_path):
    with client(tmp_path) as c:
        p=c.post("/api/v1/projects",json={"name":"Исходник"}).json()["id"]
        def add(rev):
            return c.post(f"/api/v1/projects/{p}/commands",json={"command_id":str(uuid4()),"expected_revision":rev,"op":"add_person","id":str(uuid4()),"person":{"given_names":"Тест"}})
        assert add(0).status_code==200
        backup=c.post(f"/api/v1/projects/{p}/backup").json()["filename"]
        assert add(1).status_code==200
        assert c.get(f"/api/v1/projects/{p}/backups").json()[0]["filename"]==backup
        assert c.post(f"/api/v1/projects/{p}/restore",json={"filename":"../archive.sqlite","name":"X"}).status_code==422
        result=c.post(f"/api/v1/projects/{p}/restore",json={"filename":backup,"name":"Копия"})
        assert result.status_code==200,result.text
        copy=result.json()["id"]
        assert copy!=p
        assert len(c.get(f"/api/v1/projects/{copy}/graph").json()["people"])==1
        assert len(c.get(f"/api/v1/projects/{p}/graph").json()["people"])==2

@pytest.mark.parametrize("backup_version",[7,8])
def test_restore_v7_v8_backup_preserves_color_history_and_source(tmp_path,backup_version):
    with client(tmp_path) as c:
        source=c.post("/api/v1/projects",json={"name":"Synthetic source"}).json()["id"]
        url=f"/api/v1/projects/{source}"
        person_id=str(uuid4())
        first=c.post(url+"/commands",json={"command_id":str(uuid4()),"expected_revision":0,
            "op":"add_person","id":person_id,"person":{"given_names":"Synthetic"}})
        assert first.status_code==200,first.text
        color=c.post(url+"/commands",json={"command_id":str(uuid4()),"expected_revision":1,
            "op":"set_person_avatar_color","id":person_id,"color":"purple"})
        assert color.status_code==200,color.text

        backup=c.post(url+"/backup")
        assert backup.status_code==200,backup.text
        filename=backup.json()["filename"]
        backup_path=tmp_path/".backups"/source/filename
        if backup_version==7:
            db=sqlite3.connect(backup_path)
            try:
                assert db.execute("PRAGMA user_version").fetchone()[0]==8
                db.execute("PRAGMA user_version=7")
                db.commit()
            finally:
                db.close()

        later_id=str(uuid4())
        later=c.post(url+"/commands",json={"command_id":str(uuid4()),"expected_revision":2,
            "op":"add_person","id":later_id,"person":{"given_names":"After backup"}})
        assert later.status_code==200,later.text
        source_before=c.get(url+"/graph").json()
        assert source_before["revision"]==3
        assert len(source_before["people"])==2
        assert next(p for p in source_before["people"] if p["id"]==person_id)["avatar_color"]=="purple"

        restored=c.post(url+"/restore",json={"filename":filename,"name":f"Restored v{backup_version}"})
        assert restored.status_code==200,restored.text
        copy_id=restored.json()["id"]
        assert copy_id!=source
        restored_db=sqlite3.connect(tmp_path/copy_id/"archive.sqlite")
        try:
            assert restored_db.execute("PRAGMA user_version").fetchone()[0]==8
        finally:
            restored_db.close()
        copied_url=f"/api/v1/projects/{copy_id}"
        copied=c.get(copied_url+"/graph").json()
        assert copied["id"]==copy_id and copied["name"]==f"Restored v{backup_version}"
        assert copied["revision"]==2 and copied["can_undo"] is True
        assert len(copied["people"])==1
        assert copied["people"][0]["id"]==person_id
        assert copied["people"][0]["avatar_color"]=="purple"

        undo=c.post(copied_url+"/commands",json={"command_id":str(uuid4()),"expected_revision":2,"op":"undo"})
        assert undo.status_code==200,undo.text
        assert c.get(copied_url+"/graph").json()["people"][0]["avatar_color"] is None
        redo=c.post(copied_url+"/commands",json={"command_id":str(uuid4()),"expected_revision":3,"op":"redo"})
        assert redo.status_code==200,redo.text
        assert c.get(copied_url+"/graph").json()["people"][0]["avatar_color"]=="purple"
        assert c.get(url+"/graph").json()==source_before
