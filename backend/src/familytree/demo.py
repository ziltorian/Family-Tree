"""Create a fresh, explicitly synthetic demonstration archive and pending findings."""
import argparse
from datetime import date
import io
import json
from pathlib import Path
from uuid import UUID,uuid4
from pydantic import TypeAdapter
from PIL import Image,ImageDraw
from .domain import Command
from .storage import Archives
from .media import stage_asset
from .research_inbox import Inbox,Proposal

def create_demo(store: Archives):
    project=store.create("ДЕМО — вымышленная семья")
    pid=UUID(project["id"])
    revision=0
    def apply(op,id=None,**payload):
        nonlocal revision
        id=id or uuid4()
        cmd=TypeAdapter(Command).validate_python({"op":op,"id":id,"command_id":uuid4(),"expected_revision":revision,**payload})
        revision=store.apply(pid,cmd)["revision"]
        return str(id)
    def day(value):
        return {"precision":"exact","original_text":value,"start":value}
    def add(given,family,birth,death,x,y):
        id=uuid4()
        return apply("add_person",id,person={"given_names":given,"family_name":family,"birth":day(birth) if birth else None,"death":day(death) if death else None,"notes":"Вымышленные данные для демонстрации."},position={"id":id,"x":x,"y":y})
    a=add("Алексей","Примеров","1870-02-10","1945-04-01",0,0)
    b=add("Мария","Примерова","1874-05-03","1952-09-12",260,0)
    c=add("Иван","Примеров","1901-03-14","1980-01-01",0,180)
    d=add("Анна","Примерова","1904-07-20","1990-02-12",520,180)
    e=add("Павел","Примеров","1931-06-07","2001-09-02",0,360)
    f=add("Ольга","Примерова","1933-11-01","2004-03-02",520,360)
    g=add("Ольга","Примерова",None,None,780,360)
    def relation(a,b,kind="parent",subtype="biological"):
        return apply("add_relationship",relationship={"from_id":a,"to_id":b,"kind":kind,"subtype":subtype})
    relation(a,b,"partner","married")
    for parent in (a,b):
        for child in (c,d):
            relation(parent,child)
    relation(c,e)
    relation(d,f,"parent","adoptive")
    def record(kind,title,**payload):
        return apply("add_record",record={"kind":kind,"title":title,**payload})
    src=record("source","Вымышленная метрическая книга",description="Синтетический источник: не настоящий архивный документ.",people=[c])
    place=record("place","Вымышленное село Примерное",description="Не реальная географическая точка.")
    event=record("event","Семейная встреча",date=day("1950-05-01"),people=[c,d,e,f],links=[{"target_id":place,"kind":"place"}])
    record("story","Воспоминание о встрече",description="Синтетический рассказ для проверки связей.",people=[c,d],links=[{"target_id":event,"kind":"related"}])
    for title in ("1901 год","1902 год"):
        record("claim",title,claim_key="Год рождения",people=[c],links=[{"target_id":src,"kind":"source","note":"Вымышленный лист 2"}])
    # Geometric image, no real faces or personal photographs.
    image=Image.new("RGB",(640,400),"#e7efe8")
    draw=ImageDraw.Draw(image)
    for x in (120,260,400,540):
        draw.ellipse((x-28,90,x+28,146),fill="#789d8a")
        draw.rounded_rectangle((x-42,154,x+42,290),radius=18,fill="#9cb5a7")
    draw.text((20,20),"SYNTHETIC DEMO - NOT A REAL PHOTO",fill="#243b32")
    stream=io.BytesIO();image.save(stream,"PNG")
    asset=stage_asset(store,pid,stream.getvalue())
    record("photo","Условная семейная фотография",people=[c,d,e,f],asset_hash=asset["hash"],original_name="synthetic.png")
    record("photo","Неподписанная демонстрационная фотография",asset_hash=asset["hash"],original_name="synthetic.png")
    inbox=Inbox(store,pid)
    p=Proposal(id=uuid4(),entity_id=uuid4(),author="demo-agent",rationale="Вымышленная альтернативная дата для проверки очереди.",
        evidence=[{"repository":"Синтетический источник","locator":"Демонстрационный лист 3","accessed":date.today(),"level":"original","observation":"В вымышленной записи указан 1903 год."}],
        draft={"op":"add_record","record":{"kind":"claim","title":"1903 год","claim_key":"Год рождения","people":[c],"links":[{"target_id":src,"kind":"source"}]}})
    inbox.submit(p)
    return {"project_id":str(pid),"revision":revision,"pending_proposal":str(p.id),"synthetic":True}

def main():
    parser=argparse.ArgumentParser(description="Create a new synthetic FamilyTree demo archive; never overwrites an existing project")
    parser.add_argument("--data-dir",type=Path,required=True)
    args=parser.parse_args()
    print(json.dumps(create_demo(Archives(args.data_dir)),ensure_ascii=False,indent=2))

if __name__=="__main__":
    main()
