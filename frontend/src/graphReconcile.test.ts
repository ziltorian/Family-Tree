import {describe,it,expect} from 'vitest'
import {reconcileGraph} from './graphReconcile'
import type {Graph} from './types'
describe('snapshot reconciliation',()=>{it('retains unchanged row identity, replaces updates and never keeps removed rows',()=>{
 const old={id:'p',revision:1,people:[{id:'a',given_names:'A'},{id:'b',given_names:'B'},{id:'c'}],relationships:[],records:[],deleted_people:[],deleted_records:[],layouts:[]} as unknown as Graph
 const next=structuredClone(old);next.revision=2;next.people[1].given_names='Changed';next.people.pop()
 const result=reconcileGraph(old,next)
 expect(result.people[0]).toBe(old.people[0]);expect(result.people[1]).toBe(next.people[1])
 expect(result.people).toHaveLength(2);expect(result.records).toBe(old.records)
 expect(result.revision).toBe(2);expect(old.people).toHaveLength(3)
 expect(reconcileGraph(old,{...next,id:'other'}).people).toBe(next.people)
})})
