import type {Graph,Mutation} from './types'
// Resolve only real persisted edges. Projection-only edges are never deleted.
export function removeGraphEdge(graph:Graph,id:string):Mutation|null{
 if(graph.relationships.some(r=>r.id===id))return {op:'delete_relationship',id}
 if(id.startsWith('custom:')&&graph.custom_links?.some(l=>l.id===id.slice(7)))return {op:'delete_custom_link',id:id.slice(7)}
 const [kind,rid,target,relation]=id.split(':')
 const record=graph.records.find(r=>r.id===rid)
 if(!record)return null
 const {id:recordId,...data}=record
 if(kind==='person'&&record.people.includes(target))return {op:'update_record',id:recordId,record:{...data,people:data.people.filter(p=>p!==target),faces:data.faces.filter(face=>face.person_id!==target)}}
 if(kind==='link'&&record.links.some(l=>l.target_id===target&&l.kind===relation))return {op:'update_record',id:recordId,record:{...data,links:data.links.filter(l=>!(l.target_id===target&&l.kind===relation))}}
 return null
}
