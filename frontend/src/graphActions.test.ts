import {describe,it,expect} from 'vitest'
import {removeGraphEdge} from './graphActions'
import type {Graph} from './types'
describe('remove persisted graph edges',()=>{it('removes only the selected edge and associated face annotations',()=>{
 const g={relationships:[{id:'parent'}],custom_links:[{id:'custom'}],records:[{id:'record',people:['a','b'],faces:[{person_id:'a'},{person_id:'b'}],links:[{target_id:'target',kind:'source',note:''},{target_id:'target',kind:'place',note:''}]}]} as unknown as Graph
 const before=JSON.stringify(g)
 expect(removeGraphEdge(g,'parent')).toEqual({op:'delete_relationship',id:'parent'})
 expect(removeGraphEdge(g,'custom:custom')).toEqual({op:'delete_custom_link',id:'custom'})
 expect(removeGraphEdge(g,'person:record:a')).toMatchObject({op:'update_record',record:{people:['b'],faces:[{person_id:'b'}]}})
 expect(removeGraphEdge(g,'link:record:target:source')).toMatchObject({op:'update_record',record:{links:[{target_id:'target',kind:'place',note:''}]}})
 expect(removeGraphEdge(g,'derived:unknown')).toBeNull()
 expect(JSON.stringify(g)).toBe(before)
})})
