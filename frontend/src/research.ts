import {anchorYear,dateYearBounds} from './dateSemantics'
import type {Graph,DateValue,Relationship,Person} from './types'
import {personName} from './types'

export type ParentMode='all'|'biological'
export type Step={from:string;to:string;relation:Relationship;direction:'parent'|'child'|'partner'}
export type Ancestor={id:string;distanceA:number;distanceB:number}
function edges(graph:Graph,mode:ParentMode,partners:boolean){
 const adjacency=new Map<string,Step[]>()
 const ids=new Set(graph.people.map(p=>p.id))
 const add=(step:Step)=>{const list=adjacency.get(step.from)||[];list.push(step);adjacency.set(step.from,list)}
 for(const r of graph.relationships){
   if(!ids.has(r.from_id)||!ids.has(r.to_id))continue
   if(r.kind==='parent'&&(mode==='all'||r.subtype==='biological')){
     add({from:r.from_id,to:r.to_id,relation:r,direction:'child'})
     add({from:r.to_id,to:r.from_id,relation:r,direction:'parent'})
   }else if(r.kind==='partner'&&partners){
     add({from:r.from_id,to:r.to_id,relation:r,direction:'partner'})
     add({from:r.to_id,to:r.from_id,relation:r,direction:'partner'})
   }
 }
 return adjacency
}
export function relationshipPath(graph:Graph,a:string,b:string,mode:ParentMode='all',partners=false):Step[]|null{
 const ids=new Set(graph.people.map(p=>p.id))
 if(!ids.has(a)||!ids.has(b))return null
 const adjacency=edges(graph,mode,partners)
 const seen=new Set([a]),queue=[a],previous=new Map<string,Step>()
 for(let i=0;i<queue.length;i++){
   const id=queue[i]
   if(id===b){
     const path:Step[]=[]
     let cursor=b
     while(cursor!==a){const step=previous.get(cursor)!;path.push(step);cursor=step.from}
     return path.reverse()
   }
   for(const step of adjacency.get(id)||[]){
     if(seen.has(step.to))continue
     seen.add(step.to);previous.set(step.to,step);queue.push(step.to)
   }
 }
 return null
}
export function commonAncestors(graph:Graph,a:string,b:string,mode:ParentMode='all'):Ancestor[]{
 const ids=new Set(graph.people.map(p=>p.id))
 if(!ids.has(a)||!ids.has(b))return []
 const adjacency=edges(graph,mode,false)
 function distances(start:string){
   const distances=new Map([[start,0]]),queue=[start]
   for(let i=0;i<queue.length;i++)for(const step of adjacency.get(queue[i])||[]){
     if(step.direction!=='parent'||distances.has(step.to))continue
     distances.set(step.to,distances.get(queue[i])!+1);queue.push(step.to)
   }
   return distances
 }
 const aa=distances(a),bb=distances(b)
 return [...aa].filter(([id])=>bb.has(id)).map(([id,distanceA])=>({id,distanceA,distanceB:bb.get(id)!}))
 .sort((x,y)=>x.distanceA+x.distanceB-y.distanceA-y.distanceB||Math.max(x.distanceA,x.distanceB)-Math.max(y.distanceA,y.distanceB)||x.id.localeCompare(y.id))
}
export function kinship(a:Ancestor):string{
 const x=Math.min(a.distanceA,a.distanceB),y=Math.max(a.distanceA,a.distanceB)
 if(y===0)return 'Один человек'
 if(x===0)return 'Прямая линия: '+y+' покол.'
 if(x===1&&y===1)return 'Брат / сестра (общий родитель)'
 if(x===1)return 'Боковая линия: '+(y===2?'дядя / тётя — племянник / племянница':'разница поколений '+(y-x))
 return 'Кузены: степень '+(x-1)+', разница поколений '+(y-x)
}
const norm=(s:string)=>s.normalize('NFKC').toLocaleLowerCase().replace(/ё/g,'е').replace(/\s+/g,' ').trim()
function exact(d:DateValue|null):string|null{
 return d?.precision==='exact'&&d.start?d.start:null
}
function year(d:DateValue|null):number|null{
 if(!d)return null
 if(['exact','year','month'].includes(d.precision))return anchorYear(d)
 return null
}
function ageAt(b:string,d:string){
 let age=Number(d.slice(0,4))-Number(b.slice(0,4))
 if(d.slice(5)<b.slice(5))age--
 return age
}
export type Issue={kind:'missing'|'contradiction'|'duplicate'|'unlinked'|'evidence';title:string;detail:string;people:string[];records:string[]}
export function analyze(graph:Graph){
 const issues:Issue[]=[]
 const parents=new Map<string,Set<string>>()
 const connected=new Set<string>()
 const photos=new Set<string>()
 const ids=new Set(graph.people.map(p=>p.id))
 const byId=new Map(graph.people.map(p=>[p.id,p]))
 const recordsById=new Map(graph.records.map(r=>[r.id,r]))
 const groups=new Map<string,Person[]>()
 const claims=new Map<string,{person:string;records:string[];titles:Set<string>}>()
 const histogram=new Map<number,number>()
 let knownBirth=0,knownDeath=0,withParents=0,withPhotos=0,lifeSum=0,lifeCount=0
 const push=(kind:Issue['kind'],title:string,detail:string,people:string[]=[],records:string[]=[])=>issues.push({kind,title,detail,people,records})
 for(const r of graph.relationships){
   if(r.kind==='parent'){
     const p=parents.get(r.to_id)||new Set<string>();p.add(r.from_id);parents.set(r.to_id,p)
     const parent=byId.get(r.from_id),child=byId.get(r.to_id)
     const pb=exact(parent?.birth||null),cb=exact(child?.birth||null)
     const [parentEarliest]=dateYearBounds(parent?.birth||null),[,childLatest]=dateYearBounds(child?.birth||null)
     if((pb&&cb&&pb>=cb)||(parentEarliest!==null&&childLatest!==null&&parentEarliest>childLatest))push('contradiction','Проверьте даты родителя и ребёнка','Дата рождения родителя не раньше даты рождения ребёнка.',[r.from_id,r.to_id])
   }
   connected.add(r.from_id);connected.add(r.to_id)
 }
 for(const r of graph.records){
   const active=r.people.filter(id=>ids.has(id))
   if(r.kind==='photo'){
     active.forEach(id=>photos.add(id))
     if(!active.length)push('unlinked','Фото без активной привязки',r.title,[],[r.id])
   }
   if(r.kind==='claim'){
     if(!r.links.some(l=>l.kind==='source'&&recordsById.has(l.target_id)))push('evidence','Версия без активного источника',r.title,active,[r.id])
     for(const id of active){
       const key=id+':'+norm(r.claim_key)
       const group=claims.get(key)||{person:id,records:[],titles:new Set<string>()}
       if(r.claim_status!=='rejected'){group.records.push(r.id);group.titles.add(norm(r.title));claims.set(key,group)}
     }
   }
 }
 for(const p of graph.people){
   const name=personName(p)
   const b=exact(p.birth),d=exact(p.death)
   const y=year(p.birth)
   if(p.birth&&p.birth.precision!=='unknown')knownBirth++
   else push('missing','Нет сведений о рождении',name,[p.id])
   if(p.death&&p.death.precision!=='unknown')knownDeath++
   if((parents.get(p.id)?.size||0)>=2)withParents++
   else push('missing','Менее двух записанных родителей',name+' — это пробел, не обязательно ошибка.',[p.id])
   if(photos.has(p.id))withPhotos++
   if(!connected.has(p.id))push('unlinked','Нет родственных связей',name,[p.id])
   const [birthEarliest]=dateYearBounds(p.birth),[,deathLatest]=dateYearBounds(p.death)
   if((b&&d&&d<b)||(birthEarliest!==null&&deathLatest!==null&&deathLatest<birthEarliest))push('contradiction','Смерть раньше рождения',name,[p.id])
   else if(b&&d){lifeSum+=ageAt(b,d);lifeCount++}
   if(y!==null){const decade=Math.floor(y/10)*10;histogram.set(decade,(histogram.get(decade)||0)+1)}
   const nameKey=norm(p.given_names+' '+p.family_name)
   if(p.given_names.trim()&&p.family_name.trim()){
     const list=groups.get(nameKey)||[];list.push(p);groups.set(nameKey,list)
   }
 }
 for(const same of groups.values())if(same.length>1)push('duplicate','Совпадающее имя и фамилия',personName(same[0])+' — '+same.length+' записей. Это не доказательство дубликата.',same.map(p=>p.id))
 for(const c of claims.values())if(c.titles.size>1)push('evidence','Несколько версий одного свойства','Сравните формулировки и источники. Это не обязательно противоречие.',[c.person],c.records)
 const adjacency=edges(graph,'all',true),seen=new Set<string>()
 let components=0
 for(const p of graph.people){
   if(seen.has(p.id))continue
   components++;seen.add(p.id)
   const queue=[p.id]
   for(let i=0;i<queue.length;i++)for(const edge of adjacency.get(queue[i])||[])if(!seen.has(edge.to)){seen.add(edge.to);queue.push(edge.to)}
 }
 return {people:graph.people.length,records:graph.records.length,relationships:graph.relationships.length,
   knownBirth,knownDeath,withParents,withPhotos,components,
   averageLife:lifeCount?lifeSum/lifeCount:null,lifeCount,
   histogram:[...histogram].sort((a,b)=>a[0]-b[0]),issues}
}
export function birthdays(graph:Graph){
 return graph.people.filter(p=>p.life_status!=='deceased'&&(!p.death||p.death.precision==='unknown')).flatMap(p=>{
   const b=exact(p.birth)
   return b?[{id:p.id,name:personName(p),day:b.slice(5)}]:[]
 }).sort((a,b)=>a.day.localeCompare(b.day)||a.name.localeCompare(b.name))
}
