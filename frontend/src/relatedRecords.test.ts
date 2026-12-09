import {describe,it,expect} from 'vitest'
import {relatedRecordIds} from './relatedRecords'
import type {Graph} from './types'
describe('direct material associations',()=>{it('includes both custom directions and excludes unrelated and deleted records',()=>{
 const g={records:[{id:'a',people:['p']},{id:'b',people:[]},{id:'c',people:[]},{id:'d',people:[]}],custom_links:[{from_kind:'person',from_id:'p',to_kind:'record',to_id:'b'},{from_kind:'record',from_id:'c',to_kind:'person',to_id:'p'},{from_kind:'person',from_id:'p',to_kind:'record',to_id:'deleted'}]} as unknown as Graph
 expect([...relatedRecordIds(g,new Set(['p']))]).toEqual(['a','b','c'])
})})
