from uuid import UUID,uuid4
import pytest
from pydantic import TypeAdapter
from familytree.domain import Command
from familytree.storage import Archives,StoreError
from familytree.portable import write_archive,import_archive

def test_saved_views_history_and_validation(tmp_path):
    store=Archives(tmp_path);pid=UUID(store.create("Synthetic")["id"])
    p,v=uuid4(),uuid4()
    def run(rev,op,**kw):
        return store.apply(pid,TypeAdapter(Command).validate_python(dict(op=op,command_id=uuid4(),expected_revision=rev,**kw)))
    run(0,"add_person",id=p,person={"given_names":"Synthetic"})
    lens={"kind":"lens","name":"Family","center":"p:"+str(p),"depth":2,"lens":{"year":1970}}
    with pytest.raises(StoreError):
        run(1,"add_view",id=v,view={**lens,"center":"p:"+str(uuid4())})
    run(1,"add_view",id=v,view=lens)
    saved=store.graph(pid)["saved_views"]
    assert saved[0]["lens"]["year"]==1970
    run(2,"undo")
    assert store.graph(pid)["saved_views"]==[]
    run(3,"redo")
    assert store.graph(pid)["saved_views"]==saved
    run(4,"delete_person",id=p)
    assert store.graph(pid)["saved_views"]==saved
    run(5,"delete_view",id=v)
    assert store.graph(pid)["saved_views"]==[]
    run(6,"undo")
    assert store.graph(pid)["saved_views"]==saved


def test_group_does_not_delete_members(tmp_path):
    store=Archives(tmp_path);pid=UUID(store.create("Group")["id"]);p,g=uuid4(),uuid4()
    def run(rev,op,**kw):
        return store.apply(pid,TypeAdapter(Command).validate_python(dict(op=op,command_id=uuid4(),expected_revision=rev,**kw)))
    run(0,"add_person",id=p,person={"given_names":"Example"})
    run(1,"add_view",id=g,view={"kind":"group","name":"Group","members":["p:"+str(p)]})
    assert store.graph(pid)["saved_views"][0]["members"]==["p:"+str(p)]
    run(2,"delete_view",id=g)
    assert len(store.graph(pid)["people"])==1
    run(3,"undo")
    assert len(store.graph(pid)["saved_views"])==1

def test_saved_views_portable_roundtrip(tmp_path):
    store=Archives(tmp_path/"data");pid=UUID(store.create("Portable views")["id"]);p=uuid4()
    def run(rev,op,**kw):
        return store.apply(pid,TypeAdapter(Command).validate_python(dict(op=op,command_id=uuid4(),expected_revision=rev,**kw)))
    run(0,"add_person",id=p,person={"given_names":"Example"})
    for i,view in enumerate([
        {"kind":"lens","name":"Lens","center":"p:"+str(p),"depth":2,"lens":{"year":1970}},
        {"kind":"collection","name":"Photos","category":"photo","before":1980},
        {"kind":"group","name":"Family","members":["p:"+str(p)]}
    ],1):run(i,"add_view",id=uuid4(),view=view)
    path=tmp_path/"views.zip";write_archive(store,pid,path)
    restored=import_archive(store,path)
    assert store.graph(UUID(restored["id"]))["saved_views"]==store.graph(pid)["saved_views"]
