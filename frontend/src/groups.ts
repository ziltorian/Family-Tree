import type {SavedGroupInput} from './types'
import type {KnowledgeEdge} from './knowledge'
export type Group=SavedGroupInput & {id:string}
export const groupColors:Record<Group['color'],string>={green:'#5b9681',blue:'#628fca',purple:'#ad89b8',orange:'#c38c50',gray:'#87939b'}
export function groupProjection(distances:Map<string,number>,edges:KnowledgeEdge[],groups:Group[],collapsed:Set<string>,center:string){
 const owner=new Map<string,Group>(),members=new Map<string,string[]>(),visible=new Map(distances)
 // Overlapping membership is allowed; the first collapsed group owns a visible member.
 for(const g of groups){
  if(!collapsed.has(g.id))continue
  const ids=g.members.filter(id=>id!==center&&distances.has(id)&&!owner.has(id))
  if(!ids.length)continue
  const gid='g:'+g.id;members.set(gid,ids)
  visible.set(gid,Math.min(...ids.map(id=>distances.get(id)!)))
  for(const id of ids){owner.set(id,g);visible.delete(id)}
 }
 const grouped=new Map<string,{id:string;from:string;to:string;edges:KnowledgeEdge[]}>()
 for(const e of edges){
  const from=owner.has(e.from)?'g:'+owner.get(e.from)!.id:e.from,to=owner.has(e.to)?'g:'+owner.get(e.to)!.id:e.to
  if(from===to||!visible.has(from)||!visible.has(to))continue
  const key=from===e.from&&to===e.to?e.id:'aggregate:'+from+':'+to
  const row=grouped.get(key)||{id:key,from,to,edges:[]};row.edges.push(e);grouped.set(key,row)
 }
 return {visible,members,owner,edges:[...grouped.values()]}
}

export type GroupMark={id:string;name:string;color:string}
export function groupMarks(groups:Group[]){
 const index=new Map<string,GroupMark[]>()
 for(const g of groups)for(const member of new Set(g.members)){
  const id=member.startsWith('p:')?member.slice(2):member
  const marks=index.get(id)||[]
  marks.push({id:g.id,name:g.name,color:groupColors[g.color]});index.set(id,marks)
 }
 return index
}
