"""Local-only folder import queue, explicitly created/run from the desktop CLI.

Job DBs are operational state, not family archive content. Original files are
never modified. Per-item command IDs survive interruption and deduplicate retries.
"""
import argparse
import json
import os
import sqlite3
import tempfile
from contextlib import contextmanager
from pathlib import Path
from uuid import UUID, uuid4, uuid5
from platformdirs import user_data_path
from .domain import ImportPhotos
from .media import stage_asset, MAX_MEDIA
from .storage import Archives, StoreError

EXTENSIONS={".jpg",".jpeg",".png",".webp"}
MAX_ITEMS=20000
JOB_SCHEMA="""
CREATE TABLE job (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, root TEXT NOT NULL,
 person_id TEXT, skip_duplicates INTEGER NOT NULL, cancelled INTEGER NOT NULL DEFAULT 0);
CREATE TABLE items (relative TEXT PRIMARY KEY, size INTEGER NOT NULL, mtime INTEGER NOT NULL,
 state TEXT NOT NULL DEFAULT 'pending', error TEXT NOT NULL DEFAULT '');
"""

class IndexQueue:
    def __init__(self,store: Archives):
        self.store=store
        self.root=store.root/".index-jobs"
        if self.root.is_symlink():
            raise StoreError("job_path","Invalid job directory",403)
        self.root.mkdir(exist_ok=True)

    def path(self,jid: UUID):
        path=self.root/str(jid)
        db=path/"queue.sqlite"
        if path.is_symlink() or db.is_symlink() or not db.is_file():
            raise StoreError("job_missing","Import job not found",404)
        return db

    @contextmanager
    def connection(self,jid: UUID,write=False):
        db=sqlite3.connect(self.path(jid).as_uri()+"?mode=rw",uri=True,timeout=5,isolation_level=None)
        db.row_factory=sqlite3.Row
        try:
            db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
            yield db
            db.commit()
        except BaseException:
            db.rollback()
            raise
        finally:
            db.close()

    def create(self,pid: UUID,folder: Path,person: UUID|None=None,skip_duplicates=True):
        with self.store.connection(pid) as db:
            if person:
                self.store.active(db,str(person))
        folder=folder.expanduser().resolve(strict=True)
        if not folder.is_dir():
            raise StoreError("folder","Select an existing folder")
        # Do not recursively ingest application databases, backups or queue files.
        if folder==self.store.root or self.store.root in folder.parents or folder in self.store.root.parents:
            raise StoreError("folder","Select a folder outside the FamilyTree data directory")
        jid=uuid4()
        with tempfile.TemporaryDirectory(prefix=".scan-",dir=self.root) as temp:
            path=Path(temp)/str(jid)
            path.mkdir()
            db=sqlite3.connect(path/"queue.sqlite")
            try:
                db.execute("PRAGMA journal_mode=WAL")
                db.executescript(JOB_SCHEMA)
                db.execute("INSERT INTO job(id,project_id,root,person_id,skip_duplicates) VALUES (?,?,?,?,?)",
                           (str(jid),str(pid),str(folder),str(person) if person else None,int(skip_duplicates)))
                count=0
                for current,dirs,names in os.walk(folder,followlinks=False):
                    dirs[:]=sorted(d for d in dirs if not (Path(current)/d).is_symlink())
                    for name in sorted(names):
                        file=Path(current)/name
                        if file.suffix.lower() not in EXTENSIONS or file.is_symlink() or not file.is_file():
                            continue
                        try:
                            stat=file.stat()
                        except OSError:
                            continue
                        count+=1
                        if count>MAX_ITEMS:
                            raise StoreError("job_size","Folder contains more than 20000 supported files",413)
                        db.execute("INSERT INTO items(relative,size,mtime) VALUES (?,?,?)",
                                   (file.relative_to(folder).as_posix(),stat.st_size,stat.st_mtime_ns))
                db.commit()
            finally:
                db.close()
            path.rename(self.root/str(jid))
        return self.status(jid)

    def status(self,jid: UUID,pid: UUID|None=None):
        with self.connection(jid) as db:
            job=db.execute("SELECT * FROM job").fetchone()
            if pid and job["project_id"]!=str(pid):
                raise StoreError("job_missing","Import job not found",404)
            counts={r["state"]:r["n"] for r in db.execute("SELECT state,count(*) AS n FROM items GROUP BY state")}
            return {"id":job["id"],"project_id":job["project_id"],"cancelled":bool(job["cancelled"]),
                    "total":sum(counts.values()),"pending":counts.get("pending",0),
                    "done":counts.get("done",0),"duplicates":counts.get("duplicate",0),
                    "errors":counts.get("error",0)}

    def list(self,pid: UUID):
        self.store.path(pid)
        result=[]
        for path in sorted(self.root.iterdir()):
            try:
                jid=UUID(path.name)
                if str(jid)!=path.name:
                    continue
                result.append(self.status(jid,pid))
            except (StoreError,ValueError,sqlite3.Error):
                continue
        return result

    def cancel(self,jid: UUID,pid: UUID|None=None):
        with self.connection(jid,True) as db:
            if pid and db.execute("SELECT project_id FROM job").fetchone()[0]!=str(pid):
                raise StoreError("job_missing","Import job not found",404)
            db.execute("UPDATE job SET cancelled=1")
        return self.status(jid,pid)

    @staticmethod
    def read_file(root: Path,item):
        relative=Path(item["relative"])
        if relative.is_absolute() or ".." in relative.parts:
            raise StoreError("file_path","Invalid relative path")
        file=root/relative
        if any(p.is_symlink() for p in [root,*[root.joinpath(*relative.parts[:i]) for i in range(1,len(relative.parts)+1)]]):
            raise StoreError("file_path","Symbolic link is not imported")
        if not file.resolve(strict=True).is_relative_to(root) or not file.is_file():
            raise StoreError("file_path","File is outside selected folder")
        if item["size"]>MAX_MEDIA:
            raise StoreError("file_size","File exceeds maximum size",413)
        with file.open("rb") as stream:
            before=os.fstat(stream.fileno())
            if (before.st_size,before.st_mtime_ns)!=(item["size"],item["mtime"]):
                raise StoreError("file_changed","File changed since scan; create a new job")
            raw=stream.read(MAX_MEDIA+1)
            after=os.fstat(stream.fileno())
            if len(raw)!=item["size"] or (before.st_size,before.st_mtime_ns)!=(after.st_size,after.st_mtime_ns):
                raise StoreError("file_changed","File changed during read")
        return raw

    def process(self,jid: UUID,job,item):
        pid=UUID(job["project_id"])
        cid=uuid5(jid,item["relative"])
        rid=uuid5(cid,"photo")
        # A crash after the archive commit but before queue update must not
        # create a second record. Check the immutable command receipt first.
        def receipt():
            with self.store.connection(pid) as db:
                committed=db.execute("SELECT 1 FROM commands WHERE id=?",(str(cid),)).fetchone()
                if committed:
                    return "done" if db.execute("SELECT 1 FROM records WHERE id=?",(str(rid),)).fetchone() else "duplicate"
            return None
        previous=receipt()
        if previous:
            return previous
        raw=self.read_file(Path(job["root"]),item)
        asset=stage_asset(self.store,pid,raw)
        if not asset["mime"].startswith("image/"):
            raise StoreError("media_type","Not a photo")
        name=Path(item["relative"]).name
        for _ in range(5):
            previous=receipt()
            if previous:
                return previous
            with self.store.connection(pid) as db:
                revision=db.execute("SELECT revision FROM project").fetchone()[0]
            command=ImportPhotos(op="import_photos",command_id=cid,expected_revision=revision,
                photos=[{"id":rid,"asset_hash":asset["hash"],"title":name[:300],"original_name":name[:255]}],
                person_id=job["person_id"],skip_duplicates=bool(job["skip_duplicates"]))
            try:
                self.store.apply(pid,command)
                return receipt() or "done"
            except StoreError as exc:
                if exc.code not in ("revision_conflict","command_reused"):
                    raise
        raise StoreError("revision_conflict","Project kept changing; retry the job",409)

    def run(self,jid: UUID,retry_errors=False,max_items: int|None=None):
        # Separate lock DB: the OS releases its exclusive writer lock on process
        # exit, while status/cancel remain usable on the actual queue database.
        path=self.path(jid).parent/"worker.sqlite"
        if path.is_symlink():
            raise StoreError("job_path","Invalid worker lock",403)
        lock=sqlite3.connect(path,timeout=0,isolation_level=None)
        try:
            try:
                lock.execute("BEGIN IMMEDIATE")
            except sqlite3.OperationalError as exc:
                raise StoreError("job_running","Another worker is running this job",409) from exc
            with self.connection(jid,True) as db:
                db.execute("UPDATE job SET cancelled=0")
                if retry_errors:
                    db.execute("UPDATE items SET state='pending',error='' WHERE state='error'")
                job=dict(db.execute("SELECT * FROM job").fetchone())
            processed=0
            while max_items is None or processed<max_items:
                with self.connection(jid) as db:
                    if db.execute("SELECT cancelled FROM job").fetchone()[0]:
                        break
                    row=db.execute("SELECT * FROM items WHERE state='pending' ORDER BY relative LIMIT 1").fetchone()
                    item=dict(row) if row else None
                if item is None:
                    break
                try:
                    state,error=self.process(jid,job,item),""
                except (StoreError,OSError,sqlite3.Error) as exc:
                    state,error="error",exc.code if isinstance(exc,StoreError) else type(exc).__name__
                with self.connection(jid,True) as db:
                    db.execute("UPDATE items SET state=?,error=? WHERE relative=?",(state,error,item["relative"]))
                processed+=1
            return self.status(jid)
        finally:
            lock.close()

def main():
    parser=argparse.ArgumentParser(description="Local FamilyTree photo import queue")
    parser.add_argument("--data-dir",type=Path,default=user_data_path("FamilyTree")/"projects")
    sub=parser.add_subparsers(dest="command",required=True)
    scan=sub.add_parser("scan")
    scan.add_argument("project",type=UUID)
    scan.add_argument("folder",type=Path)
    scan.add_argument("--person",type=UUID)
    scan.add_argument("--include-duplicates",action="store_true")
    run=sub.add_parser("run")
    run.add_argument("job",type=UUID)
    run.add_argument("--retry-errors",action="store_true")
    for name in ("status","cancel"):
        sub.add_parser(name).add_argument("job",type=UUID)
    sub.add_parser("projects")
    args=parser.parse_args()
    store=Archives(args.data_dir)
    queue=IndexQueue(store)
    try:
        if args.command=="projects":
            result=store.list()
        elif args.command=="scan":
            result=queue.create(args.project,args.folder,args.person,not args.include_duplicates)
        elif args.command=="run":
            result=queue.run(args.job,args.retry_errors)
        elif args.command=="status":
            result=queue.status(args.job)
        else:
            result=queue.cancel(args.job)
        print(json.dumps(result,ensure_ascii=False,indent=2))
    except KeyboardInterrupt:
        print("Interrupted; run the same job again to resume.")
    except StoreError as exc:
        parser.exit(1,exc.code+": "+str(exc)+"\n")

if __name__=="__main__":
    main()
