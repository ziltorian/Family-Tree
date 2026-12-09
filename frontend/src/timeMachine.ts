import type {KnowledgeIndex,KnowledgeNode,KnowledgeEdge} from './knowledge'
import {dateBounds,historicalState,historicalTitle} from './knowledge'
import {anchorYear} from './dateSemantics'
export function historicalAge(n:KnowledgeNode,year:number){
 if(!n.person||historicalState(n,year)==='future'||historicalState(n,year)==='past')return ''
 const [lo,hi]=dateBounds(n.person.birth)
 if(lo===null||hi===null||hi>year)return ''
 const min=Math.max(0,year-hi-1),max=year-lo
 return min===max?String(max)+' лет':min+'–'+max+' лет'
}
export function relationAt(e:KnowledgeEdge,year:number):'known'|'uncertain'|'outside'{
 if(!e.details)return 'uncertain'
 const [a,b]=dateBounds(e.details.start),[c,d]=dateBounds(e.details.end)
 if((a!==null&&a>year)||(d!==null&&d<year))return 'outside'
 // Both boundaries must be recorded and unambiguous at year resolution.
 if(b!==null&&b<year&&c!==null&&c>year&&e.details.status==='supported')return 'known'
 return 'uncertain'
}
export function archiveAt(index:KnowledgeIndex,year:number,unknown:boolean,past:boolean,limit=500){
 const all=[...index.nodes.values()].flatMap(n=>{
  const state=historicalState(n,year)
  if(state==='future'||(!unknown&&state==='uncertain')||(!past&&state==='past'))return []
  return [{node:n,state,title:historicalTitle(n,year),age:historicalAge(n,year)}]
 })
 // The calendar list is independent of the rendering budget. Prioritize
 // current-year records and reserve space for both people and materials.
 const events=all.filter(n=>n.node.record&&(dateBounds(n.node.record.date).every(y=>y===year)||(n.node.record.date?.precision==='about'&&anchorYear(n.node.record.date)===year)))
 const eventIds=new Set(events.map(n=>n.node.id))
 const people=all.filter(n=>!!n.node.person)
 const materials=[...events,...all.filter(n=>n.node.record&&!eventIds.has(n.node.id))]
 const budget=Math.max(0,Math.floor(limit))
 const personSlots=Math.min(people.length,Math.max(Math.ceil(budget/2),budget-materials.length))
 const materialSlots=Math.min(materials.length,budget-personSlots)
 const nodes=all.length<=budget?all:[...people.slice(0,personSlots),...materials.slice(0,materialSlots)]
 const ids=new Set(nodes.map(n=>n.node.id))
 const edges=index.edges.flatMap(edge=>{
  if(!ids.has(edge.from)||!ids.has(edge.to))return []
  const status=relationAt(edge,year)
  return status==='outside'||(!unknown&&status==='uncertain')?[]:[{edge,status}]
 })
 return {nodes,edges,events,total:all.length,uncertain:all.filter(n=>n.state==='uncertain').length}
}
