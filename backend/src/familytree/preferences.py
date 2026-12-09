"""Machine-local UI preferences. Not part of family archive history or exports."""
from contextlib import contextmanager
from typing import Literal
from uuid import UUID
import json
import os
from pathlib import Path
import sqlite3
import time
from pydantic import BaseModel, ConfigDict, Field
from .storage import Archives, StoreError

class Viewport(BaseModel):
    model_config=ConfigDict(extra="forbid",allow_inf_nan=False)
    x: float=Field(ge=-100000000,le=100000000)
    y: float=Field(ge=-100000000,le=100000000)
    zoom: float=Field(ge=0.05,le=4)

class ThemeInput(BaseModel):
    model_config=ConfigDict(extra="forbid")
    theme: Literal["system","light","dark"]

class MediaRootInput(BaseModel):
    model_config=ConfigDict(extra="forbid")
    action: Literal["add","remove"]
    path: str=Field(min_length=1,max_length=4096)

ViewKind=Literal["graph","tree","archive"]

class Preferences:
    def __init__(self,store: Archives):
        self.store=store
        self.path=store.root/".ui-state.sqlite"

    @contextmanager
    def connection(self):
        if self.path.is_symlink():
            raise StoreError("preferences_path","Unsafe UI preference path",403)
        db=sqlite3.connect(self.path,timeout=5)
        try:
            db.execute("CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY,value TEXT NOT NULL)")
            db.execute("""CREATE TABLE IF NOT EXISTS viewport (
                project_id TEXT NOT NULL, view_key TEXT NOT NULL,
                x REAL NOT NULL,y REAL NOT NULL,zoom REAL NOT NULL,touched INTEGER NOT NULL,
                PRIMARY KEY(project_id,view_key))""")
            yield db
            db.commit()
        except BaseException:
            db.rollback()
            raise
        finally:
            db.close()

    @staticmethod
    def key(view: ViewKind,layout_id: UUID|None,focus_id: UUID|None):
        return f"{view}:{layout_id or 'main'}:{focus_id or 'all'}"

    def get_viewport(self,pid: UUID,view: ViewKind,layout_id: UUID|None,focus_id: UUID|None):
        self.store.path(pid)
        with self.connection() as db:
            row=db.execute("SELECT x,y,zoom FROM viewport WHERE project_id=? AND view_key=?",
                           (str(pid),self.key(view,layout_id,focus_id))).fetchone()
        return dict(zip(("x","y","zoom"),row)) if row else None

    def save_viewport(self,pid: UUID,view: ViewKind,layout_id: UUID|None,focus_id: UUID|None,value: Viewport):
        self.store.path(pid)
        with self.connection() as db:
            db.execute("""INSERT INTO viewport VALUES (?,?,?,?,?,?) ON CONFLICT(project_id,view_key)
                       DO UPDATE SET x=excluded.x,y=excluded.y,zoom=excluded.zoom,touched=excluded.touched""",
                       (str(pid),self.key(view,layout_id,focus_id),value.x,value.y,value.zoom,time.time_ns()))
            db.execute("""DELETE FROM viewport WHERE project_id=? AND view_key IN
                       (SELECT view_key FROM viewport WHERE project_id=? ORDER BY touched DESC LIMIT -1 OFFSET 500)""",
                       (str(pid),str(pid)))
        return value

    def theme(self):
        with self.connection() as db:
            row=db.execute("SELECT value FROM settings WHERE key='theme'").fetchone()
        return {"theme":row[0] if row and row[0] in ("system","light","dark") else "system"}

    def save_theme(self,value: ThemeInput):
        with self.connection() as db:
            db.execute("INSERT INTO settings VALUES ('theme',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",(value.theme,))
        return value

    @staticmethod
    def _read_roots(db):
        row=db.execute("SELECT value FROM settings WHERE key='media_roots'").fetchone()
        return json.loads(row[0]) if row else []

    def media_roots(self):
        with self.connection() as db:
            return {"roots":self._read_roots(db)}

    def change_media_root(self,value: MediaRootInput):
        # Paths are machine-local preferences, never archive payloads or MCP grants.
        # No directory scan or file copy is performed here.
        path=value.path
        if value.action=="add":
            try:
                raw=Path(path)
                if not raw.is_absolute():
                    raise ValueError("absolute path required")
                resolved=raw.resolve(strict=True)
                if not resolved.is_dir() or resolved==Path(resolved.anchor):
                    raise ValueError("choose a specific existing directory")
                path=str(resolved)
            except (ValueError,OSError,RuntimeError):
                raise StoreError("media_root","Choose an existing absolute directory, not a disk root",422)
        with self.connection() as db:
            db.execute("BEGIN IMMEDIATE")
            roots=self._read_roots(db)
            if value.action=="add":
                if not any(os.path.normcase(p)==os.path.normcase(path) for p in roots):
                    if len(roots)>=100:
                        raise StoreError("media_roots_limit","At most 100 media folders",422)
                    roots.append(path)
            else:
                roots=[p for p in roots if p!=path]
            db.execute("INSERT INTO settings VALUES ('media_roots',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",(json.dumps(roots,ensure_ascii=False),))
            return {"roots":roots}
