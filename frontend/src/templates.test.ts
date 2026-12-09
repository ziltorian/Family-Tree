import {describe,it,expect} from 'vitest'
import {templates,availableTemplates} from './templates'
import type {Graph} from './types'
describe('template library',()=>{
 it('uses distinct stable IDs and does not overwrite renamed, retired or same-name types',()=>{
  expect(new Set(templates.map(t=>t.id)).size).toBe(templates.length)
  const t=templates[0]
  const graph={types:[{id:t.id,...t.definition,name:'Renamed',retired:true,usage_count:1}]} as Graph
  expect(availableTemplates(graph).some(x=>x.id===t.id)).toBe(false)
  const other={types:[{id:'another',...t.definition,usage_count:0}]} as Graph
  expect(availableTemplates(other).some(x=>x.id===t.id)).toBe(false)
 })
})
