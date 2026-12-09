from datetime import date
from uuid import UUID,uuid4
import pytest
from familytree.storage import Archives,StoreError
from familytree.research_inbox import Inbox
from familytree.research_journal import Journal,ResearchTask,SearchAttempt,TaskState

def test_journal_is_durable_and_nonmutating(tmp_path):
    store=Archives(tmp_path)
    pid=UUID(store.create("Synthetic")["id"])
    journal=Journal(Inbox(store,pid))
    task=ResearchTask(id=uuid4(),title="Synthetic research",scope="Fictional register 1900")
    assert journal.create(task)["revision"]==0
    assert journal.create(task)["state"]=="planned"
    journal.set_state(task.id,TaskState(expected_revision=0,state="in_progress"))
    with pytest.raises(StoreError):
        journal.set_state(task.id,TaskState(expected_revision=0,state="completed"))
    attempt=SearchAttempt(id=uuid4(),task_id=task.id,author="test",repository="Synthetic archive",locator_or_query="Fictional volume",searched_on=date.today(),result="not_found",note="No record in inspected pages.")
    assert journal.log(attempt)==journal.log(attempt)
    journal=Journal(Inbox(Archives(tmp_path),pid))
    assert journal.attempts(task.id)["total"]==1
    assert journal.tasks("in_progress")["total"]==1
    assert store.graph(pid)["revision"]==0
