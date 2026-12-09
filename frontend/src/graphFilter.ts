import type {Graph} from './types'
import {focusedIds} from './layout'
import {relatedRecordIds} from './relatedRecords'
export function graphProjection(graph:Graph,focus:string|null,depth:number,showRecords:boolean,kind:string,limit:number){
 const visible=focus?focusedIds(focus,graph.relationships,depth):new Set(graph.people.map(p=>p.id))
 const related=focus?relatedRecordIds(graph,visible):null
 const eligible=showRecords?graph.records.filter(r=>(kind==='all'||(kind.startsWith('type:')?r.custom_type_id===kind.slice(5):r.kind===kind))&&(!related||related.has(r.id))):[]
 const records=eligible.slice(0,limit)
 const projected={...graph,people:graph.people.filter(p=>visible.has(p.id)),relationships:graph.relationships.filter(r=>visible.has(r.from_id)&&visible.has(r.to_id)),records}
 return {graph:projected,total:eligible.length}
}
