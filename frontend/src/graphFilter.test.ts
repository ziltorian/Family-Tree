import {describe,it,expect} from 'vitest'
import {graphProjection} from './graphFilter'
import type {Graph} from './types'
describe('unified graph filters',()=>{it('filters kinds, custom type and related material without changing archive',()=>{
 const g={people:[{id:'a'},{id:'b'},{id:'c'}],relationships:[{kind:'parent',subtype:'biological',from_id:'a',to_id:'b'},{kind:'parent',subtype:'biological',from_id:'b',to_id:'c'}],records:[{id:'1',kind:'place',people:['b']},{id:'2',kind:'custom',custom_type_id:'pet',people:['c']},{id:'3',kind:'custom',custom_type_id:'pet',people:['a']}],custom_links:[]} as unknown as Graph
 expect(graphProjection(g,'a',1,true,'all',100).graph.records.map(r=>r.id)).toEqual(['1','3'])
 expect(graphProjection(g,null,3,true,'type:pet',1).total).toBe(2)
 expect(graphProjection(g,null,3,true,'place',100).graph.records.map(r=>r.id)).toEqual(['1'])
 expect(g.records).toHaveLength(3)
})})
