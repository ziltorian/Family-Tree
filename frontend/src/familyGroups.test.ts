import {describe,it,expect} from 'vitest'
import type {Graph,Relationship} from './types'
import {discoverFamilyGroups} from './familyGroups'
const edge=(id:string,from_id:string,to_id:string,kind:Relationship['kind']='parent')=>({id,from_id,to_id,kind,subtype:kind==='parent'?'biological':'married',note:''})
function fixture(ids:string[],relationships:ReturnType<typeof edge>[],saved_views:unknown[]=[]){
 return {people:ids.map(id=>({id,given_names:id})),relationships,records:[],saved_views,custom_links:[]} as unknown as Graph
}
const members=(g:Graph)=>discoverFamilyGroups(g).suggestions.map(s=>s.value.members).sort((a,b)=>a.join().localeCompare(b.join()))
describe('family group suggestions',()=>{
 it('splits two recorded families joined by a marriage without mutation',()=>{
  const g=fixture(['a','b','pa','pb'],[edge('1','pa','a'),edge('2','pb','b'),edge('3','a','b','partner')])
  const before=JSON.stringify(g)
  expect(members(g)).toEqual([['p:a','p:pa'],['p:b','p:pb']])
  expect(JSON.stringify(g)).toBe(before)
 })
 it('keeps joint children and grandchildren in both branches',()=>{
  const g=fixture(['a','b','pa','pb','c','d'],[edge('1','pa','a'),edge('2','pb','b'),edge('3','a','b','partner'),edge('4','a','c'),edge('5','b','c'),edge('6','c','d')])
  expect(members(g)).toEqual([['p:a','p:c','p:d','p:pa'],['p:b','p:c','p:d','p:pb']])
 })
 it('does not split spouses with an alternative ancestry path',()=>{
  const g=fixture(['a','b','pa','pb','grand'],[edge('1','pa','a'),edge('2','pb','b'),edge('3','a','b','partner'),edge('4','grand','pa'),edge('5','grand','pb')])
  expect(members(g)).toEqual([['p:a','p:b','p:grand','p:pa','p:pb']])
 })
 it('finds separate components, ignores arbitrary links and singletons',()=>{
  const g=fixture(['a','b','c','d','alone'],[edge('1','a','b'),edge('2','c','d')])
  g.custom_links=[{from_kind:'person',from_id:'a',to_kind:'person',to_id:'c'}] as Graph['custom_links']
  expect(members(g)).toEqual([['p:a','p:b'],['p:c','p:d']])
 })
 it('does not split a couple with no recorded relatives',()=>{
  expect(members(fixture(['a','b'],[edge('1','a','b','partner')]))).toEqual([['p:a','p:b']])
 })
 it('does not propose identical saved membership or silently truncate large groups',()=>{
  const g=fixture(['a','b'],[edge('1','a','b')],[{id:'g',kind:'group',name:'Existing',color:'blue',members:['p:b','p:a']}])
  expect(members(g)).toEqual([])
  const ids=Array.from({length:501},(_,i)=>String(i))
  const large=fixture(ids,ids.slice(1).map((id,i)=>edge(String(i),'0',id)))
  expect(discoverFamilyGroups(large)).toEqual({suggestions:[],limited:true})
 })
})
