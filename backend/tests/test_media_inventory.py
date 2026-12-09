from uuid import uuid4,UUID
from pathlib import Path
from pydantic import TypeAdapter
import pytest
from familytree.domain import Command
from familytree.storage import Archives,StoreError
from familytree.media import stage_asset
from familytree.media_inventory import audit,clean_offline

def test_inventory_protects_deleted_and_undo_and_requires_offline(tmp_path):
    store=Archives(tmp_path/"projects");pid=UUID(store.create("Media")["id"])
    used=stage_asset(store,pid,b"%PDF-1.4\nused")["hash"]
    orphan=stage_asset(store,pid,b"%PDF-1.4\norphan")["hash"]
    rid=uuid4()
    def command(op,**kw):
        return store.apply(pid,TypeAdapter(Command).validate_python({"op":op,"command_id":uuid4(),"expected_revision":store.graph(pid)["revision"],**kw}))
    command("add_record",id=rid,record={"kind":"document","title":"Doc","asset_hash":used})
    command("delete_record",id=rid)
    report=audit(store,pid)
    assert report["deleted_only"]["count"]==1 and report["candidates"]["count"]==1
    with pytest.raises(StoreError):clean_offline(store,pid,report["plan"])
    with pytest.raises(StoreError):clean_offline(store,pid,"wrong",all_processes_stopped=True)
    result=clean_offline(store,pid,report["plan"],all_processes_stopped=True)
    assert result["removed"]==1 and result["backup"]
    with store.connection(pid) as db:
        assert {r[0] for r in db.execute("SELECT hash FROM assets")}=={used}
    command("undo")
    assert store.graph(pid)["records"][0]["asset_hash"]==used
    command("undo")
    assert audit(store,pid)["history_only"]["count"]==1
    command("redo")
    assert store.graph(pid)["records"][0]["asset_hash"]==used
