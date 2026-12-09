from uuid import UUID,uuid4
from pydantic import TypeAdapter,ValidationError
import pytest
from familytree.domain import Command,RecordInput
from familytree.storage import Archives
from familytree.portable import write_archive,import_archive

def test_place_geo_roundtrip(tmp_path):
    store=Archives(tmp_path/"data");pid=UUID(store.create("Geo")["id"]);rid=uuid4()
    geo={"latitude":50.1,"longitude":30.2,"source":"Synthetic"}
    def run(rev,op,**kw):
        return store.apply(pid,TypeAdapter(Command).validate_python(dict(op=op,command_id=uuid4(),expected_revision=rev,**kw)))
    run(0,"add_record",id=rid,record={"kind":"place","title":"Fictional place","geo":geo})
    before=store.graph(pid)["records"][0]
    path=tmp_path/"archive.zip";write_archive(store,pid,path)
    new=import_archive(store,path)
    assert store.graph(UUID(new["id"]))["records"][0]["geo"]==before["geo"]
    run(1,"undo");assert not store.graph(pid)["records"]
    run(2,"redo");assert store.graph(pid)["records"][0]["geo"]==before["geo"]
    for rec in ({"kind":"story","title":"Wrong","geo":geo},{"kind":"place","title":"Wrong","geo":{**geo,"latitude":91}}):
        with pytest.raises(ValidationError):RecordInput.model_validate(rec)
