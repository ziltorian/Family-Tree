from concurrent.futures import ThreadPoolExecutor
from datetime import date
from uuid import UUID,uuid4
import pytest
from pydantic import TypeAdapter,ValidationError
from familytree.storage import Archives,StoreError
from familytree.domain import Command
from familytree.research_inbox import Inbox,Proposal,Decision,payload_for
from familytree.research_journal import Journal,ResearchTask,SearchAttempt,TaskState

def proposal(draft=None):
    return Proposal(id=uuid4(),entity_id=uuid4(),author="synthetic",rationale="Fictional evidence",
        evidence=[{"repository":"Synthetic archive","locator":"page 1","accessed":date.today(),
                   "level":"original","observation":"Fictional observation"}],
        draft=draft or {"op":"add_person","person":{"given_names":"Example"}})

def test_parallel_proposals_and_exact_dedup(tmp_path):
    store=Archives(tmp_path)
    pid=UUID(store.create("Synthetic")["id"])
    p=proposal()
    copies=[p.model_copy(update={"id":uuid4(),"entity_id":uuid4(),"author":str(i)}) for i in range(8)]
    with ThreadPoolExecutor(max_workers=4) as workers:
        results=list(workers.map(lambda item:Inbox(store,pid).submit(item),copies))
    assert len({r["id"] for r in results})==1
    assert len({r["entity_id"] for r in results})==1
    assert Inbox(store,pid).list()["total"]==1
    assert store.graph(pid)["revision"]==0

def test_proposal_dependency_and_rejection(tmp_path):
    store=Archives(tmp_path)
    pid=UUID(store.create("Synthetic")["id"])
    inbox=Inbox(store,pid)
    person=proposal()
    source=proposal({"op":"add_record","record":{"kind":"source","title":"Synthetic register"}})
    claim=proposal({"op":"add_record","record":{"kind":"claim","title":"1900","claim_key":"birth year",
        "people":[str(person.entity_id)],"links":[{"target_id":str(source.entity_id),"kind":"source"}]}})
    for p in (person,source,claim):
        inbox.submit(p)
    with pytest.raises(StoreError):
        inbox.decide(claim.id,Decision(action="approve",expected_revision=0))
    assert inbox.get(claim.id)["status"]=="pending"
    assert store.graph(pid)["revision"]==0
    inbox.decide(person.id,Decision(action="approve",expected_revision=0))
    inbox.decide(source.id,Decision(action="approve",expected_revision=1))
    inbox.decide(claim.id,Decision(action="approve",expected_revision=2))
    g=store.graph(pid)
    assert g["revision"]==3
    assert next(r for r in g["records"] if r["kind"]=="claim")["claim_status"]=="unverified"
    rejected=proposal({"op":"add_person","person":{"given_names":"Rejected candidate"}})
    inbox.submit(rejected)
    inbox.decide(rejected.id,Decision(action="reject",expected_revision=3))
    with pytest.raises(StoreError):
        inbox.decide(rejected.id,Decision(action="approve",expected_revision=3))
    assert store.graph(pid)["revision"]==3
    assert len(store.graph(pid)["people"])==1

def test_reconcile_receipt_after_inbox_commit_interruption(tmp_path):
    store=Archives(tmp_path)
    pid=UUID(store.create("Synthetic")["id"])
    inbox=Inbox(store,pid)
    p=proposal()
    inbox.submit(p)
    # Simulate only the canonical transaction succeeding before a process interruption.
    cmd=TypeAdapter(Command).validate_python({**payload_for(p),"expected_revision":0})
    store.apply(pid,cmd)
    assert inbox.get(p.id)["status"]=="pending"
    result=Inbox(Archives(tmp_path),pid).decide(p.id,Decision(action="approve",expected_revision=1))
    assert result["status"]=="approved" and result["applied_revision"]==1
    assert len(store.graph(pid)["people"])==1
    assert store.graph(pid)["revision"]==1

@pytest.mark.parametrize("draft",[
    {"op":"delete_person","id":str(uuid4())},
    {"op":"update_person","person":{}},
    {"op":"add_record","record":{"kind":"claim","title":"Unsourced","people":[str(uuid4())],"claim_key":"birth"}},
    {"op":"add_record","record":{"kind":"source","title":"Wrong status","claim_status":"supported"}},
])
def test_disallowed_agent_drafts(draft):
    with pytest.raises(ValidationError):
        proposal(draft)

def test_journal_reference_validation(tmp_path):
    store=Archives(tmp_path)
    pid=UUID(store.create("Synthetic")["id"])
    journal=Journal(Inbox(store,pid))
    with pytest.raises(StoreError):
        journal.create(ResearchTask(id=uuid4(),title="Missing",scope="Synthetic",person_ids=[uuid4()]))
    task=ResearchTask(id=uuid4(),title="Search",scope="Synthetic")
    journal.create(task)
    attempt=SearchAttempt(id=uuid4(),task_id=task.id,author="test",repository="Archive",
                          locator_or_query="Page 1",searched_on=date.today(),result="found",
                          note="Fictional",proposal_ids=[uuid4()])
    with pytest.raises(StoreError):
        journal.log(attempt)
    assert journal.attempts(task.id)["total"]==0
    assert store.graph(pid)["revision"]==0
