"""Managed media: immutable content-addressed blobs in the project database.
Originals are never served inline; images are decoded to safe previews.
"""
import hashlib
import io
import json
import warnings
import wave
import struct
from uuid import UUID
from PIL import Image, ImageOps, UnidentifiedImageError
from .storage import Archives, StoreError

MAX_MEDIA = 40 * 1024 * 1024
MAX_PIXELS = 40_000_000
IMAGE_MIMES = {"JPEG":"image/jpeg","PNG":"image/png","WEBP":"image/webp"}

def asset_kind(mime: str):
    if mime in IMAGE_MIMES.values():return "photo"
    return {"application/pdf":"document","audio/wav":"audio","audio/mp4":"audio","video/mp4":"video"}.get(mime)

def boxes(raw,start,end):
    # Parse bounded ISO BMFF box headers only; not a codec validator.
    count=0
    while start<end:
        count+=1
        if count>10000 or end-start<8:raise ValueError("Invalid MP4 boxes")
        size,kind=struct.unpack_from(">I4s",raw,start);header=8
        if size==1:
            if end-start<16:raise ValueError("Invalid extended box")
            size=struct.unpack_from(">Q",raw,start+8)[0];header=16
        elif size==0:size=end-start
        if size<header or size>end-start:raise ValueError("Invalid box size")
        yield kind,start+header,start+size
        start+=size

def inspect_mp4(raw):
    top=list(boxes(raw,0,len(raw)))
    if not top or top[0][0]!=b"ftyp" or top[0][2]-top[0][1]<8 or not any(k==b"mdat" and b>a for k,a,b in top):
        raise ValueError("Invalid MP4 container")
    handlers=set()
    for kind,a,b in top:
        if kind!=b"moov":continue
        for k,c,d in boxes(raw,a,b):
            if k!=b"trak":continue
            for k2,e,f in boxes(raw,c,d):
                if k2!=b"mdia":continue
                for k3,g,h in boxes(raw,e,f):
                    if k3==b"hdlr" and h-g>=12:handlers.add(raw[g+8:g+12])
    if b"vide" in handlers:return "video/mp4",None
    if b"soun" in handlers:return "audio/mp4",None
    raise ValueError("No audio/video track")

def inspect_file(raw: bytes):
    if not raw or len(raw)>MAX_MEDIA:
        raise StoreError("media_size","File must be 1 byte to 40 MiB",413)
    if raw.startswith(b"RIFF") and raw[8:12]==b"WAVE":
        try:
            with wave.open(io.BytesIO(raw),"rb") as audio:
                if not audio.getnframes() or not 1<=audio.getnchannels()<=8 or not 1<=audio.getframerate()<=384000:
                    raise ValueError("Invalid WAV parameters")
                expected=audio.getnframes()*audio.getnchannels()*audio.getsampwidth()
                if expected>len(raw) or len(audio.readframes(audio.getnframes()))!=expected:
                    raise ValueError("Truncated WAV")
            return "audio/wav",None
        except (wave.Error,EOFError,OSError,ValueError,struct.error) as exc:
            raise StoreError("media_type","Invalid or unsupported PCM WAV",422) from exc
    if raw[4:8]==b"ftyp":
        try:return inspect_mp4(raw)
        except (ValueError,struct.error) as exc:raise StoreError("media_type","Invalid MP4/M4A container",422) from exc
    if raw.startswith(b"%PDF-"):
        # Opaque attachment only; never render arbitrary uploaded PDF as HTML.
        return "application/pdf",None
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error",Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(raw)) as image:
                mime=IMAGE_MIMES.get(image.format)
                if not mime or image.width*image.height>MAX_PIXELS:
                    raise StoreError("media_type","Only JPEG, PNG and WebP up to 40 megapixels",422)
                image.verify()
            with Image.open(io.BytesIO(raw)) as image:
                image=ImageOps.exif_transpose(image)
                image.thumbnail((1000,1000))
                # Flatten alpha, strip EXIF and other metadata from preview.
                rgba=image.convert("RGBA")
                output=Image.new("RGB",rgba.size,"white")
                output.paste(rgba,mask=rgba.getchannel("A"))
                stream=io.BytesIO()
                output.save(stream,"JPEG",quality=85)
                return mime,stream.getvalue()
    except (UnidentifiedImageError,OSError,ValueError,Image.DecompressionBombError,Image.DecompressionBombWarning) as exc:
        raise StoreError("media_type","Unsupported or damaged file",422) from exc

def stage_asset(store: Archives,pid: UUID,raw: bytes):
    mime,preview=inspect_file(raw)
    digest=hashlib.sha256(raw).hexdigest()
    with store.connection(pid,write=True) as db:
        db.execute("INSERT OR IGNORE INTO assets(hash,mime,content,preview,size) VALUES (?,?,?,?,?)",
                   (digest,mime,raw,preview,len(raw)))
    return {"hash":digest,"mime":mime,"size":len(raw)}

def get_record_file(store: Archives,pid: UUID,rid: UUID,preview: bool):
    with store.connection(pid) as db:
        row=db.execute("SELECT data FROM records WHERE id=? AND deleted=0",(str(rid),)).fetchone()
        if row is None:
            raise StoreError("record_missing","Record not found",404)
        record=json.loads(row["data"])
        field="preview" if preview else "content"
        asset=db.execute(f"SELECT {field} AS body,mime FROM assets WHERE hash=?",(record.get("asset_hash"),)).fetchone()
        if asset is None or asset["body"] is None:
            raise StoreError("asset_missing","File or preview not found",404)
        return bytes(asset["body"]),("image/jpeg" if preview else asset["mime"]),record.get("original_name","file")
