"""Conservative GEDCOM 7 export and UTF-8 GEDCOM 5.5.1/7 subset import.

Source: https://gedcom.io/specifications/FamilySearchGEDCOMv7.html
Unsupported structures are retained in the original import, not silently invented.
"""
from collections import defaultdict
from dataclasses import dataclass, field
from calendar import monthrange
from datetime import date
import hashlib
import json
import re
import tempfile
from pathlib import Path
from uuid import UUID, uuid4
from .domain import PersonInput
from .storage import Archives, StoreError, encode

MAX_GEDCOM=20*1024*1024
MAX_LINES=400_000
MONTHS="JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split()
LINE=re.compile(r"^(\d{1,2}) (?:(@[^@\s]+@) )?([A-Z0-9_]+)(?: (.*))?$")
def invalid(message):
    return StoreError("gedcom_invalid",message,422)

@dataclass
class Element:
    tag:str
    value:str=""
    xref:str|None=None
    children:list["Element"]=field(default_factory=list)
    def all(self,tag):
        return [n for n in self.children if n.tag==tag]
    def first(self,tag):
        return next((n for n in self.children if n.tag==tag),None)
    def text(self):
        value=self.value
        for child in self.children:
            if child.tag=="CONT":
                value+="\n"+child.value
            elif child.tag=="CONC":
                value+=child.value
        return value[1:] if value.startswith("@@") else value

def parse(raw):
    if not raw or len(raw)>MAX_GEDCOM:
        raise StoreError("gedcom_size","GEDCOM file exceeds 20 MiB",413)
    try:
        text=raw.decode("utf-8-sig")
    except UnicodeError as exc:
        raise invalid("Only UTF-8 GEDCOM is supported") from exc
    roots,stack=[],[]
    for i,line in enumerate(text.splitlines()):
        if i>=MAX_LINES:
            raise StoreError("gedcom_size","Too many GEDCOM lines",413)
        if not line.strip():
            continue
        match=LINE.fullmatch(line)
        if match is None:
            raise invalid(f"Malformed line {i+1}")
        level,xref,tag,value=match.groups()
        level=int(level)
        if level>32 or level>len(stack) or (xref and level!=0):
            raise invalid(f"Invalid hierarchy on line {i+1}")
        node=Element(tag,value or "",xref)
        stack=stack[:level]
        if level:
            stack[-1].children.append(node)
        else:
            roots.append(node)
        stack.append(node)
    if not roots or roots[0].tag!="HEAD" or roots[-1].tag!="TRLR":
        raise invalid("Missing HEAD or TRLR")
    head=roots[0].first("GEDC")
    version=head.first("VERS").value if head and head.first("VERS") else ""
    if not (version.startswith("5.5") or version.startswith("7.")):
        raise invalid("Only GEDCOM 5.5.x and 7.x are supported")
    xrefs=[r.xref for r in roots if r.xref]
    if len(set(xrefs))!=len(xrefs):
        raise invalid("Duplicate cross-reference ID")
    return roots,version

def exact_date(text):
    parts=text.split()
    if len(parts)==3 and parts[1] in MONTHS:
        try:
            return date(int(parts[2]),MONTHS.index(parts[1])+1,int(parts[0])).isoformat()
        except ValueError:
            return None
    return None

def calendar_period(text):
    if re.fullmatch(r"\d{4}",text) and int(text)>0:
        return text+"-01-01",text+"-12-31"
    match=re.fullmatch(r"("+"|".join(MONTHS)+r") (\d{4})",text)
    if match and int(match[2])>0:
        y=int(match[2]);m=MONTHS.index(match[1])+1
        return f"{y:04}-{m:02}-01",f"{y:04}-{m:02}-{monthrange(y,m)[1]:02}"
    return exact_date(text),None

def convert_date(node):
    if node is None:
        return None
    text=node.text().strip()[:300]
    phrase=node.first("PHRASE")
    phrase_text=phrase.text().strip()[:300] if phrase else ""
    base=text.upper()
    original=phrase_text or text
    if not base:
        return {"precision":"about","original_text":original} if original else {"precision":"unknown"}
    iso=exact_date(base)
    if iso:
        return {"precision":"exact","start":iso,"original_text":original}
    if re.fullmatch(r"\d{4}",base):
        start,end=calendar_period(base)
        return {"precision":"year","original_text":original,"start":start,"end":end}
    if re.fullmatch(r"(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC) \d{4}",base):
        month,year=base.split()
        start,end=calendar_period(base)
        return {"precision":"month","original_text":phrase_text or f"{year}-{MONTHS.index(month)+1:02}","start":start,"end":end}
    for prefix,precision in (("ABT ","about"),("CAL ","about"),("EST ","about"),("BEF ","before"),("AFT ","after")):
        if base.startswith(prefix):
            start,end=calendar_period(base[len(prefix):])
            return {"precision":precision,"original_text":original,"start":start,"end":end}
    match=re.fullmatch(r"BET (.+) AND (.+)",base)
    if match:
        start,end=(exact_date(t) for t in match.groups())
        if start and end and start<=end:
            return {"precision":"range","start":start,"end":end,"original_text":original}
    # Do not invent a Gregorian exact date for unsupported calendars or date periods.
    return {"precision":"about","original_text":original}

def parse_import(raw):
    roots,version=parse(raw)
    warning_count=0
    warnings=[]
    def warn(message):
        nonlocal warning_count
        warning_count+=1
        if len(warnings)<100:
            warnings.append(message)
    individual=[r for r in roots if r.tag=="INDI" and r.xref]
    families=[r for r in roots if r.tag=="FAM"]
    if len(individual)>10000 or len(families)>50000:
        raise StoreError("gedcom_size","Too many individuals/families",413)
    ids={r.xref:str(uuid4()) for r in individual}
    people=[]
    pedigrees={}
    for r in individual:
        name=r.first("NAME")
        full=name.text() if name else ""
        given,surname=full,""
        if "/" in full:
            parts=full.split("/")
            given,surname=parts[0].strip(),parts[1].strip()
        if name and name.first("GIVN"):
            given=name.first("GIVN").text()
        if name and name.first("SURN"):
            surname=name.first("SURN").text()
        birth=r.first("BIRT")
        death=r.first("DEAT")
        fields=[]
        sex=r.first("SEX")
        if sex:
            fields.append({"label":"GEDCOM SEX","value":sex.text()[:20000]})
        for tag,label in (("OCCU","Занятие"),("RESI","Место жительства")):
            for item in r.all(tag):
                if len(fields)<200:
                    fields.append({"label":label,"value":item.text()[:20000]})
        notes="\n".join(n.text() for n in r.all("NOTE") if not n.value.startswith("@") or n.value.startswith("@@"))[:100000]
        person=PersonInput.model_validate({
            "given_names":given[:300],"family_name":surname[:300],
            "aliases":[n.text()[:300] for n in r.all("NAME")[1:101]],
            "life_status":"deceased" if death and death.value.upper()!="N" else "unknown",
            "birth":convert_date(birth.first("DATE") if birth else None),
            "death":convert_date(death.first("DATE") if death else None),
            "notes":notes,"fields":fields,
        })
        people.append((ids[r.xref],encode(person.model_dump(mode="json"))))
        for fc in r.all("FAMC"):
            ped=fc.first("PEDI")
            if ped:
                pedigrees[(r.xref,fc.value)]={"BIRTH":"biological","ADOPTED":"adoptive"}.get(ped.value.upper(),"unspecified")
        if any(n.tag not in {"NAME","BIRT","DEAT","FAMC","FAMS","NOTE","SEX","OCCU","RESI"} for n in r.children):
            warn("Individual has additional structures retained only in original")
    relations=[]
    seen=set()
    descendants=defaultdict(set)
    def reaches(start,end):
        stack=[start];visited=set()
        while stack:
            current=stack.pop()
            if current==end:
                return True
            if current not in visited:
                visited.add(current)
                stack.extend(descendants[current]-visited)
        return False
    def add(a,b,kind,subtype):
        if a not in ids or b not in ids or a==b:
            warn("Missing or invalid family member")
            return
        a,b=ids[a],ids[b]
        if kind=="partner":
            a,b=sorted((a,b))
        key=(a,b,kind,subtype)
        if key in seen:
            return
        if kind=="parent":
            if reaches(b,a):
                warn("Ancestry cycle omitted; original retained")
                return
            descendants[a].add(b)
        seen.add(key)
        if len(relations)>=50000:
            raise StoreError("gedcom_size","Too many relationships",413)
        relations.append((str(uuid4()),a,b,kind,subtype,""))
    for f in families:
        parents=list(dict.fromkeys(n.value for tag in ("HUSB","WIFE") for n in f.all(tag)))
        if len(parents)>2:
            warn("Family has more than two partner slots")
        if len(parents)==2:
            add(*parents,"partner","married" if f.first("MARR") else "unspecified")
        for child in f.all("CHIL"):
            for parent in parents:
                add(parent,child.value,"parent",pedigrees.get((child.value,f.xref),"unspecified"))
        if any(n.tag not in {"HUSB","WIFE","CHIL","MARR"} for n in f.children):
            warn("Additional family structures retained only in original")
    other=sum(r.tag not in ("HEAD","TRLR","INDI","FAM") for r in roots)
    if other:
        warn(f"{other} additional top-level records retained only in original")
    report={"version":version,"sha256":hashlib.sha256(raw).hexdigest(),"people":len(people),
            "relationships":len(relations),"warnings":warnings,"warning_count":warning_count,
            "original_preserved":True,"limitations":"Only basic people, dates, notes and parent/partner relations are mapped; other GEDCOM structures remain in the source."}
    return report,people,relations

def preview_gedcom(raw):
    return parse_import(raw)[0]

def import_gedcom(store,raw,expected_hash,name):
    report,people,relations=parse_import(raw)
    if report["sha256"]!=expected_hash:
        raise StoreError("import_changed","File differs from preview",409)
    name=name.strip()
    if not name or len(name)>200:
        raise invalid("Invalid project name")
    with tempfile.TemporaryDirectory(prefix=".gedcom-",dir=store.root) as folder:
        staged=Archives(Path(folder))
        project=staged.create(name)
        pid=UUID(project["id"])
        with staged.connection(pid,write=True) as db:
            db.executemany("INSERT INTO people(id,data) VALUES (?,?)",people)
            db.executemany("INSERT INTO relationships VALUES (?,?,?,?,?,?)",relations)
            db.executemany("INSERT INTO positions VALUES (?,?,?)",[(p[0],(i%10)*250,(i//10)*140) for i,p in enumerate(people)])
            db.execute("CREATE TABLE gedcom_source (content BLOB NOT NULL, report TEXT NOT NULL)")
            db.execute("INSERT INTO gedcom_source VALUES (?,?)",(raw,encode(report)))
            db.execute("UPDATE project SET revision=1")
        (staged.root/str(pid)).rename(store.root/str(pid))
    return {"project":{**project,"revision":1},"report":report}

def source_gedcom(store,pid):
    with store.connection(pid) as db:
        if not db.execute("SELECT 1 FROM sqlite_master WHERE name='gedcom_source' AND type='table'").fetchone():
            raise StoreError("source_missing","No GEDCOM source",404)
        row=db.execute("SELECT content FROM gedcom_source").fetchone()
        return bytes(row[0])

def export_date(d):
    if not d:
        return "", ""
    def fmt(value):
        day=date.fromisoformat(value)
        return f"{day.day} {MONTHS[day.month-1]} {day.year}"
    start,end=d.get("start"),d.get("end")
    precision,text=d["precision"],d.get("original_text","")
    if precision=="exact" and start:
        return fmt(start),text
    if precision=="range" and start and end:
        return f"BET {fmt(start)} AND {fmt(end)}",text
    # Legacy partial dates can carry noncanonical bounds. Export a real
    # interval instead of silently dropping its second year/month.
    if start and end and precision in ("year","month"):
        width=4 if precision=="year" else 7
        if start[:width]!=end[:width]:
            return f"BET {fmt(start)} AND {fmt(end)}",text
    if precision=="year":
        y=(start or end or "")[:4] or text.strip()
        if re.fullmatch(r"\d{4}",y) and int(y)>0:
            return y,text if text.strip()!=y else ""
    if precision=="month":
        ym=(start or end or "")[:7] or text.strip()
        if re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])",ym):
            y,m=ym.split("-")
            return MONTHS[int(m)-1]+" "+y,text if text.strip()!=ym else ""
    if precision in ("before","after") and not start and end:
        return ("BEF" if precision=="before" else "AFT")+" "+fmt(end),text
    if precision in ("about","before","after") and start:
        prefix={"about":"ABT","before":"BEF","after":"AFT"}[precision]
        if start.endswith("-01-01") and end==start[:4]+"-12-31":
            anchor=start[:4]
        elif start.endswith("-01") and end==calendar_period(MONTHS[int(start[5:7])-1]+" "+start[:4])[1]:
            anchor=MONTHS[int(start[5:7])-1]+" "+start[:4]
        else:
            anchor=fmt(start)
        return prefix+" "+anchor,text
    return "",text

def export_gedcom(store,pid,hide_names=False):
    graph=store.graph(pid)
    people=graph["people"]
    ids={p["id"]:f"@I{i}@" for i,p in enumerate(people,1)}
    families=[]
    fams=defaultdict(list)
    famc=defaultdict(list)
    # A parent relation gets its own single-parent FAM; never invent a partnership.
    for r in graph["relationships"]:
        a,b=r["from_id"],r["to_id"]
        fid=f"@F{len(families)+1}@"
        if r["kind"]=="parent":
            families.append((fid,a,None,b,r["subtype"]))
            fams[a].append(fid)
            famc[b].append((fid,{"biological":"BIRTH","adoptive":"ADOPTED"}.get(r["subtype"])))
        else:
            families.append((fid,a,b,None,r["subtype"]))
            fams[a].append(fid);fams[b].append(fid)
    lines=["0 HEAD","1 GEDC","2 VERS 7.0","1 SOUR FamilyTree"]
    def safe(value):
        value=str(value).replace("\x00","").replace("\r"," ").replace("\n"," ")
        return "@"+value if value.startswith("@") else value
    def emit(level,tag,value):
        text=str(value).replace("\r\n","\n").replace("\r","\n").replace("\x00","")
        parts=text.split("\n")
        lines.append(f"{level} {tag}"+(" "+safe(parts[0]) if parts[0] else ""))
        for part in parts[1:]:
            lines.append(f"{level+1} CONT"+(" "+safe(part) if part else ""))
    for i,p in enumerate(people,1):
        pid=p["id"]
        lines.append(f"0 {ids[pid]} INDI")
        if hide_names:
            emit(1,"NAME",f"Person {i}")
        else:
            given=" ".join(filter(None,[p["given_names"],p.get("patronymic","")])).replace("/"," ")
            surname=p["family_name"].replace("/"," ")
            emit(1,"NAME",f"{given} /{surname}/".strip())
            if given: emit(2,"GIVN",given)
            if surname: emit(2,"SURN",surname)
            for alias in p["aliases"]:
                emit(1,"NAME",alias.replace("/"," "))
            for variant in p.get("name_history",[]):
                given_alt=" ".join(filter(None,[variant["given_names"],variant["patronymic"]])).replace("/"," ")
                emit(1,"NAME",(given_alt+" /"+variant["family_name"].replace("/"," ")+"/").strip())
            if p.get("birth_family_name") and p["birth_family_name"]!=p["family_name"]:
                emit(1,"NAME",f"{given} /{p['birth_family_name'].replace(chr(47),' ')}/".strip())
            if p.get("life_status")=="deceased" and not p.get("death"):
                lines.append("1 DEAT Y")
            for tag,key in (("BIRT","birth"),("DEAT","death")):
                d=p.get(key)
                if d:
                    value,phrase=export_date(d)
                    lines.append(f"1 {tag}")
                    if value or phrase:
                        lines.append("2 DATE"+(" "+value if value else ""))
                        if phrase: emit(3,"PHRASE",phrase)
            if p["notes"]: emit(1,"NOTE",p["notes"])
        for fid in fams[pid]:
            lines.append(f"1 FAMS {fid}")
        for fid,pedi in famc[pid]:
            lines.append(f"1 FAMC {fid}")
            if pedi: lines.append(f"2 PEDI {pedi}")
    for fid,a,b,c,subtype in families:
        lines.extend([f"0 {fid} FAM",f"1 HUSB {ids[a]}"])
        if b: lines.append(f"1 WIFE {ids[b]}")
        if c: lines.append(f"1 CHIL {ids[c]}")
        if b and subtype=="married": lines.append("1 MARR Y")
    lines.append("0 TRLR")
    return ("\n".join(lines)+"\n").encode("utf-8")

def export_report(store,pid):
    graph=store.graph(pid)
    return {"people":len(graph["people"]),"relationships":len(graph["relationships"]),
            "omitted_records":len(graph["records"]),"omitted_deleted":len(graph["deleted_people"])+len(graph["deleted_records"]),
            "omitted_custom_fields":sum(len(p["fields"]) for p in graph["people"]),
            "omitted_custom_types":len(graph.get("types",[])), "omitted_custom_links":len(graph.get("custom_links",[])),
            "omitted_name_metadata":sum(bool(p.get("display_label") or p.get("name_history") or p.get("patronymic") or p.get("birth_family_name") or p.get("life_status")=="alive") for p in graph["people"]),
            "limitations":"Custom schemas and links are omitted. Temporary display labels, name history periods, separate patronymic/birth surname and explicit living status are not losslessly represented. GEDCOM 7 subset: one FAM per parent/partner edge; no inferred sex. Media, free graph layout, claims, custom fields and relationship notes are not exported. Not a backup."}
