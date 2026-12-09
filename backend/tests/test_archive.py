from uuid import uuid4
import sqlite3
import pytest
from fastapi.testclient import TestClient
from familytree.api import create_app

def uid():
    return str(uuid4())

def connect(path):
    client = TestClient(create_app(path), base_url="http://localhost")
    client.headers["x-familytree-session"] = client.get("/api/v1/session").json()["token"]
    return client

def project(client):
    result = client.post("/api/v1/projects", json={"name": "Тест"})
    assert result.status_code == 201, result.text
    return result.json()["id"]

def command(client, pid, rev, op, **payload):
    return client.post(f"/api/v1/projects/{pid}/commands", json={
        "command_id": uid(), "expected_revision": rev, "op": op, **payload
    })

def add(client, pid, rev, name="Анна"):
    person_id = uid()
    result = command(client, pid, rev, "add_person", id=person_id, person={"given_names": name})
    assert result.status_code == 200, result.text
    return person_id

def graph(client, pid):
    return client.get(f"/api/v1/projects/{pid}/graph").json()

def test_restart_and_project_isolation(tmp_path):
    with connect(tmp_path) as c:
        p, other = project(c), project(c)
        a = add(c, p, 0)
        b = add(c, p, 1, "Иван")
        assert command(c, p, 2, "add_relationship", id=uid(), relationship={"from_id": a, "to_id": b, "kind": "parent"}).status_code == 200
        assert command(c, p, 3, "move_people", positions=[{"id": a, "x": 42, "y": -15}]).status_code == 200
        assert graph(c, other)["people"] == []
    with connect(tmp_path) as c:
        g = graph(c, p)
        assert g["revision"] == 4
        assert len(g["people"]) == 2 and len(g["relationships"]) == 1
        assert g["people"][0]["position"] == {"x": 42, "y": -15}

def test_cycle_and_atomic_batch(tmp_path):
    with connect(tmp_path) as c:
        p = project(c)
        a, b = add(c,p,0), add(c,p,1)
        assert command(c,p,2,"add_relationship",id=uid(),relationship={"from_id":a,"to_id":b,"kind":"parent"}).status_code == 200
        r = command(c,p,3,"add_relationship",id=uid(),relationship={"from_id":b,"to_id":a,"kind":"parent"})
        assert r.status_code == 422 and r.json()["code"] == "ancestry_cycle"
        r = command(c,p,3,"move_people",positions=[{"id":a,"x":10,"y":11},{"id":uid(),"x":1,"y":2}])
        assert r.status_code == 404
        g = graph(c,p)
        assert g["revision"] == 3 and g["people"][0]["position"] == {"x":0,"y":0}

def test_retry_and_revision_conflict(tmp_path):
    with connect(tmp_path) as c:
        p = project(c)
        url = f"/api/v1/projects/{p}/commands"
        body = {"command_id":uid(),"expected_revision":0,"op":"add_person","id":uid(),"person":{}}
        assert c.post(url,json=body).json()["revision"] == 1
        assert c.post(url,json=body).json()["revision"] == 1
        assert c.post(url,json={**body,"id":uid()}).status_code == 409
        assert command(c,p,0,"add_person",id=uid(),person={}).status_code == 409
        assert len(graph(c,p)["people"]) == 1

def test_delete_restore_and_partner_duplicate(tmp_path):
    with connect(tmp_path) as c:
        p = project(c)
        a,b = add(c,p,0),add(c,p,1)
        assert command(c,p,2,"add_relationship",id=uid(),relationship={"from_id":a,"to_id":b,"kind":"partner"}).status_code == 200
        assert command(c,p,3,"add_relationship",id=uid(),relationship={"from_id":b,"to_id":a,"kind":"partner"}).status_code == 409
        assert command(c,p,3,"delete_person",id=a).status_code == 200
        g = graph(c,p)
        assert len(g["people"]) == 1 and not g["relationships"] and g["deleted_people"][0]["id"] == a
        assert command(c,p,4,"restore_person",id=a).status_code == 200
        assert len(graph(c,p)["relationships"]) == 1

def test_backup_and_guard(tmp_path):
    with connect(tmp_path) as c:
        p = project(c)
        add(c,p,0)
        r = c.post(f"/api/v1/projects/{p}/backup")
        assert r.status_code == 200
        backup = tmp_path / ".backups" / p / r.json()["filename"]
        db = sqlite3.connect(backup)
        try:
            assert db.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
            assert db.execute("SELECT count(*) FROM people").fetchone()[0] == 1
        finally:
            db.close()
        assert c.post("/api/v1/projects",json={"name":"X"},headers={"origin":"https://untrusted.example"}).status_code == 403
        assert c.post("/api/v1/projects",json={"name":"X"},headers={"x-familytree-session":"wrong"}).status_code == 403
        assert c.get("/api/v1/session",headers={"host":"untrusted.example"}).status_code == 403

def test_dates_and_fields(tmp_path):
    with connect(tmp_path) as c:
        p = project(c)
        a = uid()
        person = {"given_names":"Леся","birth":{"precision":"year","original_text":"около 1890"},"fields":[{"label":"История","value":"Семейный рассказ"}]}
        assert command(c,p,0,"add_person",id=a,person=person).status_code == 200
        assert graph(c,p)["people"][0]["birth"]["original_text"] == "около 1890"
        assert command(c,p,1,"update_person",id=a,person={"birth":{"precision":"exact","start":"2020-02-31"}}).status_code == 422
        assert graph(c,p)["revision"] == 1

@pytest.mark.parametrize("precision,start,end,expected", [
    ("exact","1890-03-12",None,"12 MAR 1890"),
    ("year","1890-03-12",None,"1890"),
    ("month","1890-03-12",None,"MAR 1890"),
    ("about","1890-03-12",None,"ABT 12 MAR 1890"),
    ("before","1890-03-12",None,"BEF 12 MAR 1890"),
    ("after","1890-03-12",None,"AFT 12 MAR 1890"),
    ("range","1890-03-12","1891-12-31","BET 12 MAR 1890 AND 31 DEC 1891"),
    ("unknown",None,None,""),
])
def test_calendar_dates_without_source_wording(tmp_path,precision,start,end,expected):
    from familytree.gedcom import export_date

    supplied={"precision":precision,"original_text":"","start":start,"end":end}
    with connect(tmp_path) as c:
        p=project(c)
        person={"given_names":"Синтетическая запись","birth":supplied,"death":supplied}
        assert command(c,p,0,"add_person",id=uid(),person=person).status_code==200
        persisted=graph(c,p)["people"][0]
        assert persisted["birth"]==persisted["death"]==supplied
        assert export_date(persisted["birth"])==(expected,"")
