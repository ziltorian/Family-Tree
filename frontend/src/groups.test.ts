import {describe,it,expect} from 'vitest'
import {groupProjection} from './groups'
import type {Group} from './groups'
describe('group projection',()=>{it('keeps the center and aggregates crossing edges without modifying the original',()=>{
 const d=new Map([['p:a',0],['r:b',1],['r:c',1]])
 const edges=[{id:'1',from:'p:a',to:'r:b',category:'related',label:'link',note:''},{id:'2',from:'p:a',to:'r:c',category:'related',label:'link',note:''}]
 const g:Group={id:'x',kind:'group',name:'Album',color:'blue',members:['p:a','r:b','r:c']}
 const result=groupProjection(d,edges,[g],new Set(['x']),'p:a')
 expect([...result.visible.keys()]).toEqual(['p:a','g:x'])
 expect(result.edges[0].edges.length).toBe(2)
 expect(d.size).toBe(3)
 expect(groupProjection(d,edges,[g],new Set(),'p:a').visible.size).toBe(3)
})})
