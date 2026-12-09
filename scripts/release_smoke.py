"""Exercise the release launcher on clean committed source, never personal data."""
import hashlib
import json
import os
from pathlib import Path
import sqlite3
from contextlib import closing
import subprocess
import sys
import tempfile
import zipfile

ROOT=Path(__file__).resolve().parents[1]

def run(args,cwd,env=None):
    subprocess.run([str(x) for x in args],cwd=cwd,env=env,check=True,timeout=600)

def hashes(data):
    result={}
    for path in sorted(data.rglob("archive.sqlite")):
        with closing(sqlite3.connect(path)) as db:
            assert db.execute("PRAGMA integrity_check").fetchone()[0]=="ok"
            result[path.relative_to(data).as_posix()]=(
                db.execute("PRAGMA user_version").fetchone()[0],
                hashlib.sha256("\n".join(db.iterdump()).encode()).hexdigest())
    return result

def main():
    with tempfile.TemporaryDirectory(prefix="familytree-release-smoke-") as temp:
        work=Path(temp)
        source=work/"Семейный архив clean source"
        if (ROOT/"scripts/prepare_release.py").is_file():
            run([sys.executable,ROOT/"scripts/prepare_release.py","--output",source],ROOT)
            run([sys.executable,ROOT/"scripts/prepare_release.py","--verify-directory",source],ROOT)
            extra=source/"data"
            extra.mkdir()
            try:
                rejected=subprocess.run([sys.executable,ROOT/"scripts/prepare_release.py","--verify-directory",source],cwd=ROOT,capture_output=True,timeout=120)
                assert rejected.returncode!=0 and b"Unexpected or linked directory" in rejected.stderr
            finally:
                extra.rmdir()
        else:
            archive=work/"source.zip"
            run(["git","archive","--format=zip","--output="+str(archive),"HEAD"],ROOT)
            with zipfile.ZipFile(archive) as z:
                z.extractall(source)
        assert not (source/".git").exists() and not (source/"data").exists()
        data=work/"Synthetic test data"
        env=os.environ.copy()
        # Do not reuse an inherited virtual environment or local checkout.
        for key in ("VIRTUAL_ENV","UV_PROJECT_ENVIRONMENT","PYTHONPATH"):
            env.pop(key,None)
        lock=source/"backend/uv.lock"
        original=lock.read_bytes()
        launch=[sys.executable,source/"scripts/launch.py","--data-dir",data,"--setup-only","--no-browser"]
        run([*launch,"--demo"],source,env)
        assert (source/"frontend/dist/index.html").is_file()
        before=hashes(data)
        assert before and all(v[0]==8 for v in before.values())
        assert lock.read_bytes()==original,"Launcher changed locked dependencies"
        # No dependency sync or frontend rebuild; offline mode rejects any
        # attempted uv network operation. No demo creation on second launch.
        run([*launch,"--skip-install","--skip-build"],source,{**env,"UV_OFFLINE":"1"})
        assert hashes(data)==before
        assert lock.read_bytes()==original
        print(json.dumps({"clean_source_install":"PASS","offline_setup_restart":"PASS","synthetic_archives":len(before),"schema":8}))
if __name__=="__main__":
    main()
