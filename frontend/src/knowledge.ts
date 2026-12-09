import type {Graph,DateValue,Person,ArchiveRecord,LinkDetails} from './types'
import {wikiTargets} from './wiki'
import {anchorYear,chronologicalKey,dateYearBounds} from './dateSemantics'
import {personName,nameSearch,recordTypeLabel,customValueLabel,dateLabel} from './types'
export type KnowledgeNode={id:string;title:string;category:string;label:string;search:string;person?:Person;record?:ArchiveRecord}
export type KnowledgeEdge={id:string;from:string;to:string;category:string;label:string;note:string;details?:LinkDetails}
export type KnowledgeIndex={nodes:Map<string,KnowledgeNode>;edges:KnowledgeEdge[];adjacency:Map<string,KnowledgeEdge[]>}
export type RelatedKnowledgeItem={edge:KnowledgeEdge;node:KnowledgeNode}
export type TimelineSection={kind:'known'|'uncertain'|'undated';label:string;items:RelatedKnowledgeItem[]}
export type Lens={categories:string[];relations:string[];query:string;year:number|null;unknown:boolean}
export const defaultLens=():Lens=>({categories:[],relations:[],query:'',year:null,unknown:true})
export const normalize=(s:string)=>s.normalize('NFKC').toLocaleLowerCase().replace(/ё/g,'е').trim()
export function buildKnowledge(graph:Graph):KnowledgeIndex{
 const nodes=new Map<string,KnowledgeNode>(),edges:KnowledgeEdge[]=[],adjacency=new Map<string,KnowledgeEdge[]>()
 for(const p of graph.people){const id='p:'+p.id;nodes.set(id,{id,title:personName(p),category:'person',label:'Человек',search:normalize([...nameSearch(p),dateLabel(p.birth),dateLabel(p.death),p.notes,...p.fields.flatMap(f=>[f.label,f.value])].join(' ')),person:p})}
 for(const r of graph.records){const id='r:'+r.id;const label=recordTypeLabel(graph,r);nodes.set(id,{id,title:r.title,category:r.custom_type_id?'type:'+r.custom_type_id:r.kind,label,search:normalize([r.title,r.description,r.transcript,label,r.original_name,dateLabel(r.date),...Object.values(r.custom_values||{}).map(customValueLabel)].join(' ')),record:r})}
 const add=(e:KnowledgeEdge)=>{if(!nodes.has(e.from)||!nodes.has(e.to)||e.from===e.to)return;edges.push(e);for(const id of [e.from,e.to]){const list=adjacency.get(id)||[];list.push(e);adjacency.set(id,list)}}
 for(const r of graph.relationships)add({id:'kin:'+r.id,from:'p:'+r.from_id,to:'p:'+r.to_id,category:r.kind,label:r.kind==='parent'?'Родитель → ребёнок':'Партнёры',note:r.note})
 for(const r of graph.records){
  for(const id of r.people)add({id:'participant:'+r.id+':'+id,from:'p:'+id,to:'r:'+r.id,category:'participant',label:'Связан с материалом',note:''})
  for(const l of r.links)add({id:'record:'+r.id+':'+l.target_id+':'+l.kind,from:'r:'+r.id,to:'r:'+l.target_id,category:l.kind,label:l.kind==='source'?'Источник':l.kind==='place'?'Место':'Связанный материал',note:l.note})
 }
 for(const l of graph.custom_links||[])add({id:'custom:'+l.id,from:(l.from_kind==='person'?'p:':'r:')+l.from_id,to:(l.to_kind==='person'?'p:':'r:')+l.to_id,category:'link:'+l.type_id,label:graph.types?.find(t=>t.id===l.type_id)?.name||'Произвольная связь',note:l.note,details:l.details})
 for(const n of nodes.values())for(const target of wikiTargets(n.person?.notes||n.record?.description||''))add({id:'wiki:'+n.id+':'+target,from:n.id,to:target,category:'wiki',label:'Упоминание в тексте',note:''})
 return {nodes,edges,adjacency}
}
const indexCache=new WeakMap<Graph,KnowledgeIndex>()
// Graph snapshots are immutable in the UI; cache across inspector navigation.
export function knowledgeIndex(graph:Graph){const cached=indexCache.get(graph);if(cached)return cached;const index=buildKnowledge(graph);indexCache.set(graph,index);return index}
// Bounds use years only. Approximate dates never become exact bounds.
export const dateBounds=dateYearBounds
export type HistoricalState='future'|'past'|'present'|'uncertain'
export function historicalState(n:KnowledgeNode,year:number):HistoricalState{
 if(n.person){
  const [lo,hi]=dateBounds(n.person.birth),[dlo,dhi]=dateBounds(n.person.death)
  if(lo!==null&&lo>year)return 'future'
  if(dhi!==null&&dhi<year)return 'past'
  if(hi===null||hi>year)return 'uncertain'
  if(n.person.life_status==='alive'&&(!n.person.death||n.person.death.precision==='unknown')&&year<=new Date().getFullYear())return 'present'
  if(dlo===null||dlo<=year)return 'uncertain'
  return 'present'
 }
 const [lo,hi]=dateBounds(n.record?.date||null)
 if(lo!==null&&lo>year)return 'future'
 if(hi!==null&&hi<=year)return 'present'
 return 'uncertain'
}
export function allowed(n:KnowledgeNode,lens:Lens){
 if(lens.categories.length&&!lens.categories.includes(n.category))return false
 if(lens.year!==null){const state=historicalState(n,lens.year);if(state==='future'||(!lens.unknown&&state==='uncertain'))return false}
 return true
}
export function edgeAllowed(edge:KnowledgeEdge,lens:Lens){
 if(lens.relations.length&&!lens.relations.includes(edge.category))return false
 if(lens.year===null||!edge.details)return true
 const [start]=dateBounds(edge.details.start),[,end]=dateBounds(edge.details.end)
 return (start===null||start<=lens.year)&&(end===null||end>=lens.year)
}
export function neighbors(index:KnowledgeIndex,id:string,lens=defaultLens()){
 return (index.adjacency.get(id)||[]).flatMap(edge=>{const other=index.nodes.get(edge.from===id?edge.to:edge.from);return other&&allowed(other,lens)&&edgeAllowed(edge,lens)?[{edge,node:other}]:[]})
}
export function neighborhood(index:KnowledgeIndex,center:string,depth:number,lens=defaultLens(),limit=250){
 const distances=new Map<string,number>()
 if(!index.nodes.has(center))return {distances,edges:[],truncated:false}
 distances.set(center,0);const queue=[center];let truncated=false
 for(let i=0;i<queue.length;i++){const id=queue[i],d=distances.get(id)!;if(d>=depth)continue
  for(const {node} of neighbors(index,id,lens)){if(distances.has(node.id))continue;if(distances.size>=limit){truncated=true;continue}distances.set(node.id,d+1);queue.push(node.id)}
 }
 return {distances,edges:index.edges.filter(e=>distances.has(e.from)&&distances.has(e.to)&&edgeAllowed(e,lens)),truncated}
}
export function knowledgePath(index:KnowledgeIndex,from:string,to:string,lens=defaultLens()){
 if(!index.nodes.has(from)||!index.nodes.has(to))return null
 const queue=[from],seen=new Set(queue),prev=new Map<string,{id:string;edge:KnowledgeEdge}>()
 for(let i=0;i<queue.length;i++){const id=queue[i];if(id===to){const result:{id:string;edge:KnowledgeEdge}[]=[];let cursor=to;while(cursor!==from){const step=prev.get(cursor)!;result.push({id:cursor,edge:step.edge});cursor=step.id}return result.reverse()}
  for(const {node,edge} of neighbors(index,id,lens)){if(seen.has(node.id))continue;seen.add(node.id);prev.set(node.id,{id,edge});queue.push(node.id)}
 }return null
}
export function searchKnowledge(index:KnowledgeIndex,query:string,lens=defaultLens()){
 const tokens=normalize(query).split(/\s+/).filter(Boolean)
 return [...index.nodes.values()].filter(n=>allowed(n,lens)&&tokens.every(q=>n.search.includes(q)))
}
export function yearRange(index:KnowledgeIndex):[number,number]{
 const years=[...index.nodes.values()].flatMap(n=>[n.person?.birth,n.person?.death,n.record?.date,...(n.person?.name_history||[]).flatMap(p=>[p.start,p.end])].flatMap(d=>[...dateBounds(d||null),anchorYear(d||null)])).filter((y):y is number=>y!==null)
 const now=new Date().getFullYear()
 for(const e of index.edges)for(const d of [e.details?.start,e.details?.end])for(const y of [...dateBounds(d||null),anchorYear(d||null)])if(y!==null)years.push(y)
 return years.reduce<[number,number]>(([lo,hi],y)=>[Math.min(lo,y),Math.max(hi,y)],[now-1,now])
}

// A historical name is displayed only if a single recorded period clearly covers the whole year.
export function historicalTitle(node:KnowledgeNode,year:number|null):string{
 if(year===null||!node.person)return node.title
 const matches=(node.person.name_history||[]).filter(n=>{const [,start]=dateBounds(n.start),[end]=dateBounds(n.end);return start!==null&&start<year&&end!==null&&end>year})
 return matches.length===1?[matches[0].given_names,matches[0].patronymic,matches[0].family_name].filter(Boolean).join(' ')||node.title:node.title
}

function dateParts(date:DateValue|null):{year:number|null;order:string}{
 // Keep known dates ordered by their actual precision; avoid extracting
 // arbitrary years from oral accounts or non-Gregorian wording.
 const key=chronologicalKey(date)
 return {year:anchorYear(date),order:key||''}
}
const compareRelated=(a:RelatedKnowledgeItem,b:RelatedKnowledgeItem)=>a.node.title.localeCompare(b.node.title)||a.node.id.localeCompare(b.node.id)
export function timelineSections(items:RelatedKnowledgeItem[]):TimelineSection[]{
 const years=new Map<number,RelatedKnowledgeItem[]>(),uncertain:RelatedKnowledgeItem[]=[],undated:RelatedKnowledgeItem[]=[]
 for(const item of items){
  const date=item.node.record?.date||null
  if(!date||date.precision==='unknown'){undated.push(item);continue}
  if(date.precision==='about'||date.precision==='before'||date.precision==='after'){uncertain.push(item);continue}
  const {year}=dateParts(date)
  if(year===null){undated.push(item);continue}
  const group=years.get(year)||[];group.push(item);years.set(year,group)
 }
 const known=[...years.entries()].sort(([a],[b])=>a-b).map(([year,group])=>({kind:'known' as const,label:String(year),items:group.sort((a,b)=>dateParts(a.node.record?.date||null).order.localeCompare(dateParts(b.node.record?.date||null).order)||compareRelated(a,b))}))
 uncertain.sort((a,b)=>dateParts(a.node.record?.date||null).order.localeCompare(dateParts(b.node.record?.date||null).order)||compareRelated(a,b))
 undated.sort(compareRelated)
 return [...known,...(uncertain.length?[{kind:'uncertain' as const,label:'Даты с неопределённостью',items:uncertain}]:[]),...(undated.length?[{kind:'undated' as const,label:'Без даты',items:undated}]:[])]
}
