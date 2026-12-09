"""Actual subprocess exit: a committed command survives, an open transaction rolls back."""
import os
from pathlib import Path
import subprocess
import sys
from uuid import UUID,uuid4
from familytree.storage import Archives

def test_process_exit_recovers_committed_and_uncommitted_data(tmp_path):
    store=Archives(tmp_path)
    pid=UUID(store.create("Process test")["id"])
    kept,lost,receipt=map(str,(uuid4(),uuid4(),uuid4()))
    code=r'''
import os,sys,sqlite3
from pathlib import Path
from uuid import UUID
from pydantic import TypeAdapter
from familytree.domain import Command
from familytree.storage import Archives
root,pid,kept,lost,receipt=sys.argv[1:]
store=Archives(Path(root));pid=UUID(pid)
store.apply(pid,TypeAdapter(Command).validate_python({
    "op":"add_person","command_id":receipt,"expected_revision":0,
    "id":kept,"person":{"given_names":"Committed"}}))
with store.connection(pid,write=True) as db:
    db.execute("INSERT INTO people(id,data) VALUES (?,?)",(lost,"{}"))
    os._exit(23)
'''
    env={**os.environ,"PYTHONPATH":str(Path(__file__).resolve().parents[1]/"src")+os.pathsep+os.environ.get("PYTHONPATH","")}
    result=subprocess.run([sys.executable,"-c",code,str(tmp_path),str(pid),kept,lost,receipt],env=env,timeout=30,capture_output=True)
    assert result.returncode==23,result.stderr.decode(errors="replace")
    reopened=Archives(tmp_path)
    g=reopened.graph(pid)
    assert g["revision"]==1 and [p["id"] for p in g["people"]]==[kept]
    with reopened.connection(pid) as db:
        assert db.execute("SELECT count(*) FROM commands WHERE id=?",(receipt,)).fetchone()[0]==1
        assert db.execute("SELECT 1 FROM people WHERE id=?",(lost,)).fetchone() is None
        assert db.execute("PRAGMA integrity_check").fetchone()[0]=="ok"
