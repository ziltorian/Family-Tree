import io
from uuid import uuid4
from PIL import Image
from fastapi.testclient import TestClient
from familytree.api import create_app

def test_batch_and_manual_regions(tmp_path):
    c=TestClient(create_app(tmp_path),base_url="http://localhost")
    c.headers["x-familytree-session"]=c.get("/api/v1/session").json()["token"]
    pid=c.post("/api/v1/projects",json={"name":"Synthetic"}).json()["id"]
    url=f"/api/v1/projects/{pid}"
    person,photo,duplicate=[str(uuid4()) for _ in range(3)]
    def cmd(rev,op,**kw):
        return c.post(url+"/commands",json={"command_id":str(uuid4()),"expected_revision":rev,"op":op,**kw})
    assert cmd(0,"add_person",id=person,person={}).status_code==200
    image=io.BytesIO()
    Image.new("RGB",(20,20),"blue").save(image,"PNG")
    asset=c.post(url+"/assets",content=image.getvalue()).json()
    p={"asset_hash":asset["hash"],"original_name":"example.png","title":"Example"}
    assert cmd(1,"import_photos",photos=[{"id":photo,**p},{"id":duplicate,**p}],person_id=person).status_code==200
    graph=c.get(url+"/graph").json()
    assert len(graph["records"])==1
    record=graph["records"][0].copy()
    assert record.pop("id")==photo
    face={"id":str(uuid4()),"person_id":person,"x":0.1,"y":0.2,"width":0.3,"height":0.4}
    record["faces"]=[face]
    assert cmd(2,"update_record",id=photo,record=record).status_code==200
    assert cmd(3,"update_record",id=photo,record={**record,"faces":[{**face,"width":1}]}).status_code==422
    assert cmd(3,"undo").status_code==200
    assert c.get(url+"/graph").json()["records"][0]["faces"]==[]
    assert cmd(4,"redo").status_code==200
    raw=c.get(url+"/portable").content
    result=c.post("/api/v1/portable/import",content=raw)
    assert result.status_code==201,result.text
    copy=result.json()["id"]
    assert c.get(f"/api/v1/projects/{copy}/graph").json()["records"][0]["faces"]==[face]
