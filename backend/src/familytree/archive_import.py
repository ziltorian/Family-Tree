"""Content-dispatched logical import. No filename trust or in-place merge."""
import hashlib
import re
from pathlib import Path
from .storage import Archives,StoreError
from .portable import import_archive
from .transfer import MAX_UPLOAD,preview_legacy,import_legacy
from .gedcom import preview_gedcom,import_gedcom

ZIP_MAGIC=(b"PK\x03\x04",b"PK\x05\x06",b"PK\x07\x08")

def fingerprint(path):
    h=hashlib.sha256()
    with path.open("rb") as source:
        for block in iter(lambda:source.read(1024*1024),b""):
            h.update(block)
    return h.hexdigest()

def classify(path:Path):
    with path.open("rb") as source:
        prefix=source.read(4)
        if prefix in ZIP_MAGIC:
            return "portable",None
        if path.stat().st_size>MAX_UPLOAD:
            raise StoreError("upload_size","Non-ZIP archive exceeds 20 MiB",413)
        source.seek(0)
        raw=source.read(MAX_UPLOAD+1)
    if len(raw)>MAX_UPLOAD:
        raise StoreError("upload_size","Non-ZIP archive exceeds 20 MiB",413)
    if raw.startswith(b"\x1f\x8b"):
        return "legacy",raw
    text=raw.removeprefix(b"\xef\xbb\xbf").lstrip()
    if text.startswith(b"{"):
        return "legacy",raw
    if re.match(rb"0 HEAD(?:[ \t\r\n]|$)",text):
        return "gedcom",raw
    raise StoreError("import_format","Unknown archive format. Select FamilyTree ZIP, legacy JSON/gzip or UTF-8 GEDCOM. SQLite backups use separate recovery.",422)

def preview(store:Archives,path:Path,sha256:str):
    kind,raw=classify(path)
    if kind=="portable":
        report=import_archive(store,path,preview_only=True)
    elif kind=="legacy":
        report=preview_legacy(raw)
    else:
        report=preview_gedcom(raw)
        report["suggested_name"]="GEDCOM"
    return {"kind":kind,**report,"sha256":sha256}

def confirm(store:Archives,path:Path,sha256:str,expected_hash:str,name:str):
    if sha256!=expected_hash:
        raise StoreError("import_changed","The file differs from preview",409)
    kind,raw=classify(path)
    if kind=="portable":
        return import_archive(store,path,name)
    if kind=="legacy":
        return import_legacy(store,raw,expected_hash,name)["project"]
    return import_gedcom(store,raw,expected_hash,name)["project"]
