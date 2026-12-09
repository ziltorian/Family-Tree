import type {Graph,SavedGroupInput} from './types'
import {personName} from './types'
export type FamilySuggestion={key:string;value:SavedGroupInput;reason:string}
export type FamilyDiscovery={suggestions:FamilySuggestion[];limited:boolean}
const colors:SavedGroupInput['color'][]=['blue','green','purple','orange','gray']
export const groupSignature=(members:string[])=>JSON.stringify([...new Set(members)].sort())

// Read-only suggestions based on known relationships, not proof of ancestry.
export function discoverFamilyGroups(graph:Graph):FamilyDiscovery{
 const people=[...graph.people].sort((a,b)=>a.id.localeCompare(b.id))
 if(people.length>5000||graph.relationships.length>20000)return {suggestions:[],limited:true}
 const ids=new Set(people.map(p=>p.id)),byId=new Map(people.map(p=>[p.id,p]))
 const adj=new Map(people.map(p=>[p.id,[] as {id:string;to:string}[]]))
 const children=new Map(people.map(p=>[p.id,[] as string[]]))
 const partners=graph.relationships.filter(r=>r.kind==='partner'&&ids.has(r.from_id)&&ids.has(r.to_id)&&r.from_id!==r.to_id).sort((a,b)=>a.id.localeCompare(b.id))
 for(const r of graph.relationships){
  if(!ids.has(r.from_id)||!ids.has(r.to_id)||r.from_id===r.to_id)continue
  adj.get(r.from_id)!.push({id:r.id,to:r.to_id});adj.get(r.to_id)!.push({id:r.id,to:r.from_id})
  if(r.kind==='parent')children.get(r.from_id)!.push(r.to_id)
 }
 const walk=(start:string,skipEdge?:string,excluded=new Set<string>())=>{
  const seen=new Set<string>()
  if(excluded.has(start))return seen
  const q=[start];seen.add(start)
  for(let i=0;i<q.length;i++)for(const e of adj.get(q[i])||[])if(e.id!==skipEdge&&!excluded.has(e.to)&&!seen.has(e.to)){seen.add(e.to);q.push(e.to)}
  return seen
 }
 const descendants=(start:string)=>{
  const seen=new Set<string>(),q=[start]
  for(let i=0;i<q.length;i++)for(const child of children.get(q[i])||[])if(!seen.has(child)){seen.add(child);q.push(child)}
  return seen
 }
 const components=new Map<string,Set<string>>(),componentOf=new Map<string,string>()
 for(const p of people)if(!componentOf.has(p.id)){const set=walk(p.id);components.set(p.id,set);for(const id of set)componentOf.set(id,p.id)}
 const split=new Set<string>(),existing=new Set((graph.saved_views||[]).flatMap(v=>v.kind==='group'?[groupSignature(v.members)]:[])),seen=new Set<string>(),suggestions:FamilySuggestion[]=[]
 let limited=partners.length>300
 function offer(members:Set<string>,anchor:string,reason:string){
  if(members.size<2)return
  const list=[...members].sort().map(id=>'p:'+id),key=groupSignature(list)
  if(seen.has(key)||existing.has(key))return
  if(members.size>500||suggestions.length>=100){limited=true;return}
  seen.add(key)
  const p=byId.get(anchor)!
  // Color follows the stable anchor, not the order of unsaved suggestions.
  const color=colors[[...anchor].reduce((h,ch)=>(h+ch.charCodeAt(0))%colors.length,0)]
  suggestions.push({key,reason,value:{kind:'group',name:('Семья · '+personName(p)).slice(0,80),color,members:list}})
 }
 for(const pair of partners.slice(0,300)){
  const a=pair.from_id,b=pair.to_id,da=descendants(a),db=descendants(b)
  const shared=new Set([...da].filter(id=>db.has(id)))
  if(shared.has(a)||shared.has(b))continue
  const left=walk(a,pair.id,shared)
  if(left.has(b))continue
  const right=walk(b,pair.id,shared)
  if(left.size<2||right.size<2)continue
  split.add(componentOf.get(a)!)
  const reason='Ветвь отделяется через связь супругов; общие потомки включены в обе группы.'
  offer(new Set([...left,...shared]),a,reason);offer(new Set([...right,...shared]),b,reason)
 }
 for(const [id,members] of components)if(!split.has(id))offer(members,id,'Отдельная связанная группа в известных родственных данных.')
 return {suggestions,limited}
}
