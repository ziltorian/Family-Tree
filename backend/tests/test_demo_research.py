from uuid import UUID
from familytree.demo import create_demo
from familytree.storage import Archives
from familytree.research_inbox import Inbox,Decision

def test_demo_has_pending_evidence_and_duplicate_names(tmp_path):
    store=Archives(tmp_path)
    result=create_demo(store)
    pid=UUID(result["project_id"])
    graph=store.graph(pid)
    assert len(graph["people"])==7
    assert len(graph["relationships"])==7
    assert len([r for r in graph["records"] if r["kind"]=="claim"])==2
    inbox=Inbox(store,pid)
    proposal=UUID(result["pending_proposal"])
    assert inbox.get(proposal)["status"]=="pending"
    inbox.decide(proposal,Decision(action="approve",expected_revision=graph["revision"]))
    assert len([r for r in store.graph(pid)["records"] if r["kind"]=="claim"])==3
    assert create_demo(store)["project_id"]!=str(pid)
