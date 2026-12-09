import pytest
from pydantic import ValidationError
from familytree.domain import DateValue

def test_numeric_partial_dates_and_legacy_testimony():
    year=DateValue(precision="year",start="1970-01-01",end="1970-12-31")
    assert year.original_text==""
    approx=DateValue(precision="about",original_text="Бабушка говорила, что около 1970 года",start="1970-01-01",end="1970-12-31")
    assert approx.precision=="about"
    assert DateValue(precision="about",original_text="Около 753 года от основания Рима").start is None
    with pytest.raises(ValidationError):DateValue(precision="year")
    with pytest.raises(ValidationError):DateValue(precision="exact",start="1970-02-31")
    with pytest.raises(ValidationError):DateValue(precision="unknown",start="1970-01-01")

def test_partial_dates_api_portable_and_gedcom(tmp_path):
    from fastapi.testclient import TestClient
    from familytree.api import create_app
    from uuid import uuid4
    with TestClient(create_app(tmp_path),base_url="http://localhost") as c:
        c.headers["x-familytree-session"]=c.get("/api/v1/session").json()["token"]
        pid=c.post("/api/v1/projects",json={"name":"Dates"}).json()["id"]
        url=f"/api/v1/projects/{pid}"
        birth={"precision":"year","original_text":"","start":"1970-01-01","end":"1970-12-31"}
        death={"precision":"about","original_text":"Family testimony","start":"2020-01-01","end":"2020-12-31"}
        def cmd(revision,op,**kwargs):
            res=c.post(url+"/commands",json={"command_id":str(uuid4()),"expected_revision":revision,"op":op,**kwargs})
            assert res.status_code==200,res.text
        id=str(uuid4())
        cmd(0,"add_person",id=id,person={"given_names":"Synthetic","birth":birth,"death":death})
        month={"precision":"month","original_text":"","start":"2000-02-01","end":"2000-02-29"}
        cmd(1,"add_record",id=str(uuid4()),record={"title":"Event","kind":"event","date":month,"people":[id]})
        original=c.get(url+"/graph").json()
        assert original["people"][0]["birth"]==birth
        assert original["people"][0]["death"]==death
        assert original["records"][0]["date"]==month
        portable=c.get(url+"/portable")
        assert portable.status_code==200,portable.text
        imported=c.post("/api/v1/portable/import",content=portable.content)
        assert imported.status_code==201,imported.text
        copy=c.get("/api/v1/projects/"+imported.json()["id"]+"/graph").json()
        assert copy["people"][0]["birth"]==birth
        assert copy["people"][0]["death"]==death
        assert copy["records"][0]["date"]==month
        ged=c.get(url+"/gedcom").content
        assert b"2 DATE 1970" in ged and b"2 DATE ABT 2020" in ged
        assert b"2 DATE 1 JAN 1970" not in ged
        preview=c.post("/api/v1/gedcom/preview",content=ged)
        assert preview.status_code==200,preview.text
        new=c.post("/api/v1/gedcom/import",params={"name":"Reimport","sha256":preview.json()["sha256"]},content=ged)
        assert new.status_code==201,new.text
        restored=c.get("/api/v1/projects/"+new.json()["project"]["id"]+"/graph").json()["people"][0]
        assert restored["birth"]["precision"]=="year" and restored["birth"]["start"]==birth["start"] and restored["birth"]["end"]==birth["end"]
        assert restored["death"]["precision"]=="about" and restored["death"]["start"]==death["start"] and restored["death"]["end"]==death["end"]

def test_gedcom_export_preserves_legacy_interval_and_end_only_boundary():
    from familytree.gedcom import export_date
    assert export_date({"precision":"year","start":"1970-01-01","end":"1972-12-31","original_text":"Archive"})==("BET 1 JAN 1970 AND 31 DEC 1972","Archive")
    assert export_date({"precision":"month","start":"1970-02-01","end":"1970-04-30","original_text":""})==("BET 1 FEB 1970 AND 30 APR 1970","")
    assert export_date({"precision":"before","start":None,"end":"1970-06-15","original_text":"Archive"})==("BEF 15 JUN 1970","Archive")
