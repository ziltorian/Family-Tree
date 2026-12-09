from uuid import UUID
from familytree.storage import Archives,StoreError,encode
from familytree.snapshots import publish_snapshot,verify_snapshot,restore_snapshot
import pytest
import json
from uuid import uuid4

def source_state(store,project_id):
    with store.connection(project_id) as db:
        project=tuple(db.execute("SELECT id,name,revision FROM project").fetchone())
        people=tuple(tuple(row) for row in db.execute("SELECT id,data FROM people ORDER BY id"))
    return project,people

def test_snapshot_folder_roundtrip(tmp_path):
    store=Archives(tmp_path/"projects")
    folder=tmp_path/"sync"
    folder.mkdir()
    p=UUID(store.create("Synthetic")["id"])
    first=publish_snapshot(store,p,folder)
    second=publish_snapshot(store,p,folder)
    assert first["filename"]!=second["filename"]
    sidecar=folder/first["manifest"]
    assert verify_snapshot(store,sidecar)["sha256"]==first["sha256"]
    restored=restore_snapshot(store,sidecar,"Restored")
    assert restored["id"]!=str(p) and restored["name"]=="Restored"
    person_id=str(uuid4())
    with store.connection(p,write=True) as db:
        db.execute("INSERT INTO people(id,data) VALUES (?,?)",(person_id,encode({"given_names":"Synthetic","avatar_color":None})))
    with store.connection(p,write=True) as db:
        db.execute("UPDATE people SET data=? WHERE id=?",(encode({"given_names":"Synthetic","avatar_color":"orange"}),person_id))
    colored=publish_snapshot(store,p,folder)
    color_restore=restore_snapshot(store,folder/colored["manifest"],"Color copy")
    with store.connection(UUID(color_restore["id"])) as db:
        restored_person=json.loads(db.execute("SELECT data FROM people WHERE id=?",(person_id,)).fetchone()[0])
    assert restored_person["avatar_color"]=="orange"
    path=folder/first["filename"]
    with path.open("ab") as f:
        f.write(b"broken")
    with pytest.raises(StoreError):
        restore_snapshot(store,sidecar)
    assert len(store.list()["projects"])==3

@pytest.mark.parametrize("bad_manifest",[b"{",b"x"*8193])
def test_invalid_snapshot_sidecar_does_not_create_archive(tmp_path,bad_manifest):
    store=Archives(tmp_path/"projects")
    folder=tmp_path/"sync"
    folder.mkdir()
    project_id=UUID(store.create("Synthetic source")["id"])
    published=publish_snapshot(store,project_id,folder)
    sidecar=folder/published["manifest"]
    sidecar.write_bytes(bad_manifest)
    projects_before=store.list()["projects"]
    source_before=source_state(store,project_id)

    with pytest.raises(StoreError) as error:
        restore_snapshot(store,sidecar,"Invalid copy")

    assert error.value.code=="snapshot_invalid"
    assert store.list()["projects"]==projects_before
    assert source_state(store,project_id)==source_before

def test_snapshot_rejects_internal_path_and_symlinks_without_restore(tmp_path):
    store=Archives(tmp_path/"projects")
    folder=tmp_path/"sync"
    folder.mkdir()
    project_id=UUID(store.create("Synthetic source")["id"])
    published=publish_snapshot(store,project_id,folder)
    sidecar=folder/published["manifest"]
    projects_before=store.list()["projects"]
    source_before=source_state(store,project_id)

    with pytest.raises(StoreError) as error:
        restore_snapshot(store,store.path(project_id).parent/sidecar.name,"Internal copy")
    assert error.value.code=="snapshot_path"

    sidecar_link=folder/"linked.manifest.json"
    try:
        sidecar_link.symlink_to(sidecar)
    except (OSError,NotImplementedError) as exc:
        pytest.skip(f"Symlink creation unavailable: {exc}")
    with pytest.raises(StoreError) as error:
        restore_snapshot(store,sidecar_link,"Sidecar symlink copy")
    assert error.value.code=="snapshot_path"

    archive=folder/published["filename"]
    real_archive=folder/"real-snapshot.zip"
    archive.rename(real_archive)
    try:
        archive.symlink_to(real_archive)
    except (OSError,NotImplementedError) as exc:
        pytest.skip(f"Archive symlink creation unavailable: {exc}")
    with pytest.raises(StoreError) as error:
        restore_snapshot(store,sidecar,"Archive symlink copy")
    assert error.value.code=="snapshot_invalid"
    assert store.list()["projects"]==projects_before
    assert source_state(store,project_id)==source_before

def test_snapshot_change_during_restore_is_rejected_without_new_archive(tmp_path,monkeypatch):
    from pathlib import Path

    store=Archives(tmp_path/"projects")
    folder=tmp_path/"sync"
    folder.mkdir()
    project_id=UUID(store.create("Synthetic source")["id"])
    published=publish_snapshot(store,project_id,folder)
    sidecar=folder/published["manifest"]
    archive=folder/published["filename"]
    projects_before=store.list()["projects"]
    source_before=source_state(store,project_id)
    real_open=Path.open
    changed=False

    def change_snapshot_before_read(path,mode="r",*args,**kwargs):
        nonlocal changed
        if path==archive and mode=="rb" and not changed:
            changed=True
            with real_open(path,"ab") as target:
                target.write(b"changed during restore")
        return real_open(path,mode,*args,**kwargs)

    monkeypatch.setattr(Path,"open",change_snapshot_before_read)
    with pytest.raises(StoreError) as error:
        restore_snapshot(store,sidecar,"Changed copy")

    assert changed
    assert error.value.code=="snapshot_checksum"
    assert store.list()["projects"]==projects_before
    assert source_state(store,project_id)==source_before
