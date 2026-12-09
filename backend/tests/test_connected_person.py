from uuid import UUID,uuid4
import pytest
from pydantic import TypeAdapter
from familytree.domain import Command
from familytree.storage import Archives,StoreError

def test_connected_person_is_atomic_and_undoable(tmp_path):
    store=Archives(tmp_path);pid=UUID(store.create("Synthetic")["id"])
    a,b,r=uuid4(),uuid4(),uuid4()
    def run(rev,op,**kw):
        return store.apply(pid,TypeAdapter(Command).validate_python(dict(command_id=uuid4(),expected_revision=rev,op=op,**kw)))
    run(0,"add_person",id=a,person={"given_names":"Parent"})
    with pytest.raises(StoreError):
        run(1,"add_connected_person",id=b,person={},relationship_id=r,relationship={"from_id":uuid4(),"to_id":b,"kind":"parent"})
    assert len(store.graph(pid)["people"])==1 and store.graph(pid)["revision"]==1
    run(1,"add_connected_person",id=b,person={},relationship_id=r,relationship={"from_id":a,"to_id":b,"kind":"parent"},position={"id":b,"x":42,"y":13})
    assert len(store.graph(pid)["relationships"])==1
    run(2,"undo")
    assert len(store.graph(pid)["people"])==1 and not store.graph(pid)["relationships"]
    run(3,"redo")
    assert len(store.graph(pid)["relationships"])==1
