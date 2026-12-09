"""Append-only research proposals, isolated from the canonical archive.

MCP has no approval tool. The local UI reviews one immutable proposal at a time.
A stable command receipt reconciles a crash between the archive and inbox commits.
"""
from contextlib import contextmanager
from datetime import date, datetime, timezone
import hashlib
import json
import sqlite3
from typing import Annotated, Literal
from urllib.parse import urlsplit
from uuid import UUID
from pydantic import Field, TypeAdapter, model_validator
from .domain import StrictModel, PersonInput, RecordInput, RelationshipInput, Command
from .storage import Archives, StoreError, encode
from .media import inspect_file, stage_asset, asset_kind

class Evidence(StrictModel):
    repository: str = Field(min_length=1,max_length=300)
    locator: str = Field(min_length=1,max_length=1000)
    url: str | None = Field(default=None,max_length=2000)
    accessed: date
    level: Literal["original","transcription","index","secondary","family_testimony"]
    observation: str = Field(min_length=1,max_length=2000)
    sha256: str | None = Field(default=None,pattern="^[a-f0-9]{64}$")

    @model_validator(mode="after")
    def check(self):
        if not all(x.strip() for x in (self.repository,self.locator,self.observation)):
            raise ValueError("Repository, locator and observed evidence are required")
        if self.accessed > date.today():
            raise ValueError("Access date is in the future")
        if self.url:
            u=urlsplit(self.url)
            if u.scheme not in ("http","https") or not u.hostname or u.username or u.password:
                raise ValueError("Only ordinary HTTP(S) source URLs, without credentials")
        return self

class NewPerson(StrictModel):
    op: Literal["add_person"]
    person: PersonInput

class NewRelation(StrictModel):
    op: Literal["add_relationship"]
    relationship: RelationshipInput

class NewRecord(StrictModel):
    op: Literal["add_record"]
    record: RecordInput

    @model_validator(mode="after")
    def check(self):
        if self.record.kind not in ("source","claim","event","story","place","custom"):
            raise ValueError("MCP accepts text records only; no files or face data")
        if self.record.asset_hash or self.record.faces:
            raise ValueError("MCP text proposal cannot attach media or face regions")
        if self.record.claim_status != "unverified":
            raise ValueError("Agent claims must start unverified")
        if self.record.kind=="claim" and not any(l.kind=="source" for l in self.record.links):
            raise ValueError("A claim must link to a source record")
        return self

class NewMedia(StrictModel):
    op: Literal["add_local_media"]
    record: RecordInput

    @model_validator(mode="after")
    def check(self):
        if self.record.kind not in ("photo","document","audio","video") or self.record.faces or self.record.people or self.record.claim_status!="unverified":
            raise ValueError("Local media proposal requires a supported media file without inferred people")
        return self

Draft=Annotated[NewPerson|NewRelation|NewRecord|NewMedia,Field(discriminator="op")]

class Proposal(StrictModel):
    id: UUID
    entity_id: UUID
    author: str = Field(min_length=1,max_length=100)
    rationale: str = Field(min_length=1,max_length=4000)
    evidence: list[Evidence] = Field(min_length=1,max_length=10)
    draft: Draft

    @model_validator(mode="after")
    def check(self):
        if self.id==self.entity_id or not self.author.strip() or not self.rationale.strip():
            raise ValueError("Use separate IDs and provide author and rationale")
        if isinstance(self.draft,NewMedia) and not any(e.sha256==self.draft.record.asset_hash for e in self.evidence):
            raise ValueError('Local media must cite its file digest')
        return self

class Decision(StrictModel):
    action: Literal["approve","reject"]
    expected_revision: int = Field(ge=0)

def payload_for(p: Proposal):
    """Persist evidence within the approved object, not only in the local inbox."""
    draft=p.draft.model_dump(mode="json")
    if draft["op"]=="add_local_media":draft["op"]="add_record"
    citations=encode([x.model_dump(mode="json",exclude={"sha256"} if x.sha256 is None else set()) for x in p.evidence])
    note="\n\n[Research proposal "+str(p.id)+"]\nAgent: "+p.author+"\nRationale: "+p.rationale+"\nEvidence: "+citations
    if draft["op"]=="add_person":
        key,value,limit="person","notes",100000
    elif draft["op"]=="add_relationship":
        key,value,limit="relationship","note",20000
    else:
        key,value,limit="record","description",100000
    combined=draft[key][value]+note
    if len(combined)>limit:
        raise StoreError("evidence_size","Evidence and notes exceed archive field limit",422)
    draft[key][value]=combined
    return {**draft,"id":str(p.entity_id),"command_id":str(p.id)}

class Inbox:
    def __init__(self,store: Archives,pid: UUID):
        self.store,self.pid=store,pid
        self.path=store.path(pid).parent/"research-inbox.sqlite"

    @contextmanager
    def db(self):
        if self.path.is_symlink():
            raise StoreError("inbox_path","Unsafe inbox path",403)
        db=sqlite3.connect(self.path,timeout=15,isolation_level=None)
        db.row_factory=sqlite3.Row
        try:
            db.execute("BEGIN IMMEDIATE")
            db.execute("""CREATE TABLE IF NOT EXISTS proposals (
                id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL UNIQUE, entity_id TEXT NOT NULL,
                payload TEXT NOT NULL, created TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'pending', applied_revision INTEGER,
                decision_revision INTEGER)""")
            db.execute('''CREATE TABLE IF NOT EXISTS staged_media (
                proposal_id TEXT PRIMARY KEY, digest TEXT NOT NULL, mime TEXT NOT NULL,
                size INTEGER NOT NULL, content BLOB NOT NULL, preview BLOB)''')
            yield db
            db.commit()
        except BaseException:
            db.rollback()
            raise
        finally:
            db.close()

    @staticmethod
    def item(row):
        return {**json.loads(row["payload"]),"created":row["created"],"status":row["status"],
                "applied_revision":row["applied_revision"]}

    def submit(self,p: Proposal,media: bytes|None=None):
        payload_for(p)
        staged=isinstance(p.draft,NewMedia)
        if staged!=(media is not None):raise StoreError('proposal_media','Use the explicit local media submission tool',422)
        if staged:
            mime,preview=inspect_file(media)
            digest=hashlib.sha256(media).hexdigest()
            if digest!=p.draft.record.asset_hash or asset_kind(mime)!=p.draft.record.kind:
                raise StoreError('proposal_media','Media digest or kind mismatch',422)
        raw=encode(p.model_dump(mode="json"))
        if len(raw.encode())>160000:
            raise StoreError("proposal_size","Proposal too large",413)
        # Ignore generated IDs/agent label for exact semantic duplicate detection.
        semantic=p.model_dump(mode="json")
        for k in ("id","entity_id","author"):
            semantic.pop(k)
        fingerprint=hashlib.sha256(encode(semantic).encode()).hexdigest()
        with self.db() as db:
            prior=db.execute("SELECT * FROM proposals WHERE id=?",(str(p.id),)).fetchone()
            if prior:
                if encode(Proposal.model_validate_json(prior["payload"]).model_dump(mode="json"))!=raw:
                    raise StoreError("proposal_reused","Proposal ID already used",409)
                return self.item(prior)
            duplicate=db.execute("SELECT * FROM proposals WHERE fingerprint=?",(fingerprint,)).fetchone()
            if duplicate:
                return self.item(duplicate)
            if db.execute("SELECT count(*) FROM proposals").fetchone()[0]>=10000:
                raise StoreError("inbox_limit","Research inbox limit reached",409)
            if staged:
                used=db.execute("SELECT coalesce(sum(size),0) FROM staged_media").fetchone()[0]
                if used+len(media)>512*1024*1024:raise StoreError("inbox_media_limit","Staged media limit 512 MiB; review pending proposals",413)
                db.execute("INSERT INTO staged_media VALUES (?,?,?,?,?,?)",(str(p.id),digest,mime,len(media),media,preview))
            db.execute("INSERT INTO proposals(id,fingerprint,entity_id,payload,created) VALUES (?,?,?,?,?)",
                       (str(p.id),fingerprint,str(p.entity_id),raw,datetime.now(timezone.utc).isoformat()))
            return self.item(db.execute("SELECT * FROM proposals WHERE id=?",(str(p.id),)).fetchone())

    def list(self,status="pending",offset=0,limit=30):
        if status not in ("pending","approved","rejected","all") or not 0<=offset<=10000 or not 1<=limit<=100:
            raise StoreError("inbox_query","Invalid inbox filter",422)
        where="" if status=="all" else " WHERE status=?"
        params=() if status=="all" else (status,)
        with self.db() as db:
            total=db.execute("SELECT count(*) FROM proposals"+where,params).fetchone()[0]
            rows=db.execute("SELECT * FROM proposals"+where+" ORDER BY created,id LIMIT ? OFFSET ?",(*params,limit,offset))
            return {"total":total,"items":[self.item(r) for r in rows]}

    def get(self,id: UUID):
        with self.db() as db:
            row=db.execute("SELECT * FROM proposals WHERE id=?",(str(id),)).fetchone()
            if row is None:
                raise StoreError("proposal_missing","Proposal not found",404)
            return self.item(row)

    def media_preview(self,id: UUID):
        with self.db() as db:
            row=db.execute("SELECT preview FROM staged_media WHERE proposal_id=?",(str(id),)).fetchone()
            if row is None or row["preview"] is None:
                raise StoreError("preview_missing","No staged image preview",404)
            return bytes(row["preview"])

    def decide(self,id: UUID,decision: Decision):
        # Serialize decisions, not independent agent research. Archive commands
        # use their own transaction/revision validation.
        with self.db() as db:
            row=db.execute("SELECT * FROM proposals WHERE id=?",(str(id),)).fetchone()
            if row is None:
                raise StoreError("proposal_missing","Proposal not found",404)
            target="approved" if decision.action=="approve" else "rejected"
            if row["status"]!="pending":
                if row["status"]==target:
                    return self.item(row)
                raise StoreError("proposal_decided","Proposal already decided",409)
            p=Proposal.model_validate_json(row["payload"])
            command=payload_for(p)
            # Receipt is authoritative even if the inbox transaction was interrupted.
            with self.store.connection(self.pid) as archive:
                receipt=archive.execute("SELECT request,revision FROM commands WHERE id=?",(str(id),)).fetchone()
            if receipt:
                actual=TypeAdapter(Command).validate_json(receipt["request"]).model_dump(mode="json")
                original_revision=actual.pop("expected_revision")
                expected=TypeAdapter(Command).validate_python({**command,"expected_revision":original_revision}).model_dump(mode="json")
                expected.pop("expected_revision")
                if actual!=expected:
                    raise StoreError("receipt_conflict","Proposal command ID collision",409)
                db.execute("UPDATE proposals SET status='approved',applied_revision=?,decision_revision=? WHERE id=?",
                           (receipt["revision"],original_revision,str(id)))
            elif decision.action=="reject":
                db.execute("UPDATE proposals SET status='rejected' WHERE id=?",(str(id),))
            else:
                cmd=TypeAdapter(Command).validate_python({**command,"expected_revision":decision.expected_revision})
                if isinstance(p.draft,NewMedia):
                    staged=db.execute("SELECT digest,content FROM staged_media WHERE proposal_id=?",(str(id),)).fetchone()
                    if staged is None or hashlib.sha256(staged["content"]).hexdigest()!=p.draft.record.asset_hash or staged["digest"]!=p.draft.record.asset_hash:
                        raise StoreError("staged_media_missing","Staged media is missing or damaged",409)
                    # Existing asset staging may leave an unreferenced blob if the command fails;
                    # it never creates a visible record. Retry is content-addressed.
                    stage_asset(self.store,self.pid,bytes(staged["content"]))
                result=self.store.apply(self.pid,cmd)
                db.execute("UPDATE proposals SET status='approved',applied_revision=?,decision_revision=? WHERE id=?",
                           (result["revision"],decision.expected_revision,str(id)))
            db.execute("DELETE FROM staged_media WHERE proposal_id=?",(str(id),))
            return self.item(db.execute("SELECT * FROM proposals WHERE id=?",(str(id),)).fetchone())
