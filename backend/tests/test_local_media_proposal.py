from datetime import date
import hashlib,io
from uuid import UUID,uuid4
from PIL import Image
import pytest
from familytree.storage import Archives,StoreError
from familytree.research_inbox import Inbox,Proposal,Decision

def test_media_waits_for_human_and_approval_keeps_original(tmp_path):
    store=Archives(tmp_path);pid=UUID(store.create("Synthetic")["id"]);inbox=Inbox(store,pid)
    buf=io.BytesIO();Image.new("RGB",(16,16),"white").save(buf,"PNG");raw=buf.getvalue()
    digest=hashlib.sha256(raw).hexdigest()
    p=Proposal(id=uuid4(),entity_id=uuid4(),author="test",rationale="Synthetic",
        evidence=[{"repository":"Local","locator":"test.png","accessed":date.today(),"level":"original","observation":"Synthetic","sha256":digest}],
        draft={"op":"add_local_media","record":{"kind":"photo","title":"Synthetic","asset_hash":digest,"original_name":"test.png"}})
    with pytest.raises(StoreError):inbox.submit(p)
    result=inbox.submit(p,media=raw)
    assert result["status"]=="pending"
    assert inbox.media_preview(p.id).startswith(b"\xff\xd8")
    assert store.graph(pid)["records"]==[]
    with store.connection(pid) as db:assert db.execute("SELECT count(*) FROM assets").fetchone()[0]==0
    inbox.decide(p.id,Decision(action="approve",expected_revision=0))
    g=store.graph(pid)
    assert g["records"][0]["asset_hash"]==digest and g["revision"]==1
    assert digest in g["records"][0]["description"]
    with pytest.raises(StoreError):inbox.media_preview(p.id)
    with store.connection(pid) as db:assert db.execute("SELECT content FROM assets").fetchone()[0]==raw
