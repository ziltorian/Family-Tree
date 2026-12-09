from datetime import date
from uuid import UUID,uuid4
import pytest
from familytree.storage import Archives,StoreError
from familytree.research_inbox import Inbox,Proposal,Decision

def test_staged_evidence_and_approval(tmp_path):
    store=Archives(tmp_path)
    pid=UUID(store.create("Synthetic")["id"])
    inbox=Inbox(store,pid)
    p=Proposal(id=uuid4(),entity_id=uuid4(),author="synthetic",rationale="Test only",
        evidence=[{"repository":"Synthetic register","locator":"page 2","accessed":date.today(),"level":"original","observation":"Fictional person"}],
        draft={"op":"add_person","person":{"given_names":"Example"}})
    assert inbox.submit(p)["status"]=="pending"
    assert inbox.submit(p)["id"]==str(p.id)
    assert store.graph(pid)["people"]==[]
    with pytest.raises(StoreError):
        inbox.decide(p.id,Decision(action="approve",expected_revision=5))
    assert inbox.get(p.id)["status"]=="pending"
    result=inbox.decide(p.id,Decision(action="approve",expected_revision=0))
    assert result["status"]=="approved"
    assert inbox.decide(p.id,Decision(action="approve",expected_revision=0))==result
    g=store.graph(pid)
    assert g["revision"]==1 and len(g["people"])==1
    assert "Synthetic register" in g["people"][0]["notes"]
    assert inbox.list("approved")["total"]==1
