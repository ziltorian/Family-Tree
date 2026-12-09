import io,struct,wave
from uuid import UUID,uuid4
import pytest
from pydantic import TypeAdapter
from familytree.domain import Command
from familytree.media import inspect_file,stage_asset
from familytree.storage import Archives,StoreError
from familytree.portable import write_archive,import_archive

def test_audio_roundtrip_and_wrong_kind(tmp_path):
    out=io.BytesIO()
    with wave.open(out,"wb") as w:
        w.setnchannels(1);w.setsampwidth(2);w.setframerate(8000);w.writeframes(b"\x00\x00"*100)
    raw=out.getvalue()
    assert inspect_file(raw)==("audio/wav",None)
    store=Archives(tmp_path/"data");pid=UUID(store.create("Audio")["id"])
    asset=stage_asset(store,pid,raw)
    def run(kind):
        return store.apply(pid,TypeAdapter(Command).validate_python(dict(op="add_record",command_id=uuid4(),expected_revision=0,id=uuid4(),record={"kind":kind,"title":"Synthetic","asset_hash":asset["hash"]})))
    with pytest.raises(StoreError):run("video")
    run("audio")
    p=tmp_path/"a.zip";write_archive(store,pid,p)
    new=import_archive(store,p)
    assert store.graph(UUID(new["id"]))["records"][0]["kind"]=="audio"

def test_mp4_structural_classification():
    def box(k,b):return struct.pack(">I4s",len(b)+8,k)+b
    head=box(b"ftyp",b"isom"+bytes(4))
    for handler,mime in [(b"soun","audio/mp4"),(b"vide","video/mp4")]:
        sample=head+box(b"moov",box(b"trak",box(b"mdia",box(b"hdlr",bytes(8)+handler))))+box(b"mdat",b"sample")
        assert inspect_file(sample)==(mime,None)
    with pytest.raises(StoreError):inspect_file(head)
