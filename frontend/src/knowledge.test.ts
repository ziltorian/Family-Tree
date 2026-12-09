import {describe,it,expect} from 'vitest'
import {buildKnowledge,neighborhood,knowledgePath,defaultLens,historicalState,searchKnowledge,dateBounds,timelineSections} from './knowledge'
import {emptyPerson} from './types'
import type {Graph,ArchiveRecord} from './types'
const record=(id:string,title:string,people:string[],links:ArchiveRecord['links']=[]):ArchiveRecord=>({id,title,people,links,kind:'event',description:'',date:null,asset_hash:null,original_name:'',faces:[],claim_key:'',claim_status:'unverified'})
const graph:Graph={id:'demo',name:'Demo',revision:4,people:[{...emptyPerson(),id:'a',given_names:'Дедушка',position:{x:0,y:0}},{...emptyPerson(),id:'b',given_names:'Гость',position:{x:0,y:0}}],relationships:[],records:[record('w','Свадьба',['a','b']),record('n','Газета',[],[{target_id:'w',kind:'related',note:''}])],deleted_people:[],deleted_records:[],layouts:[],can_undo:false,can_redo:false}
describe('knowledge projections',()=>{
 it('navigates both directions without mutating archive or implying kinship',()=>{
  const before=JSON.stringify(graph),idx=buildKnowledge(graph)
  expect([...neighborhood(idx,'p:a',1).distances.keys()]).toEqual(['p:a','r:w'])
  expect(knowledgePath(idx,'p:a','r:n')?.map(p=>p.id)).toEqual(['r:w','r:n'])
  expect(knowledgePath(idx,'r:n','p:b')?.length).toBe(2)
  expect(searchKnowledge(idx,'газета').map(n=>n.id)).toEqual(['r:n'])
  expect(JSON.stringify(graph)).toBe(before)
 })
 it('filters edges, never hides the center and reports limit',()=>{
  const idx=buildKnowledge(graph)
  expect(neighborhood(idx,'p:a',4,{...defaultLens(),relations:['parent']}).distances.size).toBe(1)
  expect(neighborhood(idx,'p:a',4,defaultLens(),2).truncated).toBe(true)
 })
 it('preserves uncertainty and excludes only definite future',()=>{
  const d={precision:'year' as const,original_text:'2002',start:null,end:null}
  expect(dateBounds(d)).toEqual([2002,2002])
  const idx=buildKnowledge({...graph,records:[{...graph.records[0],date:d}]})
  expect(historicalState(idx.nodes.get('r:w')!,2000)).toBe('future')
  expect(historicalState(idx.nodes.get('p:a')!,2000)).toBe('uncertain')
  expect(searchKnowledge(idx,'',{...defaultLens(),year:2000}).map(n=>n.id)).not.toContain('r:w')
 })
 it('groups year and month dates without start, isolates uncertain and undated records, and sorts ties deterministically',()=>{
  const date=(precision:'year'|'month'|'about'|'before'|'after'|'unknown',original_text:string,start:string|null=null)=>({precision,original_text,start,end:null})
  const records:ArchiveRecord[]=[
   {...record('b','Фото Б',['a']),kind:'photo',date:date('month','1901-03')},
   {...record('a','История А',['a']),kind:'story',date:date('year','1901')},
   {...record('c','История В',['a']),kind:'story',date:date('year','1901')},
   {...record('d','Приблизительно',['a']),date:date('about','около 1901', '1901-01-01')},
   {...record('g','До события',['a']),date:date('before','до 1901', '1901-01-01')},
   {...record('h','После события',['a']),date:date('after','после 1901', '1901-12-31')},
   {...record('e','Без даты',['a']),date:null},
   {...record('f','Неизвестно',['a']),date:date('unknown','')},
  ]
  const idx=buildKnowledge({...graph,records})
  const items=records.map(r=>({edge:{id:'edge:'+r.id,from:'p:a',to:'r:'+r.id,category:'participant',label:'Участник',note:''},node:idx.nodes.get('r:'+r.id)!}))
  const groups=timelineSections(items)
  expect(groups.map(g=>[g.kind,g.label])).toEqual([['known','1901'],['uncertain','Даты с неопределённостью'],['undated','Без даты']])
  expect(groups[0].items.map(x=>x.node.id)).toEqual(['r:a','r:c','r:b'])
  expect(groups[1].items.map(x=>x.node.id)).toEqual(['r:g','r:d','r:h'])
  expect(groups[2].items.map(x=>x.node.id)).toEqual(['r:e','r:f'])
 })
})

it('explicit alive status is compatible with an unknown death date',()=>{
 const p={...graph.people[0],life_status:'alive' as const,birth:{precision:'year' as const,original_text:'1970',start:null,end:null},death:{precision:'unknown' as const,original_text:'',start:null,end:null}}
 expect(historicalState(buildKnowledge({...graph,people:[p]}).nodes.get('p:'+p.id)!,2000)).toBe('present')
})
