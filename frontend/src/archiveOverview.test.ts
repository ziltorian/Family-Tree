import {describe,it,expect} from 'vitest'
import {overviewGroups,aggregateEndpoints} from './archiveOverview'
import type {Graph} from './types'
describe('semantic overview',()=>{it('groups visible members once and aggregates only projection edges',()=>{
 const g={people:[{id:'a',family_name:'A'},{id:'b'},{id:'c'}],relationships:[{from_id:'a',to_id:'b',kind:'partner'}],records:[{id:'event',kind:'event',people:['a']},{id:'photo1',kind:'photo',people:[]},{id:'photo2',kind:'photo',people:[]}],saved_views:[{id:'theme',kind:'group',name:'Group',members:['p:c','r:photo1','r:missing']}],custom_links:[]} as unknown as Graph
 const before=JSON.stringify(g),groups=overviewGroups(g)
 expect(groups.find(x=>x.kind==='family')?.members).toEqual(['a','b','r:event'])
 expect(groups.find(x=>x.kind==='theme')?.members).toEqual(['c','r:photo1'])
 expect(new Set(groups.flatMap(g=>g.members)).size).toBe(5)
 expect(aggregateEndpoints([{id:'1',source:'a',target:'c'},{id:'2',source:'b',target:'c'},{id:'3',source:'a',target:'b'}],groups)).toMatchObject([{count:2}])
 expect(JSON.stringify(g)).toBe(before)
})})
