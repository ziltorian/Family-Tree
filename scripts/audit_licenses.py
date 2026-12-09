"""Inventory installed Python/npm dependencies and collect original legal notices.

Use in the target Python environment after npm ci. No network or personal data.
Report unresolved metadata rather than guessing. A report is not legal clearance.
"""
import argparse
from collections import Counter
import importlib.metadata as metadata
import json
from pathlib import Path
import re
import shutil

ROOT = Path(__file__).resolve().parents[1]
NOTICE = re.compile(r"^(?:licen[cs]es?|copying|copyright|notice|third[-_ ]?party|authors|attribution)(?:[._ -]|$)", re.I)
SAFE = re.compile(r"[^a-zA-Z0-9_.-]+")

def safe(value):
    return SAFE.sub("_", str(value))[:150] or "_"

def copy_notices(paths, destination):
    copied = []
    for path in sorted(set(paths), key=str):
        if not path.is_file() or path.is_symlink():
            continue
        if path.stat().st_size > 8 * 1024 * 1024:
            continue
        destination.mkdir(parents=True, exist_ok=True)
        target = destination / (str(len(copied)+1)+"-"+safe(path.name))
        shutil.copyfile(path, target)
        copied.append(target.name)
    return copied

def python_packages(out):
    rows = []
    for dist in sorted(metadata.distributions(), key=lambda d:(d.metadata.get("Name") or "").casefold()):
        name = dist.metadata.get("Name") or "UNKNOWN"
        if name.casefold() == "familytree":
            continue
        classifiers = [x for x in dist.metadata.get_all("Classifier", []) if x.startswith("License ::")]
        expr = dist.metadata.get("License-Expression")
        legacy = dist.metadata.get("License")
        declared = expr or legacy or "; ".join(classifiers) or "UNKNOWN"
        files = [Path(dist.locate_file(p)) for p in (dist.files or []) if
                 NOTICE.match(p.name) or ("licenses" in p.parts and not p.name.endswith(".pyc"))]
        notices = copy_notices(files, out / "python" / safe(name+"-"+dist.version))
        rows.append({"ecosystem":"python","name":name,"version":dist.version,"license":declared,
                     "classifiers":classifiers,"notices":notices,"review":not expr or not notices})
    return rows

def npm_packages(out):
    lock = json.loads((ROOT/"frontend/package-lock.json").read_text(encoding="utf-8"))
    rows = []
    for location, item in sorted(lock["packages"].items()):
        if not location:
            continue
        folder = ROOT/"frontend"/location
        if not folder.resolve().is_relative_to((ROOT/"frontend/node_modules").resolve()):
            raise ValueError("Unexpected npm lock path")
        name = location.rsplit("node_modules/",1)[-1]
        installed = (folder/"package.json").is_file()
        declared = item.get("license") or "UNKNOWN"
        notices = []
        if installed:
            package = json.loads((folder/"package.json").read_text(encoding="utf-8"))
            actual = package.get("license")
            if actual and actual != declared:
                declared = {"lock":declared,"installed":actual}
            candidates = [p for p in folder.iterdir() if NOTICE.match(p.name)]
            for directory in list(candidates):
                if directory.is_dir() and not directory.is_symlink():
                    candidates.extend(p for p in directory.rglob("*") if p.is_file())
            notices = copy_notices(candidates, out/"npm"/safe(location+"-"+str(item.get("version",""))))
        rows.append({"ecosystem":"npm","name":name,"location":location,"version":item.get("version"),
                     "license":declared,"dev":bool(item.get("dev")),"installed":installed,
                     "notices":notices,"review":declared=="UNKNOWN" or isinstance(declared,dict) or (installed and not notices) or (not installed and not item.get("optional"))})
    return rows

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output",type=Path,required=True)
    args = parser.parse_args()
    out = args.output.resolve()
    if out.exists():
        parser.error("Choose a new output directory")
    out.mkdir(parents=True)
    rows = python_packages(out)+npm_packages(out)
    (out/"inventory.json").write_text(json.dumps(rows,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    review = [f"{r['ecosystem']}: {r['name']} {r['version']}" for r in rows if r["review"]]
    report = {"entries":dict(Counter(r["ecosystem"] for r in rows)),"review_count":len(review),"review":review}
    (out/"review.json").write_text(json.dumps(report,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    print(json.dumps(report,ensure_ascii=True))
    print("Inventory only; native binary and complete license review required before distribution.")

if __name__=="__main__":
    main()
