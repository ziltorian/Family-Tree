import type {CSSProperties} from 'react'
import type {Edge,XYPosition} from '@xyflow/react'

type EdgeTone='kin'|'partner'|'material'|'source'|'custom'|'route'
export function graphWire(tone:EdgeTone,dashed=false):CSSProperties{
 return {stroke:'var(--wire-'+tone+')',strokeWidth:tone==='route'?3:1.7,strokeDasharray:dashed?'5 4':undefined}
}

export function routeGraphEdges(edges:Edge[],positions:Map<string,XYPosition>,parents:Set<string>,partners:Set<string>){
 const incoming=new Map<string,Edge[]>()
 for(const edge of edges)if(parents.has(edge.id)){
  const list=incoming.get(edge.target)||[]
  list.push(edge)
  incoming.set(edge.target,list)
 }
 const lanes=new Map<string,string>()
 for(const list of incoming.values())if(list.length>1){
  const sorted=[...list].sort((a,b)=>(positions.get(a.source)?.x||0)-(positions.get(b.source)?.x||0)||a.id.localeCompare(b.id))
  sorted.forEach((edge,i)=>lanes.set(edge.id,i<(sorted.length-1)/2?'in-west':i>(sorted.length-1)/2?'in-east':'in'))
 }
 return edges.map(edge=>{
  const source=positions.get(edge.source),target=positions.get(edge.target)
  if(!source||!target)return edge
  if(parents.has(edge.id)&&source.y+100>=target.y&&Math.abs(source.x-target.x)<240){
   const side=source.x<target.x?'left':'right'
   return {...edge,sourceHandle:'out-'+side,targetHandle:'in-'+side}
  }
  const nearbyRow=Math.abs(source.y-target.y)<100&&Math.abs(source.x-target.x)>=240
  if(!partners.has(edge.id)&&!nearbyRow&&!(parents.has(edge.id)&&source.y+100>=target.y)){
   return {...edge,sourceHandle:'out',targetHandle:lanes.get(edge.id)||'in'}
  }
  const forward=source.x<=target.x
  return {...edge,sourceHandle:forward?'out-right':'out-left',targetHandle:forward?'in-left':'in-right'}
 })
}
