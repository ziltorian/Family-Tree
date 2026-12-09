"""Local durable research plans and search attempts. No network or scheduler."""
from datetime import date,datetime,timezone
from typing import Literal
from uuid import UUID
import json
from pydantic import Field,model_validator
from .domain import StrictModel
from .storage import StoreError,encode
from .research_inbox import Inbox

class ResearchTask(StrictModel):
    id: UUID
    title: str = Field(min_length=1,max_length=300)
    scope: str = Field(min_length=1,max_length=4000)
    person_ids: list[UUID] = Field(default_factory=list,max_length=50)
    assigned_role: str = Field(default="",max_length=100)

    @model_validator(mode="after")
    def check(self):
        if not self.title.strip() or not self.scope.strip() or len(set(self.person_ids))!=len(self.person_ids):
            raise ValueError("Task requires title and scope, without duplicate person IDs")
        return self

class SearchAttempt(StrictModel):
    id: UUID
    task_id: UUID
    author: str = Field(min_length=1,max_length=100)
    repository: str = Field(min_length=1,max_length=300)
    locator_or_query: str = Field(min_length=1,max_length=2000)
    searched_on: date
    result: Literal["found","not_found","blocked","inconclusive"]
    note: str = Field(min_length=1,max_length=4000)
    proposal_ids: list[UUID] = Field(default_factory=list,max_length=50)

    @model_validator(mode="after")
    def check(self):
        if self.searched_on>date.today() or not all(v.strip() for v in (self.author,self.repository,self.locator_or_query,self.note)):
            raise ValueError("Search attempt requires actual date, source, query and outcome")
        return self

class TaskState(StrictModel):
    expected_revision: int = Field(ge=0)
    state: Literal["planned","in_progress","completed","blocked"]
    note: str = Field(default="",max_length=2000)

class Journal:
    def __init__(self,inbox: Inbox):
        self.inbox=inbox

    @staticmethod
    def schema(db):
        db.execute("""CREATE TABLE IF NOT EXISTS research_tasks (
            id TEXT PRIMARY KEY,payload TEXT NOT NULL,created TEXT NOT NULL,
            state TEXT NOT NULL DEFAULT 'planned',revision INTEGER NOT NULL DEFAULT 0,
            state_note TEXT NOT NULL DEFAULT '')""")
        db.execute("""CREATE TABLE IF NOT EXISTS search_attempts (
            id TEXT PRIMARY KEY,task_id TEXT NOT NULL,payload TEXT NOT NULL,
            created TEXT NOT NULL)""")
        db.execute("CREATE INDEX IF NOT EXISTS attempts_task ON search_attempts(task_id,created)")

    @staticmethod
    def task(row):
        return {**json.loads(row["payload"]),"created":row["created"],"state":row["state"],
                "revision":row["revision"],"state_note":row["state_note"]}

    @staticmethod
    def attempt(row):
        return {**json.loads(row["payload"]),"created":row["created"]}

    @staticmethod
    def now():
        return datetime.now(timezone.utc).isoformat()

    def create(self,task: ResearchTask):
        with self.inbox.store.connection(self.inbox.pid) as archive:
            for pid in task.person_ids:
                if archive.execute("SELECT 1 FROM people WHERE id=? AND deleted=0",(str(pid),)).fetchone() is None:
                    raise StoreError("person_missing","Task references an unknown active person",422)
        raw=encode(task.model_dump(mode="json"))
        with self.inbox.db() as db:
            self.schema(db)
            old=db.execute("SELECT * FROM research_tasks WHERE id=?",(str(task.id),)).fetchone()
            if old:
                if old["payload"]!=raw:
                    raise StoreError("task_reused","Task ID already used",409)
                return self.task(old)
            if db.execute("SELECT count(*) FROM research_tasks").fetchone()[0]>=5000:
                raise StoreError("journal_limit","Task limit reached",409)
            db.execute("INSERT INTO research_tasks(id,payload,created) VALUES (?,?,?)",(str(task.id),raw,self.now()))
            return self.task(db.execute("SELECT * FROM research_tasks WHERE id=?",(str(task.id),)).fetchone())

    def tasks(self,state="all",offset=0,limit=30):
        if state not in ("all","planned","in_progress","completed","blocked") or not 0<=offset<=5000 or not 1<=limit<=100:
            raise StoreError("journal_query","Invalid task filter",422)
        where="" if state=="all" else " WHERE state=?"
        params=() if state=="all" else (state,)
        with self.inbox.db() as db:
            self.schema(db)
            total=db.execute("SELECT count(*) FROM research_tasks"+where,params).fetchone()[0]
            rows=db.execute("SELECT * FROM research_tasks"+where+" ORDER BY created,id LIMIT ? OFFSET ?",(*params,limit,offset))
            return {"total":total,"items":[self.task(r) for r in rows]}

    def set_state(self,task_id: UUID,state: TaskState):
        with self.inbox.db() as db:
            self.schema(db)
            row=db.execute("SELECT * FROM research_tasks WHERE id=?",(str(task_id),)).fetchone()
            if not row:
                raise StoreError("task_missing","Task not found",404)
            if row["revision"]!=state.expected_revision:
                raise StoreError("task_conflict","Task changed; reread before updating",409)
            db.execute("UPDATE research_tasks SET state=?,state_note=?,revision=revision+1 WHERE id=?",
                       (state.state,state.note,str(task_id)))
            return self.task(db.execute("SELECT * FROM research_tasks WHERE id=?",(str(task_id),)).fetchone())

    def log(self,attempt: SearchAttempt):
        raw=encode(attempt.model_dump(mode="json"))
        with self.inbox.db() as db:
            self.schema(db)
            old=db.execute("SELECT * FROM search_attempts WHERE id=?",(str(attempt.id),)).fetchone()
            if old:
                if old["payload"]!=raw:
                    raise StoreError("attempt_reused","Search attempt ID already used",409)
                return self.attempt(old)
            if not db.execute("SELECT 1 FROM research_tasks WHERE id=?",(str(attempt.task_id),)).fetchone():
                raise StoreError("task_missing","Task not found",404)
            for p in attempt.proposal_ids:
                if not db.execute("SELECT 1 FROM proposals WHERE id=?",(str(p),)).fetchone():
                    raise StoreError("proposal_missing","Search attempt references unknown proposal",422)
            if db.execute("SELECT count(*) FROM search_attempts").fetchone()[0]>=50000:
                raise StoreError("journal_limit","Attempt limit reached",409)
            db.execute("INSERT INTO search_attempts VALUES (?,?,?,?)",(str(attempt.id),str(attempt.task_id),raw,self.now()))
            return self.attempt(db.execute("SELECT * FROM search_attempts WHERE id=?",(str(attempt.id),)).fetchone())

    def attempts(self,task_id: UUID,offset=0,limit=30):
        if not 0<=offset<=50000 or not 1<=limit<=100:
            raise StoreError("journal_query","Invalid pagination",422)
        with self.inbox.db() as db:
            self.schema(db)
            if not db.execute("SELECT 1 FROM research_tasks WHERE id=?",(str(task_id),)).fetchone():
                raise StoreError("task_missing","Task not found",404)
            total=db.execute("SELECT count(*) FROM search_attempts WHERE task_id=?",(str(task_id),)).fetchone()[0]
            rows=db.execute("SELECT * FROM search_attempts WHERE task_id=? ORDER BY created,id LIMIT ? OFFSET ?",(str(task_id),limit,offset))
            return {"total":total,"items":[self.attempt(r) for r in rows]}
