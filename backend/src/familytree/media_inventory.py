"""Conservative managed-media audit and explicit offline maintenance.

No live HTTP purge. A staged upload is not necessarily abandoned. The
operator must stop the app, import workers and MCP clients before applying.
"""
import argparse
import hashlib
import json
from pathlib import Path
from uuid import UUID
from .storage import Archives,StoreError,encode

def references(db):
    active=set();deleted=set();history=set();receipts=set()
    def record(data,refs):
        if not isinstance(data,dict):raise StoreError("media_inventory","Invalid record in inventory",409)
        h=data.get("asset_hash")
        if h:refs.add(h)
    for row in db.execute("SELECT data,deleted FROM records"):
        record(json.loads(row["data"]),deleted if row["deleted"] else active)
    for row in db.execute("SELECT before_state,after_state FROM history"):
        for column in ("before_state","after_state"):
            for item in json.loads(row[column]):
                if item["table"]=="records" and item["row"] is not None:
                    record(json.loads(item["row"]["data"]),history)
    # Even receipts outside the retained undo branch protect files. This
    # intentionally over-retains previously used files rather than guessing.
    for row in db.execute("SELECT request FROM commands"):
        data=json.loads(row["request"])
        if isinstance(data.get("record"),dict):record(data["record"],receipts)
        for photo in data.get("photos",[]):record(photo,receipts)
    return active,deleted,history,receipts

def inventory(db):
    active,deleted,history,receipts=references(db)
    assets={r["hash"]:r["size"] for r in db.execute("SELECT hash,size FROM assets")}
    protected=active|deleted|history|receipts
    candidates=sorted(set(assets)-protected)
    project=dict(db.execute("SELECT id,revision FROM project").fetchone())
    def measure(hashes):
        present=set(assets)&hashes
        return {"count":len(present),"bytes":sum(assets[h] for h in present)}
    report={"revision":project["revision"],"total":measure(set(assets)),
            "active":measure(active),"deleted_only":measure(deleted-active),
            "history_only":measure(history-active-deleted),
            "receipt_only":measure(receipts-active-deleted-history),
            "candidates":measure(set(candidates)),
            "missing_referenced":len((active|deleted|history)-set(assets)),
            "plan":hashlib.sha256(encode([project,[(h,assets[h]) for h in candidates]]).encode()).hexdigest()}
    return report,candidates

def audit(store,pid):
    with store.connection(pid) as db:return inventory(db)[0]

def clean_offline(store,pid,plan,*,all_processes_stopped=False):
    if not all_processes_stopped:
        raise StoreError("maintenance_offline","Stop application, import workers and MCP before cleaning",409)
    with store.connection(pid,write=True) as db:
        report,candidates=inventory(db)
        if report["plan"]!=plan:raise StoreError("maintenance_changed","Inventory changed; obtain a new dry-run plan",409)
        if report["missing_referenced"]:raise StoreError("media_missing","Referenced files missing; repair archive before cleanup",409)
        if not candidates:return {"removed":0,"bytes":0,"backup":None}
        # Snapshot the entire archive including history before deleting any
        # candidate. The lock prevents another writer changing the inventory.
        backup=store.backup(pid)
        if backup["revision"]!=report["revision"]:
            raise StoreError("maintenance_changed","Backup revision differs from inventory",409)
        db.executemany("DELETE FROM assets WHERE hash=?",[(h,) for h in candidates])
        return {"removed":len(candidates),"bytes":report["candidates"]["bytes"],"backup":backup["filename"]}

def main():
    parser=argparse.ArgumentParser(description="Audit FamilyTree media; dry run by default. Never run cleanup alongside the app or MCP.")
    parser.add_argument("--data-dir",required=True,type=Path)
    parser.add_argument("--project",required=True,type=UUID)
    parser.add_argument("--apply",metavar="PLAN_SHA256",help="Exact plan from dry run; creates verified SQLite snapshot")
    parser.add_argument("--all-processes-stopped",action="store_true",help="Confirm browser/server/import/MCP processes are stopped")
    args=parser.parse_args()
    store=Archives(args.data_dir)
    try:
        result=clean_offline(store,args.project,args.apply,all_processes_stopped=args.all_processes_stopped) if args.apply else audit(store,args.project)
    except (StoreError,ValueError) as exc:parser.exit(1,str(exc)+"\n")
    print(json.dumps(result,ensure_ascii=False,indent=2))
    if args.apply:print("SQLite pages become reusable. Database file may not shrink; no automatic VACUUM.")

if __name__=="__main__":main()
