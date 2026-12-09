import io
from uuid import UUID,uuid4
from PIL import Image
import pytest
from pydantic import TypeAdapter
from familytree.domain import Command
from familytree.storage import Archives,StoreError
from familytree.media import stage_asset

def test_unknown_photo_person_is_not_inferred_and_is_atomic(tmp_path):
    store=Archives(tmp_path);pid=UUID(store.create("Synthetic")["id"])
    image=Image.new("RGB",(20,20),"white");buf=io.BytesIO();image.save(buf,"PNG")
    asset=stage_asset(store,pid,buf.getvalue())
    record,person,face=uuid4(),uuid4(),uuid4()
    def run(rev,op,**kw):
        return store.apply(pid,TypeAdapter(Command).validate_python(dict(op=op,command_id=uuid4(),expected_revision=rev,**kw)))
    run(0,"add_record",id=record,record={"kind":"photo","title":"Synthetic","asset_hash":asset["hash"]})
    run(1,"add_person_from_record",id=person,person={"display_label":"Unknown guest"},record_id=record,
        face={"id":face,"person_id":person,"x":.1,"y":.1,"width":.3,"height":.3})
    g=store.graph(pid)
    assert g["people"][0]["given_names"]=="" and g["people"][0]["life_status"]=="unknown"
    assert g["people"][0]["display_label"]=="Unknown guest" and not g["relationships"]
    assert g["records"][0]["faces"][0]["person_id"]==str(person)
    run(2,"undo")
    assert not store.graph(pid)["people"] and not store.graph(pid)["records"][0]["faces"]
    run(3,"redo")
    assert store.graph(pid)["records"][0]["faces"][0]["id"]==str(face)
