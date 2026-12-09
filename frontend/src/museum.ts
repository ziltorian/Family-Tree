import type {Graph,DateValue,Person,ArchiveRecord} from './types'
import {anchorYear} from './dateSemantics'
import {dateBounds,buildKnowledge,neighbors,defaultLens} from './knowledge'
export type Moment={id:string;title:string;date:DateValue;target:string}
export function moments(graph:Graph,person:Person):Moment[]{
 const index=buildKnowledge(graph),id='p:'+person.id
 const result:Moment[]=[]
 for(const [name,d] of [['Рождение',person.birth],['Смерть',person.death]] as const)if(d)result.push({id:id+name,title:name,date:d,target:id})
 const seen=new Set<string>()
 for(const {node,edge} of neighbors(index,id,defaultLens())){
  if(node.record?.date&&!seen.has(node.id)){seen.add(node.id);result.push({id:node.id,title:node.title,date:node.record.date,target:node.id})}
  if(edge.details?.start)result.push({id:edge.id+':start',title:edge.label+' · начало: '+node.title,date:edge.details.start,target:node.id})
  if(edge.details?.end)result.push({id:edge.id+':end',title:edge.label+' · окончание: '+node.title,date:edge.details.end,target:node.id})
 }
 return result.sort((a,b)=>(anchorYear(a.date)??Infinity)-(anchorYear(b.date)??Infinity)||a.title.localeCompare(b.title))
}
export function exactYear(d:DateValue|null){const [a,b]=dateBounds(d);return a!==null&&a===b?a:null}
export function markerYear(d:DateValue|null){return d?.precision==='about'?anchorYear(d):exactYear(d)}
export function anniversaryRecords(graph:Graph,monthDay:string):ArchiveRecord[]{return graph.records.filter(r=>r.date?.precision==='exact'&&r.date.start?.slice(5)===monthDay)}
export function memoryRecords(graph:Graph){return graph.records.filter(r=>['photo','event','story','document','audio','video','custom'].includes(r.kind))}
