from uuid import UUID
from PIL import Image
from familytree.storage import Archives
from familytree.indexer import IndexQueue

def test_resume_and_duplicate(tmp_path):
    folder=tmp_path/"photos"
    folder.mkdir()
    Image.new("RGB",(8,8),"blue").save(folder/"a.png")
    (folder/"b.png").write_bytes((folder/"a.png").read_bytes())
    (folder/"bad.jpg").write_bytes(b"not an image")
    store=Archives(tmp_path/"projects")
    pid=UUID(store.create("Synthetic")["id"])
    queue=IndexQueue(store)
    job=queue.create(pid,folder)
    jid=UUID(job["id"])
    assert job["total"]==3
    assert queue.run(jid,max_items=1)["done"]==1
    queue=IndexQueue(Archives(tmp_path/"projects"))
    result=queue.run(jid)
    assert result["done"]==1 and result["duplicates"]==1 and result["errors"]==1
    assert len(store.graph(pid)["records"])==1
    assert queue.run(jid)==result
    assert (folder/"a.png").read_bytes()==(folder/"b.png").read_bytes()
