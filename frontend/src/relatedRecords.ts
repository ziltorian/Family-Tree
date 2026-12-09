import type {Graph} from './types'
// Direct material associations only; a custom link is not a genealogical relationship.
export function relatedRecordIds(graph:Graph,people:Set<string>):Set<string>{
 const ids=new Set(graph.records.filter(r=>r.people.some(p=>people.has(p))).map(r=>r.id))
 const active=new Set(graph.records.map(r=>r.id))
 for(const l of graph.custom_links||[]){
  if(l.from_kind==='person'&&people.has(l.from_id)&&l.to_kind==='record'&&active.has(l.to_id))ids.add(l.to_id)
  if(l.to_kind==='person'&&people.has(l.to_id)&&l.from_kind==='record'&&active.has(l.from_id))ids.add(l.from_id)
 }
 return ids
}
