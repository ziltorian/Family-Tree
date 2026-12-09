import type {Graph} from './types'
// Server snapshots remain authoritative. Share unchanged rows so memoized
// cards do not rerender solely because JSON was downloaded again.
function rows<T extends {id:string}>(before:T[],after:T[]):T[]{
 const old=new Map(before.map(x=>[x.id,x]))
 const shared=after.map(x=>{const p=old.get(x.id);return p&&JSON.stringify(p)===JSON.stringify(x)?p:x})
 return before.length===shared.length&&shared.every((x,i)=>x===before[i])?before:shared
}
export function reconcileGraph(before:Graph|null,after:Graph):Graph{
 if(!before||before.id!==after.id)return after
 return {...after,
  people:rows(before.people,after.people),
  relationships:rows(before.relationships,after.relationships),
  records:rows(before.records,after.records),
  deleted_people:rows(before.deleted_people,after.deleted_people),
  deleted_records:rows(before.deleted_records,after.deleted_records),
  layouts:rows(before.layouts,after.layouts),
  types:after.types===undefined?undefined:rows(before.types||[],after.types),
  custom_links:after.custom_links===undefined?undefined:rows(before.custom_links||[],after.custom_links),
  saved_views:after.saved_views===undefined?undefined:rows(before.saved_views||[],after.saved_views)
 }
}
