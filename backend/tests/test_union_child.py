from uuid import UUID,uuid4
import pytest
from pydantic import TypeAdapter
from familytree.domain import Command
from familytree.storage import Archives,StoreError

def test_union_child_atomicity_and_history(tmp_path):
    store=Archives(tmp_path);pid=UUID(store.create("Synthetic")["id"])
    a,b,c,union=uuid4(),uuid4(),uuid4(),uuid4()
    def run(rev,op,**kw):
        return store.apply(pid,TypeAdapter(Command).validate_python(dict(command_id=uuid4(),expected_revision=rev,op=op,**kw)))
    for rev,id in enumerate((a,b,c)):
        run(rev,"add_person",id=id,person={})
    run(3,"add_relationship",id=union,relationship={"from_id":a,"to_id":b,"kind":"partner"})
    first={"id":uuid4(),"parent_id":a,"subtype":"biological"}
    with pytest.raises(StoreError):
        run(4,"add_union_child",union_id=union,child_id=c,parents=[first,{"id":uuid4(),"parent_id":uuid4()}])
    assert store.graph(pid)["revision"]==4 and len(store.graph(pid)["relationships"])==1
    run(4,"add_union_child",union_id=union,child_id=c,parents=[first,{"id":uuid4(),"parent_id":b,"subtype":"adoptive"}])
    assert {r["subtype"] for r in store.graph(pid)["relationships"] if r["kind"]=="parent"}=={"biological","adoptive"}
    run(5,"undo")
    assert len(store.graph(pid)["relationships"])==1
    run(6,"redo")
    assert len(store.graph(pid)["relationships"])==3
