import type {Graph,ArchiveRecord,DateValue} from './types'
import {dateBounds} from './knowledge'
import {anchorYear} from './dateSemantics'
export type PlaceVisit={id:string;place:ArchiveRecord;record:ArchiveRecord|null;personId:string|null;date:DateValue|null;label:string}
export function placeVisits(graph:Graph,personId:string|null){
 const places=new Map(graph.records.filter(r=>r.kind==='place').map(r=>[r.id,r]))
 const results:PlaceVisit[]=[]
 for(const place of places.values()){
  if(!personId||place.people.includes(personId))results.push({id:'place:'+place.id,place,record:null,personId,date:place.date,label:'Связанное место'})
 }
 for(const record of graph.records){
  if(personId&&!record.people.includes(personId))continue
  for(const link of record.links){
   const place=places.get(link.target_id)
   if(link.kind==='place'&&place)results.push({id:'event:'+record.id+':'+place.id,place,record,personId,date:record.date,label:record.title})
  }
 }
 for(const link of graph.custom_links||[]){
  const a=link.from_kind==='person'&&link.to_kind==='record'?link.from_id:link.to_kind==='person'&&link.from_kind==='record'?link.to_id:null
  const b=link.from_kind==='person'&&link.to_kind==='record'?link.to_id:link.to_kind==='person'&&link.from_kind==='record'?link.from_id:null
  const place=b?places.get(b):undefined
  if(place&&a&&(!personId||a===personId))results.push({id:'link:'+link.id,place,record:null,personId:a,date:link.details?.start||null,label:graph.types?.find(t=>t.id===link.type_id)?.name||'Связь с местом'})
 }
 return results
}
export function visitsAtYear(visits:PlaceVisit[],year:number|null,unknown:boolean){
 return visits.filter(v=>{if(year===null)return true;if(v.date?.precision==='about'){const anchor=anchorYear(v.date);return unknown&&(anchor===null||anchor<=year)}const [lo,hi]=dateBounds(v.date);return (lo===null||lo<=year)&&(unknown||(hi!==null&&hi<=year))})
}
export function geoPosition(lat:number,lon:number){return {x:(lon+180)*2,y:(90-lat)*2}}
