import {describe,it,expect} from 'vitest'
import {parseWiki,wikiToken,wikiTargets} from './wiki'
const id='p:12345678-1234-4234-8234-123456789abc'
describe('typed internal links',()=>{it('preserves prose, deduplicates references, never guesses by name',()=>{
 const text='Работал с '+wikiToken(id,'Иван')+' и '+wikiToken(id,'Старое имя')+' [[Неизвестный]]'
 expect(wikiTargets(text)).toEqual([id])
 expect(parseWiki(text)[1]).toEqual({target:id,text:'Иван'})
 expect(parseWiki('[[Неизвестный]]')).toEqual([{text:'[[Неизвестный]]'}])
 expect(wikiTargets('<script>alert(1)</script>')).toEqual([])
})})
