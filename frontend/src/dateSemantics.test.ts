import {describe,it,expect} from 'vitest'
import {calendarBounds,calendarUnit,calendarLabel,anchorYear,dateYearBounds,chronologicalKey} from './dateSemantics'
import {dateLabel,emptyPerson} from './types'
import {buildKnowledge,yearRange,historicalState} from './knowledge'
import {markerYear,exactYear} from './museum'
import type {DateValue,Graph} from './types'
describe('partial calendar dates',()=>{
 it('represents a year or month as a period without presenting its first day as a fact',()=>{
  const y:DateValue={precision:'year',original_text:'',...calendarBounds('1970','year')}
  const m:DateValue={precision:'month',original_text:'',...calendarBounds('2000-02','month')}
  expect(y.start).toBe('1970-01-01');expect(y.end).toBe('1970-12-31')
  expect(dateLabel(y)).toBe('1970');expect(dateYearBounds(y)).toEqual([1970,1970])
  expect(m.end).toBe('2000-02-29');expect(dateLabel(m)).toBe('2000-02')
  expect(calendarBounds('1900-02','month').end).toBe('1900-02-28')
  expect(calendarBounds('1900-02-29','day').start).toBeNull()
  expect(calendarBounds('0000','year').start).toBeNull()
 })
 it('keeps the approximate year usable for chronology without treating it as a hard bound',()=>{
  const d:DateValue={precision:'about',original_text:'Бабушка говорила, что около 1970 года',...calendarBounds('1970','year')}
  expect(calendarUnit(d)).toBe('year');expect(calendarLabel(d)).toBe('≈ 1970')
  expect(dateLabel(d)).toBe('≈ 1970 · Исходная запись: '+d.original_text);expect(chronologicalKey(d)).toBe('1970')
  expect(anchorYear(d)).toBe(1970);expect(dateYearBounds(d)).toEqual([null,null])
  expect(markerYear(d)).toBe(1970);expect(exactYear(d)).toBeNull()
  const g={people:[{...emptyPerson(),id:'a',birth:d}],records:[],relationships:[],custom_links:[]} as unknown as Graph
  const index=buildKnowledge(g)
  expect(yearRange(index)[0]).toBe(1970)
  expect(historicalState(index.nodes.get('p:a')!,1960)).toBe('uncertain')
  expect(anchorYear({...d,start:null,end:null})).toBeNull()
 })
 it('reads old strict numeric year/month but not arbitrary calendar wording',()=>{
  expect(anchorYear({precision:'year',original_text:'1970',start:null,end:null})).toBe(1970)
  expect(anchorYear({precision:'month',original_text:'1970-05',start:null,end:null})).toBe(1970)
  expect(anchorYear({precision:'about',original_text:'около 753 года от основания Рима',start:null,end:null})).toBeNull()
 })
})

it('retains calendar granularity for approximate month and full date and bounded ranges',()=>{
 const month:DateValue={precision:'about',original_text:'family account',...calendarBounds('1970-02','month')}
 expect(calendarUnit(month)).toBe('month')
 expect(calendarLabel(month)).toBe('≈ 1970-02')
 expect(chronologicalKey(month)).toBe('1970-02')
 const day:DateValue={precision:'about',original_text:'old calendar testimony',...calendarBounds('2026-03-03','day')}
 expect(calendarUnit(day)).toBe('day');expect(calendarLabel(day)).toBe('≈ 2026-03-03')
 expect(dateYearBounds({...month,precision:'before'})).toEqual([null,1970])
 expect(dateYearBounds({...month,precision:'after'})).toEqual([1970,null])
})

it('does not hide a corrected calendar orientation or collapse a legacy interval',()=>{
 const d:DateValue={precision:'year',original_text:'1970',...calendarBounds('1980','year')}
 expect(dateLabel(d)).toBe('1980 · Исходная запись: 1970')
 expect(chronologicalKey(d)).toBe('1980')
 expect(dateYearBounds({...d,end:'1982-12-31'})).toEqual([1980,1982])
 expect(calendarLabel({...d,end:'1982-12-31'})).toBe('1980 — 1982')
 expect(dateLabel({precision:'unknown',original_text:'Не установлено',start:null,end:null})).toBe('Неизвестно · Исходная запись: Не установлено')
})

it('retains a legacy end-only calendar boundary without inventing a start',()=>{
 const d:DateValue={precision:'before',original_text:'Archive note',start:null,end:'1970-06-15'}
 expect(calendarUnit(d)).toBe('day')
 expect(calendarLabel(d)).toBe('До 1970-06-15')
 expect(chronologicalKey(d)).toBe('1970-06-15')
 expect(dateYearBounds(d)).toEqual([null,1970])
})
