"""Synthetic API and persistence benchmark; never opens real family archives."""
import argparse
import json
import platform
import statistics
import tempfile
import time
from pathlib import Path
from uuid import uuid4
from fastapi.testclient import TestClient
from familytree.api import create_app

def connect(root):
    client=TestClient(create_app(root),base_url="http://localhost")
    client.headers["x-familytree-session"]=client.get("/api/v1/session").json()["token"]
    return client

def ms(start):
    return (time.perf_counter()-start)*1000

def summary(values):
    if not values:
        return {}
    values=sorted(values)
    return {"count":len(values),"median_ms":round(statistics.median(values),2),
            "p95_ms":round(values[min(len(values)-1,max(0,(95*len(values)+99)//100-1))],2),
            "max_ms":round(values[-1],2)}

def benchmark(people,edges):
    with tempfile.TemporaryDirectory(prefix="familytree-benchmark-") as folder:
        root=Path(folder)
        timings={"person":[],"relation":[],"graph":[]}
        ids=[str(uuid4()) for _ in range(people)]
        with connect(root) as c:
            pid=c.post("/api/v1/projects",json={"name":"Synthetic benchmark"}).json()["id"]
            url=f"/api/v1/projects/{pid}"
            revision=0
            def command(op,category,**payload):
                nonlocal revision
                start=time.perf_counter()
                result=c.post(url+"/commands",json={"op":op,"expected_revision":revision,"command_id":str(uuid4()),**payload})
                timings[category].append(ms(start))
                if result.status_code!=200:
                    raise RuntimeError(result.status_code,result.json())
                revision=result.json()["revision"]
            for i,person in enumerate(ids):
                command("add_person","person",id=person,person={"given_names":f"Person {i}","family_name":"Synthetic"},
                        position={"id":person,"x":(i%25)*250,"y":(i//25)*160})
            pairs=0
            # Only forward edges: a synthetic DAG with no false genealogy cycles.
            for gap in range(1,people):
                if pairs>=edges:
                    break
                for i in range(people-gap):
                    if pairs>=edges:
                        break
                    command("add_relationship","relation",id=str(uuid4()),
                            relationship={"from_id":ids[i],"to_id":ids[i+gap],"kind":"parent"})
                    pairs+=1
            for _ in range(20):
                start=time.perf_counter()
                response=c.get(url+"/graph")
                timings["graph"].append(ms(start))
                response.raise_for_status()
            payload=response.json()
            assert len(payload["people"])==people and len(payload["relationships"])==pairs
            payload_bytes=len(response.content)
        start=time.perf_counter()
        with connect(root) as c:
            restored=c.get(url+"/graph").json()
        reopen=ms(start)
        assert restored==payload
        return {"platform":platform.platform(),"python":platform.python_version(),
                "people":people,"relationships":pairs,"revision":revision,
                "api_timings":{name:summary(values) for name,values in timings.items()},
                "graph_response_bytes":payload_bytes,"reopen_app_and_read_ms":round(reopen,2),
                "verified_counts_and_app_reopen":True,
                "limitations":"In-process ASGI timings and application recreation, not real browser FPS or a process crash."}

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--people",type=int,default=500)
    parser.add_argument("--edges",type=int,default=1000)
    args=parser.parse_args()
    if not 1<=args.people<=5000 or not 0<=args.edges<=min(20000,args.people*(args.people-1)//2):
        parser.error("Invalid synthetic graph size")
    print(json.dumps(benchmark(args.people,args.edges),indent=2,ensure_ascii=False))

if __name__=="__main__":
    main()
