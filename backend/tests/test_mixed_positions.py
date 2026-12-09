from uuid import UUID,uuid4
import pytest
from pydantic import TypeAdapter
from familytree.domain import Command
from familytree.storage import Archives,StoreError

def test_mixed_graph_atomic_position_and_record_drop(tmp_path):
    store=Archives(tmp_path);pid=UUID(store.create("Synthetic")["id"])
    a,r,b=uuid4(),uuid4(),uuid4()
    def run(rev,op,**kw):
        return store.apply(pid,TypeAdapter(Command).validate_python(dict(command_id=uuid4(),expected_revision=rev,op=op,**kw)))
    run(0,"add_person",id=a,person={})
    run(1,"add_record",id=r,record={"kind":"event","title":"Event","position":{"x":10,"y":20},"people":[a]})
    with pytest.raises(StoreError):
        run(2,"move_graph",people=[{"id":a,"x":200,"y":200}],records=[{"id":uuid4(),"x":5,"y":5}])
    assert store.graph(pid)["people"][0]["position"]=={"x":0,"y":0}
    run(2,"move_graph",people=[{"id":a,"x":200,"y":200}],records=[{"id":r,"x":30,"y":40}])
    assert store.graph(pid)["records"][0]["position"]=={"x":30,"y":40}
    run(3,"undo")
    assert store.graph(pid)["records"][0]["position"]=={"x":10,"y":20}
    run(4,"add_person_from_record",id=b,person={},record_id=r)
    assert str(b) in store.graph(pid)["records"][0]["people"]
    run(5,"undo")
    assert str(b) not in store.graph(pid)["records"][0]["people"]
