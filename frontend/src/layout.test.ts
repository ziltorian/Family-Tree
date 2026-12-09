import {describe,it,expect} from 'vitest'
import {generationLayout,focusedIds} from './layout'
import {emptyPerson} from './types'
import type {Person,Relationship} from './types'
const p=(id:string):Person=>({...emptyPerson(),id,position:{x:0,y:0}})
const r=(from_id:string,to_id:string):Relationship=>({id:from_id+to_id,from_id,to_id,kind:'parent',subtype:'biological',note:''})
const partner=(from_id:string,to_id:string):Relationship=>({id:from_id+to_id,from_id,to_id,kind:'partner',subtype:'unspecified',note:''})
describe('graph projections',()=>{
  it('places descendants in later generations',()=>{
    const positions=generationLayout([p('c'),p('a'),p('b')],[r('a','b'),r('b','c')])
    expect(positions.find(x=>x.id==='a')?.y).toBe(0)
    expect(positions.find(x=>x.id==='c')?.y).toBe(360)
  })
  it('groups shuffled branches with fewer parent-child crossings and preserves its inputs',()=>{
    const people=['A','D','C','F','B','E'].map(p),relations=[r('A','C'),r('B','C'),r('D','F'),r('E','F')]
    const before=JSON.stringify({people,relations})
    const positions=generationLayout(people,relations)
    const x=new Map(positions.map(position=>[position.id,position.x]))
    const crossingCount=(order:Map<string,number>)=>{
      const edges=relations.map(link=>[order.get(link.from_id)!,order.get(link.to_id)!] as const)
      return edges.reduce((count,a,i)=>count+edges.slice(i+1).filter(b=>(a[0]-b[0])*(a[1]-b[1])<0).length,0)
    }
    const crossings=crossingCount(x),initialOrder=new Map(people.map((person,index)=>[person.id,index]))
    expect(positions.filter(v=>v.y===0).sort((a,b)=>a.x-b.x).map(v=>v.id)).toEqual(['A','B','D','E'])
    expect(positions.filter(v=>v.y===180).sort((a,b)=>a.x-b.x).map(v=>v.id)).toEqual(['C','F'])
    expect(crossings).toBe(0)
    expect(crossings).toBeLessThan(crossingCount(initialOrder))
    expect(generationLayout(people,relations)).toEqual(positions)
    expect(JSON.stringify({people,relations})).toBe(before)
  })
  it('aligns partners with the deepest ancestry in their partner component',()=>{
    const people=['P','A','B','C'].map(p),relations=[r('P','A'),partner('A','B'),r('B','C')]
    const before=JSON.stringify({people,relations}),positions=generationLayout(people,relations)
    const y=new Map(positions.map(position=>[position.id,position.y]))
    expect(y.get('P')).toBe(0)
    expect(y.get('A')).toBe(180)
    expect(y.get('B')).toBe(180)
    expect(y.get('C')).toBe(360)
    expect(generationLayout(people,relations)).toEqual(positions)
    expect(JSON.stringify({people,relations})).toBe(before)
  })
  it('aligns partner chains and uses the longest path across multiple parents',()=>{
    const people=['grandparent','parent','spouse','spouse2','child'].map(p)
    const relations=[r('grandparent','parent'),partner('parent','spouse'),partner('spouse','spouse2'),r('grandparent','child'),r('spouse2','child')]
    const positions=generationLayout(people,relations),y=new Map(positions.map(position=>[position.id,position.y]))
    expect(y.get('parent')).toBe(y.get('spouse'))
    expect(y.get('spouse')).toBe(y.get('spouse2'))
    expect(y.get('child')).toBe(Math.max(y.get('grandparent')!,y.get('spouse2')!)+180)
  })
  it('preserves every parent generation in a conflicting historical partner component',()=>{
    const people=['parent','child','other'].map(p)
    const relations=[r('parent','child'),partner('parent','other'),partner('child','other')]
    const y=new Map(generationLayout(people,relations).map(position=>[position.id,position.y]))
    expect(y.get('parent')).toBe(y.get('other'))
    expect(y.get('child')).toBe(y.get('parent')!+180)
  })
  it('keeps non-representative partner endpoints in barycenter branch ordering',()=>{
    const people=['P','A','B','D','E','E-child','B-child'].map(p)
    const relations=[r('P','A'),partner('A','B'),r('D','E'),r('B','B-child'),r('E','E-child')]
    const positions=generationLayout(people,relations),x=new Map(positions.map(position=>[position.id,position.x]))
    // B is to the right of E after the stable sweep, so its child follows E's.
    // Component-keyed edges incorrectly substitute representative A for B.
    expect(x.get('B-child')).toBeGreaterThan(x.get('E-child')!)
  })
  it('uses deterministic best-effort levels for invalid cycles',()=>{
    const people=['a','b','c','outside'].map(p),relations=[r('a','b'),r('b','a'),partner('b','c'),r('c','outside')]
    const first=generationLayout(people,relations)
    expect(generationLayout(people,relations)).toEqual(first)
    expect(first.every(position=>Number.isFinite(position.x)&&Number.isFinite(position.y))).toBe(true)
    const y=new Map(first.map(position=>[position.id,position.y]))
    expect(y.get('b')).toBe(y.get('c'))
    expect(y.get('outside')).toBe(0)
  })
  it('follows shared biological ancestors without bringing in coparents or imposing a depth limit',()=>{
    const partner:Relationship={id:'partner',from_id:'a',to_id:'partner',kind:'partner',subtype:'unspecified',note:''}
    const adoptive:Relationship={id:'adoptive',from_id:'a',to_id:'adopted-child',kind:'parent',subtype:'adoptive',note:''}
    const unspecified:Relationship={id:'unspecified',from_id:'a',to_id:'unspecified-child',kind:'parent',subtype:'unspecified',note:''}
    const relations=[r('fourth-generation','great-grandparent'),r('great-grandparent','grandparent'),r('grandparent','parent'),r('parent','a'),r('second-parent','a'),r('parent','sibling'),r('sibling','niece'),r('coparent','niece'),partner,r('partner-parent','partner'),r('unrelated','person'),adoptive,unspecified]
    expect([...focusedIds('a',relations)].sort()).toEqual(['a','fourth-generation','grandparent','great-grandparent','niece','parent','second-parent','sibling'].sort())
    expect([...focusedIds('a',[r('a','b'),r('b','c'),r('x','y')])].sort()).toEqual(['a','b','c'])
  })
  it('focuses three generations of blood relations, including nieces and nephews, but excludes partners',()=>{
    const partner:Relationship={id:'partner',from_id:'a',to_id:'partner',kind:'partner',subtype:'unspecified',note:''}
    const adoptive:Relationship={id:'adoptive',from_id:'a',to_id:'adopted-child',kind:'parent',subtype:'adoptive',note:''}
    const unspecified:Relationship={id:'unspecified',from_id:'a',to_id:'unspecified-child',kind:'parent',subtype:'unspecified',note:''}
    const relations=[r('great-grandparent','grandparent'),r('grandparent','parent'),r('parent','a'),r('second-parent','a'),r('parent','sibling'),r('sibling','niece'),partner,r('partner-parent','partner'),r('unrelated','person'),adoptive,unspecified]
    expect([...focusedIds('a',relations,3)].sort()).toEqual(['a','grandparent','great-grandparent','niece','parent','second-parent','sibling'].sort())
    expect([...focusedIds('a',[r('a','b'),r('b','c'),r('x','y')],3)].sort()).toEqual(['a','b','c'])
  })
  it('includes half-siblings and their descendants through shared ancestors, not through an unrelated co-parent',()=>{
    const relations=[r('father','me'),r('father','half-sibling'),r('other-parent','half-sibling'),r('other-parent','non-relative'),r('half-sibling','niece'),partner('me','partner')]
    expect([...focusedIds('me',relations,3)].sort()).toEqual(['father','half-sibling','me','niece'].sort())
    expect([...focusedIds('me',relations,2)].sort()).toEqual(['father','half-sibling','me'].sort())
  })
})

import {autoLayout} from './layout'
describe('configurable layout',()=>{
 it('honors spacing and leaves inputs intact',()=>{
  const people=[p('a'),p('b'),p('c')],relations=[r('a','c'),r('b','c')]
  const result=autoLayout(people,relations,{mode:'generations',horizontal:340,vertical:250,attraction:50})
  expect(result).toEqual([{id:'a',x:0,y:0},{id:'b',x:340,y:0},{id:'c',x:0,y:250}])
  expect(people.every(x=>x.position.x===0&&x.position.y===0)).toBe(true)
 })
 it('returns finite deterministic organic positions including isolated people',()=>{
  const people=[p('a'),p('b'),p('c'),p('isolated')],relations=[r('a','c'),r('b','c')]
  const options={mode:'organic' as const,horizontal:300,vertical:180,attraction:50}
  const result=autoLayout(people,relations,options)
  expect(result).toEqual(autoLayout(people,relations,options))
  expect(result.every(x=>Number.isFinite(x.x)&&Number.isFinite(x.y))).toBe(true)
  expect(new Set(result.map(x=>x.x+':'+x.y)).size).toBe(4)
 })

})

import {autoGraphLayout} from './layout'
import type {Graph} from './types'
describe('mixed graph layout',()=>{
 it('includes materials in both algorithms, without changing domain IDs or source data',()=>{
  const graph:Graph={id:'test',name:'Test',revision:0,people:[p('a'),p('b')],relationships:[r('a','b')],deleted_people:[],can_undo:false,can_redo:false,records:[{id:'event',kind:'event',title:'Wedding',description:'',date:null,people:['a','b'],asset_hash:null,original_name:'',links:[],faces:[],claim_key:'',claim_status:'unverified'}],deleted_records:[],layouts:[]}
  const before=JSON.stringify(graph)
  const options={mode:'generations' as const,horizontal:300,vertical:180,attraction:50}
  expect(autoGraphLayout(graph,true,options)).toEqual([{id:'a',x:0,y:0},{id:'b',x:0,y:180},{id:'r:event',x:300,y:90}])
  expect(autoGraphLayout(graph,false,options).length).toBe(2)
  const organic=autoGraphLayout(graph,true,{...options,mode:'organic'})
  expect(organic.map(p=>p.id)).toEqual(['a','b','r:event'])
  expect(organic.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y))).toBe(true)
  expect(JSON.stringify(graph)).toBe(before)
 })
 it('places linked materials beside a shared generation and cross-generation materials between generations',()=>{
  const graph:Graph={id:'test',name:'Test',revision:0,people:[p('a'),p('b'),p('child')],relationships:[r('a','child'),r('b','child')],deleted_people:[],can_undo:false,can_redo:false,records:[
   {id:'same',kind:'event',title:'Shared generation',description:'',date:null,people:['a','b'],asset_hash:null,original_name:'',links:[],faces:[],claim_key:'',claim_status:'unverified'},
   {id:'cross',kind:'document',title:'Cross generation',description:'',date:null,people:['a','child'],asset_hash:null,original_name:'',links:[],faces:[],claim_key:'',claim_status:'unverified'},
   {id:'unlinked',kind:'story',title:'Unlinked',description:'',date:null,people:[],asset_hash:null,original_name:'',links:[],faces:[],claim_key:'',claim_status:'unverified'}
  ],deleted_records:[],layouts:[]}
  const options={mode:'generations' as const,horizontal:300,vertical:180,attraction:50}
  const expected=[{id:'a',x:0,y:0},{id:'b',x:300,y:0},{id:'child',x:0,y:180},{id:'r:same',x:600,y:0},{id:'r:cross',x:600,y:90},{id:'r:unlinked',x:0,y:360}]
  expect(autoGraphLayout(graph,true,options)).toEqual(expected)
  expect(autoGraphLayout(graph,true,options)).toEqual(expected)
 })
 it('uses custom person-record links and propagates people generations through record links',()=>{
  const graph:Graph={id:'test',name:'Test',revision:0,people:[p('parent'),p('child')],relationships:[r('parent','child')],deleted_people:[],can_undo:false,can_redo:false,records:[
   {id:'custom-linked',kind:'document',title:'Custom linked',description:'',date:null,people:[],asset_hash:null,original_name:'',links:[{target_id:'inherited',kind:'related',note:''}],faces:[],claim_key:'',claim_status:'unverified'},
   {id:'inherited',kind:'story',title:'Inherited',description:'',date:null,people:[],asset_hash:null,original_name:'',links:[],faces:[],claim_key:'',claim_status:'unverified'}
  ],deleted_records:[],layouts:[],custom_links:[{id:'custom-link',type_id:'type',from_kind:'person',from_id:'parent',to_kind:'record',to_id:'custom-linked',note:''}]}
  const options={mode:'generations' as const,horizontal:300,vertical:180,attraction:50}
  expect(autoGraphLayout(graph,true,options)).toEqual([
   {id:'parent',x:0,y:0},{id:'child',x:0,y:180},
   {id:'r:custom-linked',x:300,y:0},{id:'r:inherited',x:600,y:0}
  ])
 })
})

import {forceLayout} from './organicLayout'
describe('weighted free 2D force layout',()=>{
 it('places partner pairs close without overlaps or generation rows and remains deterministic',()=>{
  const ids=['a','b','c','d','e','f','g','h'],links=[
   {a:'a',b:'b',kind:'partner' as const},{a:'a',b:'c',kind:'parent' as const},{a:'b',b:'c',kind:'parent' as const},
   {a:'d',b:'e',kind:'partner' as const},{a:'d',b:'f',kind:'parent' as const},{a:'e',b:'f',kind:'parent' as const},
   {a:'c',b:'g',kind:'material' as const},{a:'f',b:'g',kind:'custom' as const}
  ]
  const opts={horizontal:230,vertical:130,attraction:50,partnerAttraction:90,kinAttraction:55}
  const result=forceLayout(ids,links,opts)
  expect(forceLayout(ids,links,opts)).toEqual(result)
  expect(result.map(p=>p.id)).toEqual(ids)
  expect(new Set(result.map(p=>p.y)).size).toBeGreaterThan(3)
  result.forEach((p,i)=>result.slice(i+1).forEach(q=>expect(Math.abs(p.x-q.x)>=230||Math.abs(p.y-q.y)>=130).toBe(true)))
  expect(forceLayout(ids,links,{...opts,partnerAttraction:0})).not.toEqual(result)
  const byId=new Map(result.map(p=>[p.id,p]))
  const distances=links.map(l=>({kind:l.kind,d:Math.hypot(byId.get(l.a)!.x-byId.get(l.b)!.x,byId.get(l.a)!.y-byId.get(l.b)!.y)}))
  expect(Math.max(...distances.filter(l=>l.kind==='partner').map(l=>l.d))).toBeLessThan(Math.min(...distances.filter(l=>l.kind==='parent').map(l=>l.d)))
 })
 it('preserves isolated nodes and handles empty, single and oversized input',()=>{
  const opts={horizontal:300,vertical:180,attraction:50}
  expect(forceLayout([],[],opts)).toEqual([])
  expect(forceLayout(['a'],[],opts)).toEqual([{id:'a',x:0,y:0}])
  expect(()=>forceLayout(Array.from({length:251},(_,i)=>String(i)),[],opts)).toThrow()
 })
})
