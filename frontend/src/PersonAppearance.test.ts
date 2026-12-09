import {describe,expect,it} from 'vitest'
import type {Person} from './types'
import {avatarStyle} from './PersonAppearance'

const person=(avatar_color?:Person['avatar_color']):Person=>({id:'stable-person-id',given_names:'Анна',family_name:'Тестова',aliases:[],birth:null,death:null,notes:'',fields:[],position:{x:0,y:0},avatar_color})

describe('shared person avatar appearance',()=>{
 it.each([
  ['green','#dcece4','#285f50'],['blue','#dceaf3','#245775'],['purple','#e9e0f2','#60447a'],['orange','#f6e5d5','#75491d'],['gray','#e5e8e8','#485358'],
 ] as const)('maps saved %s to its shared accessible pair',(_id,background,foreground)=>{
  expect(avatarStyle(person(_id))).toMatchObject({'--avatar-bg':background,'--avatar-fg':foreground})
 })
 it('uses the deterministic UUID color when the saved value is null or absent',()=>{
  expect(avatarStyle(person(null))).toEqual(avatarStyle(person(undefined)))
  expect(avatarStyle(person(null))['--avatar-bg']).toMatch(/^hsl\(\d+ 34% 42%\)$/)
 })
})
