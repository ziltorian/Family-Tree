"""Opt-in local inventory snapshots; separate from family records and portable exports."""
import hashlib
import json
import os
import sqlite3
from pathlib import Path
from .storage import StoreError

def fingerprint(item):
    return item["size"],item["mtime_ns"]

def diff_inventory(previous,current,complete=True):
    changes=[]
    for id,item in current.items():
        old=previous.get(id)
        if old is None:changes.append({"status":"new","item":item})
        elif fingerprint(old)!=fingerprint(item):changes.append({"status":"changed","item":item,"previous":old})
    if complete:
        for id,item in previous.items():
            if id not in current:changes.append({"status":"missing","item":item})
    return sorted(changes,key=lambda c:(c["status"],c["item"]["relative"]))

class LocalCatalog:
    def __init__(self,path:Path,root:Path):
        self.path=path
        self.key=hashlib.sha256(os.path.normcase(str(root)).encode("utf-8",errors="surrogatepass")).hexdigest()

    def compare(self,items,complete,started_ns):
        if self.path.is_symlink() or self.path.parent.is_symlink():
            raise StoreError("catalog_path","Unsafe local catalogue path",403)
        db=None
        try:
            db=sqlite3.connect(self.path,timeout=10,isolation_level=None)
            db.execute("BEGIN IMMEDIATE")
            db.execute("""CREATE TABLE IF NOT EXISTS snapshots (
                root_key TEXT PRIMARY KEY, started_ns INTEGER NOT NULL, items TEXT NOT NULL)""")
            row=db.execute("SELECT started_ns,items FROM snapshots WHERE root_key=?",(self.key,)).fetchone()
            previous=json.loads(row[1]) if row else {}
            stale=bool(row and row[0]>started_ns)
            changes=diff_inventory(previous,items,complete and not stale)
            saved=False
            if complete and not stale:
                if not row and db.execute("SELECT count(*) FROM snapshots").fetchone()[0]>=20:
                    raise StoreError("catalog_limit","At most 20 local collection snapshots per archive",422)
                db.execute("INSERT INTO snapshots VALUES (?,?,?) ON CONFLICT(root_key) DO UPDATE SET started_ns=excluded.started_ns,items=excluded.items",
                           (self.key,started_ns,json.dumps(items,ensure_ascii=True,separators=(",",":"))))
                saved=True
            db.commit()
            return changes,saved,stale
        except sqlite3.Error as exc:
            if db:db.rollback()
            raise StoreError("catalog_io","Local catalogue unavailable",503) from exc
        finally:
            if db:db.close()
