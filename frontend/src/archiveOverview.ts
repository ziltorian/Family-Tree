import type {Graph} from './types'
import {personName,recordTypeLabel} from './types'
export type OverviewGroup={id:string;title:string;members:string[];kind:'family'|'theme'|'materials'}
// Only group the current visible projection; never write group membership,
// rewrite relationship endpoints, or derive kinship from custom links.
export function overviewGroups(graph:Graph):OverviewGroup[]{
 const nodes=new Set([...graph.people.map(p=>p.id),...graph.records.map(r=>'r:'+r.id)])
 const owners=new Set<string>(),groups:OverviewGroup[]=[]
 const add=(id:string,title:string,ids:string[],kind:OverviewGroup['kind'])=>{
  const members=[...new Set(ids)].filter(x=>nodes.has(x)&&!owners.has(x))
  if(members.length<2)return
  members.forEach(x=>owners.add(x));groups.push({id:'summary:'+id,title,members,kind})
 }
 for(const g of graph.saved_views||[])if(g.kind==='group')add('theme:'+g.id,g.name,g.members.map(id=>id.startsWith('p:')?id.slice(2):id),'theme')
 const adj=new Map(graph.people.map(p=>[p.id,[] as string[]]))
 for(const e of graph.relationships){adj.get(e.from_id)?.push(e.to_id);adj.get(e.to_id)?.push(e.from_id)}
 const seen=new Set<string>()
 const personGroup=new Map<string,string>(),families:{id:string;title:string;ids:string[]}[]=[]
 for(const p of graph.people){
  if(seen.has(p.id))continue
  const ids=[p.id];seen.add(p.id)
  for(let i=0;i<ids.length;i++)for(const other of adj.get(ids[i])||[])if(adj.has(other)&&!seen.has(other)){seen.add(other);ids.push(other)}
  const free=ids.filter(id=>!owners.has(id))
  if(free.length<2)continue
  const first=graph.people.find(p=>p.id===free[0])!
  const id='family:'+free[0],title='Семья · '+(first.family_name||personName(first))
  families.push({id,title,ids:free});free.forEach(x=>personGroup.set(x,id))
 }
 const associated=new Map<string,string[]>()
 for(const l of graph.custom_links||[]){
  if(l.from_kind==='person'&&l.to_kind==='record'){const ids=associated.get(l.to_id)||[];ids.push(l.from_id);associated.set(l.to_id,ids)}
  if(l.to_kind==='person'&&l.from_kind==='record'){const ids=associated.get(l.from_id)||[];ids.push(l.to_id);associated.set(l.from_id,ids)}
 }
 const byFamily=new Map(families.map(g=>[g.id,g]))
 for(const record of graph.records){
  if(owners.has('r:'+record.id))continue
  const people=[...new Set([...record.people,...(associated.get(record.id)||[])])],related=new Set(people.map(p=>personGroup.get(p)))
  if(people.length&&related.size===1){const group=byFamily.get(people[0]&&personGroup.get(people[0])||'');if(group)group.ids.push('r:'+record.id)}
 }
 for(const g of families)add(g.id,g.title,g.ids,'family')
 const categories=new Map<string,{title:string;ids:string[]}>()
 for(const record of graph.records){
  const id='r:'+record.id;if(owners.has(id))continue
  const key=record.custom_type_id?'type:'+record.custom_type_id:record.kind
  const group=categories.get(key)||{title:recordTypeLabel(graph,record),ids:[]};group.ids.push(id);categories.set(key,group)
 }
 for(const [key,g] of categories)add('materials:'+key,g.title,g.ids,'materials')
 return groups
}
export function aggregateEndpoints(edges:{id:string;source:string;target:string}[],groups:OverviewGroup[]){
 const owner=new Map(groups.flatMap(g=>g.members.map(id=>[id,g.id] as const)))
 const result=new Map<string,{id:string;source:string;target:string;count:number}>()
 for(const edge of edges){
  const source=owner.get(edge.source)||edge.source,target=owner.get(edge.target)||edge.target
  if(source===target)continue
  const key=JSON.stringify([source,target]),old=result.get(key)
  if(old)old.count++
  else result.set(key,{id:'overview:'+result.size,source,target,count:1})
 }
 return [...result.values()]
}
