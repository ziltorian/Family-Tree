"""Local API. No wildcard CORS or arbitrary filesystem endpoints."""
import secrets
import hashlib
from contextlib import asynccontextmanager
import sqlite3
from pathlib import Path
from urllib.parse import urlsplit
from fastapi import FastAPI, Request, Query
from fastapi.responses import JSONResponse, FileResponse, Response
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel, Field
from fastapi.staticfiles import StaticFiles
from platformdirs import user_data_path
from uuid import UUID
from .domain import Command, ProjectInput
from .indexer import IndexQueue
from .face_detection import detect_faces
from .research_inbox import Inbox,Decision
from .research_journal import Journal
from .preferences import Preferences,Viewport,ViewKind,ThemeInput,MediaRootInput
from .storage import Archives, StoreError
import tempfile
from starlette.background import BackgroundTask
from .gedcom import preview_gedcom, import_gedcom, export_gedcom, export_report, source_gedcom
from .portable import MAX_ARCHIVE, write_archive, import_archive
from .media import MAX_MEDIA, stage_asset, get_record_file
from .media_inventory import audit as media_audit
from . import media_sources
from .archive_import import preview as preview_archive_file,confirm as confirm_archive_file
from urllib.parse import quote
from .transfer import MAX_UPLOAD, preview_legacy, import_legacy, original_source, list_backups, restore_backup

class RestoreInput(BaseModel):
    filename: str = Field(max_length=100)
    name: str = Field(min_length=1,max_length=200)

async def upload(request: Request, limit: int = MAX_UPLOAD):
    data = bytearray()
    async for chunk in request.stream():
        if len(data)+len(chunk)>limit:
            raise StoreError('upload_size','Upload exceeds permitted size',413)
        data.extend(chunk)
    return bytes(data)

@asynccontextmanager
async def archive_upload(request: Request):
    # The private temporary file is the same byte sequence used for validation
    # and import. Never accept paths or a client-declared format.
    with tempfile.TemporaryDirectory(prefix="familytree-upload-") as folder:
        path=Path(folder)/"archive"
        size=0
        h=hashlib.sha256()
        with path.open("wb") as target:
            async for chunk in request.stream():
                size+=len(chunk)
                if size>MAX_ARCHIVE+1024*1024:
                    raise StoreError("archive_size","Archive exceeds size limit",413)
                target.write(chunk)
                h.update(chunk)
        yield path,h.hexdigest()

def error(code, message, status):
    return JSONResponse({"code": code, "message": message}, status_code=status)

def create_app(root: Path | None = None, frontend: Path | None = None, *, enable_face_detection: bool=False):
    store = Archives(root if root is not None else user_data_path("FamilyTree") / "projects")
    token = secrets.token_urlsafe(32)
    app = FastAPI(title="FamilyTree", version="0.1.0a1", docs_url=None, redoc_url=None)

    @app.middleware("http")
    async def local_guard(request: Request, call_next):
        host = request.headers.get("host", "")
        try:
            parsed = urlsplit("//" + host)
            if parsed.hostname not in ("127.0.0.1", "localhost", "::1") or parsed.username is not None or parsed.path or parsed.query or parsed.fragment:
                return error("host", "Local host required", 403)
        except ValueError:
            return error("host", "Invalid host", 403)
        if request.headers.get("sec-fetch-site") == "cross-site":
            return error("origin", "Cross-site request blocked", 403)
        origin = request.headers.get("origin")
        if origin and origin != f"{request.url.scheme}://{host}":
            return error("origin", "Cross-origin request blocked", 403)
        if request.method not in ("GET", "HEAD", "OPTIONS"):
            if not secrets.compare_digest(request.headers.get("x-familytree-session", ""), token):
                return error("session", "Local session required", 403)
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Cache-Control"] = "no-store"
        response.headers["Cross-Origin-Resource-Policy"] = "same-origin"
        response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
        return response

    @app.exception_handler(StoreError)
    async def handle_store(request, exc):
        return error(exc.code, str(exc), exc.status)

    @app.exception_handler(sqlite3.Error)
    async def handle_db(request, exc):
        code = getattr(exc, "sqlite_errorcode", 0) & 255
        if code == sqlite3.SQLITE_FULL:
            return error("storage_full", "Storage is full; changes were not saved", 507)
        if code in (sqlite3.SQLITE_BUSY, sqlite3.SQLITE_LOCKED):
            return error("storage_busy", "Archive is busy; retry", 409)
        return error("storage_error", "Archive operation failed; changes were not confirmed", 500)

    @app.get("/api/v1/health")
    def health():
        # Does not open or migrate any user archive.
        return {"status":"ready","frontend_ready":bool(frontend and (frontend/"index.html").is_file())}

    @app.get("/api/v1/session")
    def session():
        return {"token": token}

    @app.get("/api/v1/projects")
    def list_projects():
        return store.list()

    @app.post("/api/v1/projects", status_code=201)
    def new_project(body: ProjectInput):
        return store.create(body.name)

    @app.get("/api/v1/projects/{project_id}/graph")
    def graph(project_id: UUID):
        return store.graph(project_id)

    from .domain import MergePerson
    from .merge_people import plan_merge,report_merge

    @app.post("/api/v1/projects/{project_id}/merge-preview")
    def merge_preview(project_id: UUID,body: MergePerson):
        with store.connection(project_id) as db:
            if db.execute("SELECT revision FROM project").fetchone()[0]!=body.expected_revision:
                raise StoreError("revision_conflict","Project changed; reload preview",409)
            try:return report_merge(plan_merge(db,body))
            except ValueError as exc:raise StoreError("merge_invalid",str(exc),422) from exc

    @app.post("/api/v1/projects/{project_id}/commands")
    def command(project_id: UUID, body: Command):
        return store.apply(project_id, body)

    @app.post("/api/v1/projects/{project_id}/backup")
    def backup(project_id: UUID):
        return store.backup(project_id)

    @app.post("/api/v1/import/preview")
    async def preview(request: Request):
        return await run_in_threadpool(preview_legacy, await upload(request))

    @app.post("/api/v1/import/confirm")
    async def confirm_import(request: Request, sha256: str = Query(pattern="^[a-f0-9]{64}$"), name: str | None = Query(default=None,max_length=200)):
        return await run_in_threadpool(import_legacy, store, await upload(request), sha256, name)

    @app.get("/api/v1/projects/{project_id}/legacy-source")
    def legacy_source(project_id: UUID):
        return Response(original_source(store,project_id),media_type="application/octet-stream",
                        headers={"Content-Disposition":"attachment; filename=original.fgraph"})

    @app.get("/api/v1/projects/{project_id}/backups")
    def backups(project_id: UUID):
        return list_backups(store,project_id)

    @app.post("/api/v1/projects/{project_id}/restore")
    def restore(project_id: UUID, body: RestoreInput):
        return restore_backup(store,project_id,body.filename,body.name)

    @app.get("/api/v1/projects/{project_id}/media-inventory")
    def media_inventory(project_id: UUID):
        return media_audit(store,project_id)

    @app.post("/api/v1/projects/{project_id}/assets")
    async def asset_upload(project_id: UUID,request: Request):
        raw=await upload(request,MAX_MEDIA)
        return await run_in_threadpool(stage_asset,store,project_id,raw)

    @app.post("/api/v1/projects/{project_id}/records/{record_id}/media-source/status")
    def media_source_status(project_id:UUID,record_id:UUID):
        return media_sources.status(store,project_id,record_id)

    @app.post("/api/v1/projects/{project_id}/records/{record_id}/media-source/search")
    def media_source_search(project_id:UUID,record_id:UUID,body:media_sources.SourceRoot):
        return media_sources.search(store,project_id,record_id,body.root)

    @app.post("/api/v1/projects/{project_id}/records/{record_id}/media-source/bind")
    def media_source_bind(project_id:UUID,record_id:UUID,body:media_sources.SourceBinding):
        return media_sources.bind(store,project_id,record_id,body)

    @app.post("/api/v1/projects/{project_id}/records/{record_id}/media-source/unbind")
    def media_source_unbind(project_id:UUID,record_id:UUID):
        return media_sources.unbind(store,project_id,record_id)

    @app.get("/api/v1/projects/{project_id}/records/{record_id}/preview")
    def record_preview(project_id: UUID,record_id: UUID):
        data,mime,_=get_record_file(store,project_id,record_id,True)
        return Response(data,media_type=mime)

    @app.get("/api/v1/projects/{project_id}/records/{record_id}/file")
    def record_file(project_id: UUID,record_id: UUID):
        data,mime,name=get_record_file(store,project_id,record_id,False)
        return Response(data,media_type="application/octet-stream",headers={
            "Content-Disposition":"attachment; filename*=UTF-8''"+quote(name or "file",safe=""),
            "Content-Security-Policy":"sandbox"
        })

    @app.get("/api/v1/projects/{project_id}/records/{record_id}/play")
    def play_record(project_id: UUID,record_id: UUID,request: Request):
        data,mime,_=get_record_file(store,project_id,record_id,False)
        if mime not in ("audio/wav","audio/mp4","video/mp4"):
            raise StoreError("media_type","Only audio/video can be played",422)
        headers={"Accept-Ranges":"bytes","Content-Security-Policy":"sandbox","Cache-Control":"no-store"}
        range_header=request.headers.get("range")
        if not range_header:return Response(data,media_type=mime,headers=headers)
        import re
        match=re.fullmatch(r"bytes=(\d{0,12})-(\d{0,12})",range_header)
        if match and (match[1] or match[2]):
            if match[1]:
                start=int(match[1]);end=min(len(data)-1,int(match[2])) if match[2] else len(data)-1
            else:
                start=max(0,len(data)-int(match[2]));end=len(data)-1
            if 0<=start<=end<len(data):
                return Response(data[start:end+1],status_code=206,media_type=mime,headers={**headers,"Content-Range":f"bytes {start}-{end}/{len(data)}"})
        return Response(status_code=416,headers={**headers,"Content-Range":f"bytes */{len(data)}"})

    @app.get("/api/v1/projects/{project_id}/portable")
    def export_portable(project_id: UUID):
        tmp=tempfile.NamedTemporaryFile(suffix=".familytree.zip",delete=False)
        path=Path(tmp.name)
        tmp.close()
        try:
            write_archive(store,project_id,path)
            return FileResponse(path,media_type="application/zip",filename="familytree-"+str(project_id)+".familytree.zip",
                                background=BackgroundTask(path.unlink,missing_ok=True))
        except BaseException:
            path.unlink(missing_ok=True)
            raise

    @app.post("/api/v1/portable/import",status_code=201)
    async def portable_import(request: Request,name: str | None=Query(default=None,max_length=200)):
        with tempfile.TemporaryDirectory(prefix="familytree-upload-") as folder:
            path=Path(folder)/"archive.zip"
            size=0
            with path.open("wb") as target:
                async for chunk in request.stream():
                    size+=len(chunk)
                    if size>MAX_ARCHIVE+1024*1024:
                        raise StoreError("archive_size","Archive exceeds size limit",413)
                    target.write(chunk)
            return await run_in_threadpool(import_archive,store,path,name)

    @app.post("/api/v1/archive-import/preview")
    async def archive_preview(request: Request):
        async with archive_upload(request) as (path,sha256):
            return await run_in_threadpool(preview_archive_file,store,path,sha256)

    @app.post("/api/v1/archive-import/confirm",status_code=201)
    async def archive_confirm(request: Request,sha256: str=Query(pattern="^[a-f0-9]{64}$"),name: str=Query(min_length=1,max_length=200)):
        async with archive_upload(request) as (path,actual):
            return await run_in_threadpool(confirm_archive_file,store,path,actual,sha256,name)

    @app.post("/api/v1/gedcom/preview")
    async def gedcom_preview(request: Request):
        return await run_in_threadpool(preview_gedcom,await upload(request))

    @app.post("/api/v1/gedcom/import",status_code=201)
    async def gedcom_import(request: Request,sha256: str=Query(pattern="^[a-f0-9]{64}$"),name: str=Query(min_length=1,max_length=200)):
        return await run_in_threadpool(import_gedcom,store,await upload(request),sha256,name)

    @app.get("/api/v1/projects/{project_id}/gedcom/report")
    def gedcom_report(project_id: UUID):
        return export_report(store,project_id)

    @app.get("/api/v1/projects/{project_id}/gedcom")
    def gedcom_export(project_id: UUID,hide_names: bool=False):
        return Response(export_gedcom(store,project_id,hide_names),media_type="application/octet-stream",
                        headers={"Content-Disposition":"attachment; filename=familytree.ged"})

    @app.get("/api/v1/projects/{project_id}/gedcom/source")
    def gedcom_source(project_id: UUID):
        return Response(source_gedcom(store,project_id),media_type="application/octet-stream",
                        headers={"Content-Disposition":"attachment; filename=original.ged"})

    @app.get("/api/v1/projects/{project_id}/index-jobs")
    def index_jobs(project_id: UUID):
        return IndexQueue(store).list(project_id)

    @app.post("/api/v1/projects/{project_id}/index-jobs/{job_id}/cancel")
    def index_cancel(project_id: UUID,job_id: UUID):
        return IndexQueue(store).cancel(job_id,project_id)

    @app.post("/api/v1/projects/{project_id}/records/{record_id}/detect-regions")
    def detect_regions(project_id: UUID,record_id: UUID):
        if not enable_face_detection:
            raise StoreError("detector_disabled","Local region detection is disabled; restart with --enable-face-detection",403)
        preview,_,_=get_record_file(store,project_id,record_id,True)
        return detect_faces(preview)

    @app.get("/api/v1/preferences")
    def preferences():
        return Preferences(store).theme()

    @app.post("/api/v1/preferences")
    def save_preferences(body: ThemeInput):
        return Preferences(store).save_theme(body)

    @app.get("/api/v1/preferences/media-roots")
    def media_roots():
        return Preferences(store).media_roots()

    @app.post("/api/v1/preferences/media-roots")
    def change_media_root(body: MediaRootInput):
        return Preferences(store).change_media_root(body)

    @app.get("/api/v1/projects/{project_id}/viewport")
    def viewport(project_id: UUID,view: ViewKind,layout_id: UUID|None=None,focus_id: UUID|None=None):
        return Preferences(store).get_viewport(project_id,view,layout_id,focus_id)

    @app.post("/api/v1/projects/{project_id}/viewport")
    def save_viewport(project_id: UUID,body: Viewport,view: ViewKind,layout_id: UUID|None=None,focus_id: UUID|None=None):
        return Preferences(store).save_viewport(project_id,view,layout_id,focus_id,body)

    @app.get("/api/v1/projects/{project_id}/research-inbox")
    def research_inbox(project_id: UUID,status: str="pending",offset: int=0,limit: int=30):
        return Inbox(store,project_id).list(status,offset,limit)

    @app.get("/api/v1/projects/{project_id}/research-inbox/{proposal_id}/preview")
    def research_media_preview(project_id: UUID,proposal_id: UUID):
        return Response(Inbox(store,project_id).media_preview(proposal_id),media_type="image/jpeg",headers={"Cache-Control":"no-store"})

    @app.post("/api/v1/projects/{project_id}/research-inbox/{proposal_id}/decision")
    def research_decision(project_id: UUID,proposal_id: UUID,body: Decision):
        return Inbox(store,project_id).decide(proposal_id,body)

    @app.get("/api/v1/projects/{project_id}/research-tasks")
    def research_tasks(project_id: UUID,state: str="all",offset: int=0,limit: int=30):
        return Journal(Inbox(store,project_id)).tasks(state,offset,limit)

    @app.get("/api/v1/projects/{project_id}/research-tasks/{task_id}/attempts")
    def research_attempts(project_id: UUID,task_id: UUID,offset: int=0,limit: int=30):
        return Journal(Inbox(store,project_id)).attempts(task_id,offset,limit)

    if frontend is not None and (frontend / "index.html").is_file():
        if (frontend / "assets").is_dir():
            app.mount("/assets", StaticFiles(directory=frontend / "assets"), name="assets")

        @app.get("/")
        def index():
            return FileResponse(frontend / "index.html")
    else:
        @app.get("/")
        def index():
            return {"status": "backend ready", "frontend": "Build frontend/dist first"}
    return app
