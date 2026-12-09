import {describe,it,expect} from 'vitest'
import {archiveAt,historicalAge,relationAt} from './timeMachine'
import {buildKnowledge} from './knowledge'
import {emptyPerson} from './types'
import type {Graph,DateValue} from './types'
const d=(y:number):DateValue=>({precision:'year',original_text:String(y),start:null,end:null})
const p=(id:string,birth:number,death:number|null)=>({...emptyPerson(),id,given_names:id,birth:d(birth),death:death?d(death):null,position:{x:0,y:0}})
describe('whole archive history',()=>{it('excludes future, preserves unknowns, does not invent a marriage date',()=>{
 const graph={people:[p('a',1950,2010),p('b',2000,null)],relationships:[{id:'r',from_id:'a',to_id:'b',kind:'parent',note:''}],records:[],custom_links:[]} as unknown as Graph
 const idx=buildKnowledge(graph),before=JSON.stringify(graph)
 expect(archiveAt(idx,1980,true,true).nodes.map(n=>n.node.id)).toEqual(['p:a'])
 expect(historicalAge(idx.nodes.get('p:a')!,1980)).toBe('29–30 лет')
 expect(relationAt(idx.edges[0],2005)).toBe('uncertain')
 expect(archiveAt(idx,2020,true,false).nodes.map(n=>n.node.id)).toEqual(['p:b'])
 expect(JSON.stringify(graph)).toBe(before)
})})

it('does not lose current-year events when the graph rendering budget is exhausted',()=>{
 const records=Array.from({length:10},(_,i)=>({id:'e'+i,kind:'event',title:'Event '+i,date:d(i===9?1980:1970),description:'',people:[],links:[],faces:[],asset_hash:null,original_name:'',claim_key:'',claim_status:'unverified'}))
 const graph={people:Array.from({length:20},(_,i)=>p('p'+i,1950,null)),records,relationships:[],custom_links:[]} as unknown as Graph
 const index=buildKnowledge(graph),snap=archiveAt(index,1980,true,true,4)
 expect(snap.nodes).toHaveLength(4)
 expect(snap.nodes.some(n=>n.node.id==='r:e9')).toBe(true)
 expect(snap.events.map(n=>n.node.id)).toEqual(['r:e9'])
 expect(archiveAt(index,1980,true,true,0).events).toEqual(snap.events)
 expect(snap.total).toBe(30)
})
