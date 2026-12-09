"""Run verification steps and retain machine-readable results, never use live data."""
import argparse
from datetime import datetime,timezone
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time

ROOT=Path(__file__).resolve().parents[1]
FRONTEND=ROOT/"frontend"

def main():
    # Child tool output may contain Unicode symbols that the Windows console
    # code page cannot encode. Keep the UTF-8 log intact and avoid aborting the
    # verification run while echoing those lines to the terminal.
    try:
        sys.stdout.reconfigure(encoding="utf-8",errors="backslashreplace")
    except AttributeError:
        pass
    parser=argparse.ArgumentParser(description="FamilyTree verification")
    parser.add_argument("--install",action="store_true",help="Install backend and frontend dependencies")
    parser.add_argument("--install-browser",action="store_true",help="Install Chromium for Playwright")
    parser.add_argument("--skip-e2e",action="store_true")
    parser.add_argument("--benchmark",action="store_true")
    parser.add_argument("--release",action="store_true",help="Private stable release preparation wizard; never pushes to GitHub")
    args=parser.parse_args()
    if args.release:
        if args.install or args.install_browser or args.skip_e2e or args.benchmark:
            parser.error("--release selects its own complete verification sequence")
        try:
            from release_wizard import main as release_main
        except ImportError:
            parser.error("Release preparation is only available in the private development repository")
        return release_main()
    if args.install:
        from launch import find_uv,find_npm,LaunchError
        try:
            uv,npm=find_uv(),find_npm()
        except LaunchError as exc:
            parser.error(str(exc))
    else:
        from launch import node_search_path
        node_search_path()
        uv,npm=shutil.which("uv"),shutil.which("npm")
        if not uv or not npm:
            parser.error("Use --install to locate/install uv and Node.js/npm first")
    os.environ.setdefault("PYTHONIOENCODING","utf-8")
    stamp=datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
    report=ROOT/"data"/"verification"/stamp
    report.mkdir(parents=True,exist_ok=False)
    results={}
    def record():
        (report/"summary.json").write_text(json.dumps(results,ensure_ascii=False,indent=2),encoding="utf-8")
    def skip(name,reason):
        results[name]={"status":"skipped","reason":reason}
        record()
    def run(name,command,cwd=ROOT):
        print("\n==",name,"==",flush=True)
        started=time.monotonic()
        path=report/(name+".log")
        command=list(map(str,command))
        try:
            with path.open("w",encoding="utf-8") as log:
                log.write(subprocess.list2cmdline(command)+"\n")
                proc=subprocess.Popen(command,cwd=cwd,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,
                                      text=True,encoding="utf-8",errors="replace")
                try:
                    for line in proc.stdout:
                        print(line,end="",flush=True)
                        log.write(line);log.flush()
                    code=proc.wait()
                except KeyboardInterrupt:
                    proc.terminate()
                    try: proc.wait(timeout=5)
                    except subprocess.TimeoutExpired: proc.kill();proc.wait()
                    results[name]={"status":"interrupted","log":path.name}
                    record()
                    raise
        except OSError as exc:
            print(str(exc),file=sys.stderr)
            code=1
        results[name]={"status":"passed" if code==0 else "failed","exit_code":code,
                       "seconds":round(time.monotonic()-started,2),"log":path.name}
        record()
        return code==0
    backend_ok=frontend_ok=True
    py=[uv,"run","--no-sync","--project",str(ROOT/"backend"),"--group","mcp"]
    if args.install:
        backend_ok=run("backend-install",[uv,"sync","--locked","--project",str(ROOT/"backend"),"--python",sys.executable,"--group","mcp"])
        frontend_ok=run("frontend-install",[npm,"ci" if (FRONTEND/"package-lock.json").exists() else "install"],FRONTEND)
    if backend_ok:
        backend_ok=run("backend-tests",[*py,"pytest","backend/tests","--cov=familytree","--cov-report=term-missing",
                                     "--cov-report=xml:"+str(report/"backend-coverage.xml"),
                                     "--junitxml="+str(report/"backend-junit.xml")])
    else:
        skip("backend-tests","Dependency installation failed")
    if frontend_ok:
        typecheck_ok=run("typecheck",[npm,"run","typecheck"],FRONTEND)
        frontend_tests_ok=run("frontend-tests",[npm,"run","test:coverage"],FRONTEND)
        if (FRONTEND/"coverage").is_dir():
            shutil.copytree(FRONTEND/"coverage",report/"frontend-coverage",dirs_exist_ok=True)
        build_ok=run("frontend-build",[npm,"run","build"],FRONTEND)
        frontend_ok=typecheck_ok and frontend_tests_ok and build_ok
    else:
        for name in ("typecheck","frontend-tests","frontend-build"):
            skip(name,"Dependency installation failed")
    if args.skip_e2e:
        skip("e2e","Explicitly disabled")
    elif not backend_ok or not frontend_ok:
        skip("e2e","Backend tests or frontend checks failed")
    else:
        browser_ok=True
        if args.install_browser:
            browser_ok=run("browser-install",[npm,"exec","--","playwright","install","chromium"],FRONTEND)
        if browser_ok:
            run("e2e",[npm,"run","e2e"],FRONTEND)
            for folder in ("playwright-report","test-results"):
                if (FRONTEND/folder).is_dir():
                    shutil.copytree(FRONTEND/folder,report/folder,dirs_exist_ok=True)
        else:
            skip("e2e","Browser installation failed")
    if args.benchmark and backend_ok:
        run("benchmark",[*py,"python","scripts/benchmark.py"])
    elif args.benchmark:
        skip("benchmark","Backend verification failed")
    print("\nReports:",report,flush=True)
    for name,result in results.items():
        print(name,result["status"],flush=True)
    return int(any(r["status"] in ("failed","interrupted") for r in results.values()) or (not args.skip_e2e and results.get("e2e",{}).get("status")!="passed"))

if __name__=="__main__":
    sys.exit(main())
