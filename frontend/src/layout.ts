import {forceLayout} from './organicLayout'
import type {ForceLink,ForceSettings} from './organicLayout'
import type {Graph,Person,Relationship,Position} from './types'
// Deterministic generation layout with stable barycentric sweeps to keep related branches together.
export function generationLayout(people:Person[],relationships:Relationship[]):Position[]{
  const personIds=new Set(people.map(p=>p.id))
  const root=new Map(people.map(p=>[p.id,p.id]))
  const find=(id:string):string=>{const parent=root.get(id);if(parent===undefined||parent===id)return id;const representative=find(parent);root.set(id,representative);return representative}
  const members=new Map(people.map(p=>[p.id,[p.id]]))
  const parentLinks=new Map<string,string[]>()
  for(const r of relationships)if(r.kind==='parent'&&personIds.has(r.from_id)&&personIds.has(r.to_id)){
    const children=parentLinks.get(r.from_id)||[]
    children.push(r.to_id)
    parentLinks.set(r.from_id,children)
  }
  function reaches(from:string,to:string){
    const queue=[from],seen=new Set(queue)
    for(let i=0;i<queue.length;i++)for(const person of members.get(queue[i])||[])for(const child of parentLinks.get(person)||[]){
      const id=find(child)
      if(id===to)return true
      if(!seen.has(id)){seen.add(id);queue.push(id)}
    }
    return false
  }
  for(const r of relationships){
    if(r.kind!=='partner'||!personIds.has(r.from_id)||!personIds.has(r.to_id))continue
    const a=find(r.from_id),b=find(r.to_id)
    if(a===b||reaches(a,b)||reaches(b,a))continue
    root.set(b,a)
    members.set(a,[...members.get(a)!,...members.get(b)!])
    members.delete(b)
  }
  const componentByPerson=new Map(people.map(p=>[p.id,find(p.id)]))
  const components=[...new Set(componentByPerson.values())]
  const levels=new Map(components.map(id=>[id,0]))
  const outgoing=new Map<string,string[]>()
  const indegree=new Map(components.map(id=>[id,0]))
  for(const r of relationships){
    if(r.kind!=='parent'||!personIds.has(r.from_id)||!personIds.has(r.to_id))continue
    const parent=componentByPerson.get(r.from_id)!,child=componentByPerson.get(r.to_id)!
    if(parent===child)continue
    const list=outgoing.get(parent)||[]
    if(list.includes(child))continue
    list.push(child);outgoing.set(parent,list)
    indegree.set(child,(indegree.get(child)||0)+1)
  }
  const queue=components.filter(id=>indegree.get(id)===0)
  for(let i=0;i<queue.length;i++){
    const id=queue[i]
    for(const child of outgoing.get(id)||[]){
      levels.set(child,Math.max(levels.get(child)||0,(levels.get(id)||0)+1))
      const degree=(indegree.get(child)||0)-1;indegree.set(child,degree)
      if(degree===0)queue.push(child)
    }
  }
  // Cycles are invalid domain data. Kahn's algorithm leaves cyclic groups and
  // every downstream group blocked by them at deterministic level zero.
  const inputOrder=new Map(people.map((p,index)=>[p.id,index]))
  const year=new Map(people.map(p=>[p.id,p.birth?.start?Number(p.birth.start.slice(0,4)):Infinity]))
  const tie=(a:string,b:string)=>year.get(a)!-year.get(b)!||inputOrder.get(a)!-inputOrder.get(b)!
  const rows=new Map<number,string[]>()
  for(const p of people){const level=levels.get(componentByPerson.get(p.id)!)||0;const row=rows.get(level);if(row)row.push(p.id);else rows.set(level,[p.id])}
  // Keep person-level edges for ordering. A parent's component representative
  // may differ from the actual endpoint, which still needs its own neighbors.
  const personOutgoing=new Map<string,string[]>(),personParents=new Map<string,string[]>()
  for(const r of relationships){
    if(r.kind!=='parent'||!personIds.has(r.from_id)||!personIds.has(r.to_id))continue
    const children=personOutgoing.get(r.from_id)||[]
    if(!children.includes(r.to_id)){children.push(r.to_id);personOutgoing.set(r.from_id,children)}
    const parents=personParents.get(r.to_id)||[]
    if(!parents.includes(r.from_id)){parents.push(r.from_id);personParents.set(r.to_id,parents)}
  }
  const rank=new Map<string,number>()
  const refreshRanks=()=>{for(const row of rows.values())row.forEach((id,index)=>rank.set(id,index))}
  const reorder=(level:number,neighbor:(id:string)=>string[])=>{
    const row=rows.get(level)||[]
    const average=(id:string)=>{const positions=neighbor(id).map(n=>rank.get(n)).filter((x):x is number=>x!==undefined);return positions.length?positions.reduce((sum,x)=>sum+x,0)/positions.length:null}
    const scored=row.map(id=>({id,score:average(id)})).sort((a,b)=>{
      if(a.score===null||b.score===null)return a.score===b.score?tie(a.id,b.id):a.score===null?1:-1
      return a.score-b.score||tie(a.id,b.id)
    })
    rows.set(level,scored.map(item=>item.id))
  }
  const maxLevel=Math.max(0,...rows.keys())
  // A few alternating sweeps converge small/medium family branches while retaining stable ties.
  for(let pass=0;pass<4;pass++){
    refreshRanks()
    for(let level=maxLevel-1;level>=0;level--)reorder(level,id=>personOutgoing.get(id)||[])
    refreshRanks()
    for(let level=1;level<=maxLevel;level++)reorder(level,id=>personParents.get(id)||[])
  }
  refreshRanks()
  return people.map(p=>({id:p.id,x:(rank.get(p.id)||0)*250,y:(levels.get(componentByPerson.get(p.id)!)||0)*180}))
}
export function focusedIds(id:string,relationships:Relationship[],depth=Infinity):Set<string>{
  const parents=new Map<string,string[]>(),children=new Map<string,string[]>()
  for(const r of relationships){
    if(r.kind!=='parent'||r.subtype!=='biological')continue
    const ancestors=parents.get(r.to_id)||[]
    ancestors.push(r.from_id);parents.set(r.to_id,ancestors)
    const descendants=children.get(r.from_id)||[]
    descendants.push(r.to_id);children.set(r.from_id,descendants)
  }

  // Find biological ancestors first. This keeps a co-parent from entering the
  // focused branch just because they parent a sibling or niece/nephew.
  const ancestorDistance=new Map([[id,0]])
  const ancestors=[id]
  for(let i=0;i<ancestors.length;i++){
    const current=ancestors[i],distance=ancestorDistance.get(current)!
    if(distance>=depth)continue
    for(const parent of parents.get(current)||[]){
      if(ancestorDistance.has(parent))continue
      ancestorDistance.set(parent,distance+1);ancestors.push(parent)
    }
  }

  // Descend from each selected ancestor only within the remaining depth.
  // The path can rise to a common biological ancestor and then descend once;
  // it cannot cross sideways through an unrelated co-parent.
  const found=new Set(ancestorDistance.keys()),remaining=new Map<string,number>(),frontier:string[]=[]
  for(const [ancestor,distance] of ancestorDistance){
    const budget=Math.max(0,depth-distance)
    if(budget>(remaining.get(ancestor)??-1)){remaining.set(ancestor,budget);frontier.push(ancestor)}
  }
  for(let i=0;i<frontier.length;i++){
    const current=frontier[i],budget=remaining.get(current)!
    if(budget<=0)continue
    for(const child of children.get(current)||[]){
      const nextBudget=budget-1
      if(nextBudget<=(remaining.get(child)??-1))continue
      remaining.set(child,nextBudget);found.add(child);frontier.push(child)
    }
  }
  return found
}


export type LayoutOptions=ForceSettings & {mode:'generations'|'organic'}
function familyForces(relationships:Relationship[]):ForceLink[]{
 const links:ForceLink[]=relationships.map(r=>({a:r.from_id,b:r.to_id,kind:r.kind}))
 // Siblings share a recorded parent. Avoid quadratic synthetic sibling
 // cliques for large families: connect neighbors in stable order.
 const children=new Map<string,string[]>()
 for(const r of relationships)if(r.kind==='parent'){const row=children.get(r.from_id)||[];if(!row.includes(r.to_id))row.push(r.to_id);children.set(r.from_id,row)}
 for(const row of children.values())for(let i=1;i<row.length;i++)links.push({a:row[i-1],b:row[i],kind:'sibling'})
 return links
}
export function autoLayout(people:Person[],relationships:Relationship[],options:LayoutOptions):Position[]{
 if(options.mode==='organic')return forceLayout(people.map(p=>p.id),familyForces(relationships),options)
 const horizontal=Math.max(230,Math.min(650,options.horizontal)),vertical=Math.max(130,Math.min(500,options.vertical))
 return generationLayout(people,relationships).map(p=>({id:p.id,x:p.x/250*horizontal,y:p.y/180*vertical}))
}

// Record IDs are prefixed only in the visual projection, never in storage.
export function autoGraphLayout(graph:Graph,showRecords:boolean,options:LayoutOptions):Position[]{
 const records=showRecords?graph.records:[]
 if(options.mode==='generations'){
  const people=autoLayout(graph.people,graph.relationships,options)
  const h=Math.max(230,Math.min(650,options.horizontal)),v=Math.max(130,Math.min(500,options.vertical))
  const levelById=new Map(people.map(p=>[p.id,p.y/v]))
  const peopleByLevel=new Map<number,Position[]>()
  for(const person of people){const level=levelById.get(person.id)||0;peopleByLevel.set(level,[...(peopleByLevel.get(level)||[]),person])}
  const linkedPeople=new Map<string,Set<string>>()
  const recordsById=new Map(records.map(record=>[record.id,record]))
  const recordNeighbors=new Map<string,Set<string>>()
  records.forEach(record=>recordNeighbors.set(record.id,new Set()))
  records.forEach(record=>record.links.forEach(link=>{
   if(recordsById.has(link.target_id)){recordNeighbors.get(record.id)!.add(link.target_id);recordNeighbors.get(link.target_id)!.add(record.id)}
  }))
  const propagationQueue:{recordId:string;personId:string}[]=[]
  const linkRecordToPerson=(recordId:string,personId:string)=>{
   if(!levelById.has(personId)||!recordsById.has(recordId))return
   const set=linkedPeople.get(recordId)||new Set<string>()
   if(set.has(personId))return
   set.add(personId);linkedPeople.set(recordId,set);propagationQueue.push({recordId,personId})
  }
  records.forEach(record=>record.people.forEach(personId=>linkRecordToPerson(record.id,personId)))
  graph.custom_links?.forEach(link=>{
   if(link.from_kind==='person'&&link.to_kind==='record')linkRecordToPerson(link.to_id,link.from_id)
   if(link.from_kind==='record'&&link.to_kind==='person')linkRecordToPerson(link.from_id,link.to_id)
  })
  // Propagate connected people through the material-link graph without rescanning records.
  for(let i=0;i<propagationQueue.length;i++){
   const {recordId,personId}=propagationQueue[i]
   for(const neighborId of recordNeighbors.get(recordId)||[])linkRecordToPerson(neighborId,personId)
  }
  const levelForRecord=new Map<string,number>()
  for(const record of records){const levels=[...(linkedPeople.get(record.id)||[])].map(id=>levelById.get(id)!).sort((a,b)=>a-b);if(levels.length)levelForRecord.set(record.id,(levels[0]+levels[levels.length-1])/2)}
  const rowSlots=new Map<string,number>(),linkedSlots=new Map<string,number>()
  const maxPeopleX=people.length?Math.max(...people.map(p=>p.x)): -h
  const laidOutRecords=records.map((record,index)=>{
   const level=levelForRecord.get(record.id)
   if(level===undefined){const firstUnlinked=records.slice(0,index).filter(r=>!levelForRecord.has(r.id)).length;const base=(people.length?Math.max(...people.map(p=>p.y/v)): -1)+1;return {id:'r:'+record.id,x:(firstUnlinked%6)*h,y:(base+Math.floor(firstUnlinked/6))*v}}
   const y=level*v,key=String(y)
   if(Number.isInteger(level)){
    const row=peopleByLevel.get(level)||[],slot=rowSlots.get(key)||0;rowSlots.set(key,slot+1)
    const right=row.length?Math.max(...row.map(p=>p.x))+h:-h
    return {id:'r:'+record.id,x:right+slot*h,y}
   }
   const slot=linkedSlots.get(key)||0;linkedSlots.set(key,slot+1)
   return {id:'r:'+record.id,x:maxPeopleX+h+slot*h,y}
  })
  return [...people,...laidOutRecords]
 }
 const ids=[...graph.people.map(p=>p.id),...records.map(r=>'r:'+r.id)]
 const visible=new Set(ids),links=familyForces(graph.relationships)
 const add=(a:string,b:string,kind:ForceLink['kind'])=>{if(visible.has(a)&&visible.has(b)&&a!==b)links.push({a,b,kind})}
 records.forEach(r=>{r.people.forEach(p=>add(p,'r:'+r.id,'material'));r.links.forEach(l=>add('r:'+r.id,'r:'+l.target_id,'material'))})
 graph.custom_links?.forEach(l=>add((l.from_kind==='person'?'':'r:')+l.from_id,(l.to_kind==='person'?'':'r:')+l.to_id,'custom'))
 return forceLayout(ids,links,options)
}
