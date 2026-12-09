"""Build a local, unsigned onedir package on the target OS.

Run using uv run --project backend --group packaging python packaging/build_desktop.py.
Requires installed Node/npm and access to install dependencies (or existing node_modules).
"""
import argparse
import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
FRONTEND=ROOT/"frontend"
BUILD=ROOT/"packaging"/"build"

def run(command,cwd=ROOT):
    subprocess.run(command,cwd=cwd,check=True)

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--skip-install",action="store_true")
    parser.add_argument("--with-detection",action="store_true")
    args=parser.parse_args()
    npm=shutil.which("npm")
    if not npm:
        parser.error("npm is not available")
    if not args.skip_install:
        run([npm,"ci" if (FRONTEND/"package-lock.json").is_file() else "install"],FRONTEND)
    run([npm,"run","build"],FRONTEND)
    dist=FRONTEND/"dist"
    if not (dist/"index.html").is_file():
        parser.error("frontend build not found")
    extra=["--collect-all","cv2"] if args.with_detection else ["--exclude-module","cv2","--exclude-module","numpy"]
    run([sys.executable,"-m","PyInstaller","--noconfirm","--clean","--onedir","--windowed",
         "--name","FamilyTree","--distpath",str(BUILD/"dist"),"--workpath",str(BUILD/"work"),
         "--specpath",str(BUILD),"--paths",str(ROOT/"backend"/"src"),
         "--add-data",str(dist)+os.pathsep+"frontend",
         "--collect-submodules","uvicorn","--collect-submodules","PIL",
         *extra,str(ROOT/"packaging"/"desktop_entry.py")])
    print("Unsigned local build:",BUILD/"dist"/"FamilyTree")

if __name__=="__main__":
    main()
