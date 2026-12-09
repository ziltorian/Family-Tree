from uuid import uuid4
from fastapi.testclient import TestClient
from familytree.api import create_app

def test_merge_preview_transaction_undo_redo_and_self_link(tmp_path):
    with TestClient(create_app(tmp_path),base_url="http://localhost") as c:
        c.headers["x-familytree-session"]=c.get("/api/v1/session").json()["token"]
        p=c.post("/api/v1/projects",json={"name":"Merge"}).json()["id"]
        url=f"/api/v1/projects/{p}"
        a,b,child,r,rel,duplicate=(str(uuid4()) for _ in range(6))
        def graph():return c.get(url+"/graph").json()
        def cmd(op,**kw):
            res=c.post(url+"/commands",json={"op":op,"command_id":str(uuid4()),"expected_revision":graph()["revision"],**kw})
            assert res.status_code==200,res.text
        for id,name in [(a,"A"),(b,"B"),(child,"Child")]:cmd("add_person",id=id,person={"given_names":name})
        cmd("add_relationship",id=rel,relationship={"from_id":a,"to_id":child,"kind":"parent"})
        cmd("add_relationship",id=duplicate,relationship={"from_id":b,"to_id":child,"kind":"parent"})
        cmd("add_record",id=r,record={"kind":"story","title":"Source","people":[a,b],"description":"[[p:"+b+"|B]]"})
        before=graph()
        body={"op":"merge_person","id":a,"source_id":b,"person":{"given_names":"A","aliases":["B"]},"command_id":str(uuid4()),"expected_revision":before["revision"]}
        preview=c.post(url+"/merge-preview",json=body)
        assert preview.status_code==200,preview.text
        assert preview.json()["folded_edges"]==1
        assert graph()==before
        res=c.post(url+"/commands",json=body)
        assert res.status_code==200,res.text
        merged=graph()
        assert len(merged["people"])==2 and merged["deleted_people"][0]["id"]==b
        assert merged["records"][0]["people"]==[a]
        assert merged["records"][0]["description"]=="[[p:"+a+"|B]]"
        assert len(merged["relationships"])==1
        cmd("undo")
        restored=graph()
        for key in ("people","records","relationships","deleted_people"):assert restored[key]==before[key]
        cmd("redo")
        assert graph()["records"]==merged["records"]
        cmd("undo")
        cmd("add_relationship",id=str(uuid4()),relationship={"from_id":a,"to_id":b,"kind":"partner"})
        before=graph()
        rejected=c.post(url+"/commands",json={**body,"command_id":str(uuid4()),"expected_revision":before["revision"]})
        assert rejected.status_code==409,rejected.text
        assert graph()==before

def test_merge_refuses_new_subtype_conflict_without_mutation(tmp_path):
    with TestClient(create_app(tmp_path),base_url="http://localhost") as c:
        c.headers["x-familytree-session"]=c.get("/api/v1/session").json()["token"]
        p=c.post("/api/v1/projects",json={"name":"Subtype conflict"}).json()["id"]
        url=f"/api/v1/projects/{p}"
        def graph():return c.get(url+"/graph").json()
        def cmd(op,**kw):
            res=c.post(url+"/commands",json={"op":op,"command_id":str(uuid4()),"expected_revision":graph()["revision"],**kw})
            assert res.status_code==200,res.text
        a,b,child=(str(uuid4()) for _ in range(3))
        for id in (a,b,child):cmd("add_person",id=id,person={"given_names":"Synthetic"})
        for id,subtype in ((a,"biological"),(b,"adoptive")):
            cmd("add_relationship",id=str(uuid4()),relationship={"from_id":id,"to_id":child,"kind":"parent","subtype":subtype})
        before=graph()
        body={"op":"merge_person","id":a,"source_id":b,"person":{"given_names":"Synthetic"},"command_id":str(uuid4()),"expected_revision":before["revision"]}
        for path in ("/merge-preview","/commands"):
            res=c.post(url+path,json=body)
            assert res.status_code==409,res.text
            assert res.json()["code"]=="merge_relationship_conflict"
            assert graph()==before
