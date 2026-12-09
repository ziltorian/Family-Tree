from pathlib import Path
import hashlib
import pytest
from familytree.local_library import LocalLibrary
from familytree.storage import StoreError

def test_explicit_library_inventory_event_candidates_and_hash(tmp_path):
    data=tmp_path/"data";data.mkdir()
    root=tmp_path/"photos";folder=root/"2002-06-15 Свадьба";folder.mkdir(parents=True)
    photo=folder/"IMG_001.jpg";photo.write_bytes(b"synthetic")
    (folder/"story.txt").write_text("fictional wedding",encoding="utf-8")
    (folder/"secret.exe").write_bytes(b"ignore")
    outside=tmp_path/"outside.txt";outside.write_text("outside")
    try:(folder/"outside-link.txt").symlink_to(outside)
    except OSError:pass
    lib=LocalLibrary(root,data)
    assert lib.scan()["files"]==2
    assert lib.candidates()["items"][0]["date_in_folder_name"]=="2002-06-15"
    id=lib.list("IMG_001")["items"][0]["id"]
    assert lib.inspect(id)["sha256"]==hashlib.sha256(b"synthetic").hexdigest()
    with pytest.raises(StoreError):lib.inspect("../outside.txt")
    text_id=lib.list("story.txt")["items"][0]["id"]
    with pytest.raises(StoreError):lib.inspect(text_id,read_text=True)
    assert LocalLibrary(root,data,True).inspect(text_id,read_text=True)["text"]=="fictional wedding"
    photo.write_bytes(b"changed")
    with pytest.raises(StoreError):lib.inspect(id)
    assert lib.scan()["files"]==2
    assert lib.inspect(id)["size"]==7

def test_reject_archive_root_or_parent(tmp_path):
    root=tmp_path/"archive";root.mkdir()
    for p in (root,tmp_path):
        with pytest.raises(StoreError):LocalLibrary(p,root)


def test_persistent_catalog_diff_across_sessions(tmp_path):
    data=tmp_path/"data";data.mkdir()
    root=tmp_path/"collection";root.mkdir()
    catalog=data/"local-catalog.sqlite"
    (root/"a.txt").write_text("first",encoding="utf8")
    (root/"b.txt").write_text("second",encoding="utf8")
    first=LocalLibrary(root,data,catalog_path=catalog)
    assert first.scan()["changes"]=={"new":2,"changed":0,"missing":0}
    (root/"a.txt").write_text("updated longer",encoding="utf8")
    (root/"b.txt").unlink()
    (root/"c.txt").write_text("new",encoding="utf8")
    second=LocalLibrary(root,data,catalog_path=catalog)
    result=second.scan()
    assert result["changes"]=={"new":1,"changed":1,"missing":1}
    assert second.list_changes("missing")["items"][0]["item"]["relative"]=="b.txt"
    assert second.scan()["changes"]=={"new":0,"changed":0,"missing":0}
    assert (root/"a.txt").read_text(encoding="utf8")=="updated longer"

def test_partial_catalog_never_declares_missing_or_replaces_baseline(tmp_path,monkeypatch):
    import familytree.local_library as module
    data=tmp_path/"data";data.mkdir()
    root=tmp_path/"collection";root.mkdir()
    for n in ("a.txt","b.txt"):(root/n).write_text(n)
    catalog=data/"catalog.sqlite"
    lib=LocalLibrary(root,data,catalog_path=catalog)
    assert lib.scan()["baseline_saved"]
    monkeypatch.setattr(module,"MAX_FILES",1)
    result=lib.scan()
    assert not result["complete"] and not result["baseline_saved"]
    assert result["changes"]["missing"]==0
    monkeypatch.setattr(module,"MAX_FILES",10000)
    (root/"b.txt").unlink()
    assert lib.scan()["changes"]["missing"]==1
