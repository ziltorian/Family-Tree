import type {Node} from '@xyflow/react'

export function preserveNodeMeasurements<T extends Node>(next:T[],previous:T[]):T[]{
 const measured=new Map(previous.filter(node=>node.measured).map(node=>[node.id,node]))
 return next.map(node=>{
  const prior=measured.get(node.id)
  return prior?.measured&&prior.type===node.type?{...node,measured:prior.measured}:node
 })
}
