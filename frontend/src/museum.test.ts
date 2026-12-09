import {describe,it,expect} from 'vitest'
import {anniversaryRecords,exactYear,moments} from './museum'
import {emptyPerson} from './types'
import type {Graph,ArchiveRecord} from './types'
const p={...emptyPerson(),id:'a',position:{x:0,y:0},birth:{precision:'year' as const,original_text:'1940',start:null,end:null}}
const r:ArchiveRecord={id:'x',kind:'event',title:'Wedding',description:'',date:{precision:'exact',original_text:'1970-06-15',start:'1970-06-15',end:null},people:['a'],asset_hash:null,original_name:'',links:[],faces:[],claim_key:'',claim_status:'unverified'}
const g:Graph={id:'a',name:'Example',revision:0,people:[p],records:[r],relationships:[],deleted_people:[],deleted_records:[],layouts:[],can_undo:false,can_redo:false}
describe('museum projection',()=>{it('reads exact anniversaries and recorded life moments',()=>{
 expect(anniversaryRecords(g,'06-15')).toEqual([r])
 expect(anniversaryRecords(g,'06-16')).toEqual([])
 expect(moments(g,p).map(m=>m.title)).toEqual(['Рождение','Wedding'])
 expect(exactYear(p.birth)).toBe(1940)
 expect(exactYear({...p.birth,precision:'about'})).toBeNull()
})})
