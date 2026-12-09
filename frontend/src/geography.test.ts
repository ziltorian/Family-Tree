import {describe,it,expect} from 'vitest'
import {geoPosition,placeVisits} from './geography'
import type {Graph,ArchiveRecord} from './types'
const record=(id:string,kind:ArchiveRecord['kind']):ArchiveRecord=>({id,kind,title:id,date:null,description:'',people:[],asset_hash:null,original_name:'',links:[],faces:[],claim_key:'',claim_status:'unverified'})
describe('geography',()=>{it('only uses explicit place associations',()=>{
 const p={...record('place','place'),geo:{latitude:0,longitude:0,precision:'approximate' as const,source:''}}
 const e={...record('event','event'),people:['a'],links:[{target_id:'place',kind:'place' as const,note:''}]}
 const g={records:[p,e],custom_links:[],types:[]} as unknown as Graph
 expect(placeVisits(g,'a').map(v=>v.place.id)).toEqual(['place'])
 expect(placeVisits(g,'b')).toEqual([])
 expect(geoPosition(0,0)).toEqual({x:360,y:180})
})})
