from fastapi.testclient import TestClient
from familytree.api import create_app

FIXTURE = """0 HEAD
1 GEDC
2 VERS 7.0
1 SOUR Synthetic
0 @I1@ INDI
1 NAME Anna /Example/
1 BIRT
2 DATE 2 JAN 1890
1 FAMS @F1@
0 @I2@ INDI
1 NAME Child /Example/
1 FAMC @F1@
2 PEDI ADOPTED
0 @F1@ FAM
1 HUSB @I1@
1 CHIL @I2@
0 TRLR
""".encode()

def test_gedcom_roundtrip(tmp_path):
    c=TestClient(create_app(tmp_path),base_url="http://localhost")
    c.headers["x-familytree-session"]=c.get("/api/v1/session").json()["token"]
    preview=c.post("/api/v1/gedcom/preview",content=FIXTURE)
    assert preview.status_code==200,preview.text
    report=preview.json()
    assert report["people"]==2 and report["relationships"]==1
    assert c.post("/api/v1/gedcom/import",params={"name":"X","sha256":"0"*64},content=FIXTURE).status_code==409
    result=c.post("/api/v1/gedcom/import",params={"name":"Example","sha256":report["sha256"]},content=FIXTURE)
    assert result.status_code==201,result.text
    pid=result.json()["project"]["id"]
    url=f"/api/v1/projects/{pid}"
    g=c.get(url+"/graph").json()
    assert g["people"][0]["birth"]["start"]=="1890-01-02"
    assert g["relationships"][0]["subtype"]=="adoptive"
    assert c.get(url+"/gedcom/source").content==FIXTURE
    exported=c.get(url+"/gedcom").content
    assert b"2 PEDI ADOPTED" in exported
    assert b"Anna" not in c.get(url+"/gedcom",params={"hide_names":True}).content
    assert c.post("/api/v1/gedcom/preview",content=exported).json()["people"]==2
    copy=c.post("/api/v1/portable/import",content=c.get(url+"/portable").content)
    assert copy.status_code==201,copy.text
    assert c.get(f"/api/v1/projects/{copy.json()['id']}/gedcom/source").content==FIXTURE
    assert c.post("/api/v1/gedcom/preview",content=b"invalid").status_code==422
