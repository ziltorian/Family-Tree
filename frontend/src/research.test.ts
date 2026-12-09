import {describe,it,expect} from 'vitest'
import type {Graph,Person,Relationship} from './types'
import {emptyPerson} from './types'
import {relationshipPath,commonAncestors,kinship,analyze} from './research'
const person=(id:string):Person=>({...emptyPerson(),id,given_names:id,position:{x:0,y:0}})
const relation=(from_id:string,to_id:string,subtype:Relationship['subtype']='biological'):Relationship=>({id:from_id+to_id,from_id,to_id,kind:'parent',subtype,note:''})
const graph:Graph={id:'synthetic',name:'Example',revision:0,people:['root','a','b','x','y','z'].map(person),relationships:[relation('root','a'),relation('root','b'),relation('a','x'),relation('b','y','adoptive')],deleted_people:[],records:[],deleted_records:[],layouts:[],can_undo:false,can_redo:false}
describe('read-only research',()=>{
 it('uses parent relationships by default and includes partner links only when requested',()=>{
   const people=['ancestor','parent','aunt','niece','sibling','partner-a','partner-b'].map(person)
   const partner=(from_id:string,to_id:string):Relationship=>({id:from_id+to_id,from_id,to_id,kind:'partner',subtype:'partner',note:''})
   const g:Graph={...graph,people,relationships:[
     relation('ancestor','parent'),relation('ancestor','aunt'),relation('parent','niece'),relation('parent','sibling'),partner('partner-a','partner-b'),
   ]}
   expect(relationshipPath(g,'niece','sibling')?.length).toBe(2)
   expect(relationshipPath(g,'aunt','niece')?.length).toBe(3)
   expect(relationshipPath(g,'ancestor','niece')?.length).toBe(2)
   expect(relationshipPath(g,'partner-a','partner-b')).toBeNull()
   expect(relationshipPath(g,'partner-a','partner-b','all',true)?.length).toBe(1)
 })
 it('finds cousin route and common ancestor',()=>{
   expect(relationshipPath(graph,'x','y')?.length).toBe(4)
   const common=commonAncestors(graph,'x','y')
   expect(common[0]).toEqual({id:'root',distanceA:2,distanceB:2})
   expect(kinship(common[0])).toContain('степень 1')
   expect(commonAncestors(graph,'x','y','biological')).toEqual([])
   expect(relationshipPath(graph,'x','z')).toBeNull()
 })
 it('counts only exact lifespans and flags nonchronological birth',()=>{
   const g=structuredClone(graph)
   g.people[0].birth={precision:'exact',original_text:'1900',start:'1900-01-01',end:null}
   g.people[0].death={precision:'exact',original_text:'1980',start:'1980-01-01',end:null}
   g.people[1].birth={precision:'exact',original_text:'1890',start:'1890-01-01',end:null}
   const r=analyze(g)
   expect(r.averageLife).toBe(80)
   expect(r.lifeCount).toBe(1)
   expect(r.components).toBe(2)
   expect(r.issues.some(i=>i.kind==='contradiction')).toBeTruthy()
   expect(g.people[1].birth.start).toBe('1890-01-01')
 })
})

it('reports impossible structured partial years without treating estimates as facts',()=>{
 const g=structuredClone(graph)
 const date=(year:string)=>({precision:'year' as const,original_text:'',start:year+'-01-01',end:year+'-12-31'})
 g.people[0].birth=date('1950');g.people[0].death=date('1940');g.people[1].birth=date('1930')
 expect(analyze(g).issues.filter(i=>i.kind==='contradiction').map(i=>i.title)).toEqual(expect.arrayContaining(['Смерть раньше рождения','Проверьте даты родителя и ребёнка']))
 g.people[0].birth={...date('1950'),precision:'about'}
 expect(analyze(g).issues.filter(i=>i.kind==='contradiction')).toHaveLength(0)
})
