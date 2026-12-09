import type {Person} from './types'
import {personName} from './types'

export function portraitInitials(person:Person):string{
 return personName(person).trim().split(/\s+/).filter(Boolean).slice(0,2).map(part=>Array.from(part)[0].toLocaleUpperCase()).join('')||'?'
}
export function portraitHue(id:string):number{
 let hash=2166136261
 for(const char of id)hash=Math.imul(hash^char.charCodeAt(0),16777619)
 return (hash>>>0)%360
}
