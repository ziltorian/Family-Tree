import type {DateValue} from './types'
export type CalendarUnit='year'|'month'|'day'
const yearPattern=/^\d{4}$/
const monthPattern=/^\d{4}-(0[1-9]|1[0-2])$/
const dayPattern=/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/
const validYear=(s:string)=>yearPattern.test(s)&&Number(s)>0
function lastDay(y:number,m:number){return [31,y%4===0&&(y%100!==0||y%400===0)?29:28,31,30,31,30,31,31,30,31,30,31][m-1]}
export function calendarBounds(raw:string,unit:CalendarUnit):Pick<DateValue,'start'|'end'>{
 const empty={start:null,end:null}
 if(unit==='year'){
  if(!/^\d{1,4}$/.test(raw)||Number(raw)<1)return empty
  const y=raw.padStart(4,'0');return {start:y+'-01-01',end:y+'-12-31'}
 }
 if(unit==='month'){
  if(!monthPattern.test(raw)||!validYear(raw.slice(0,4)))return empty
  return {start:raw+'-01',end:raw+'-'+lastDay(Number(raw.slice(0,4)),Number(raw.slice(5)))}
 }
 if(!dayPattern.test(raw)||!validYear(raw.slice(0,4))||Number(raw.slice(8))>lastDay(Number(raw.slice(0,4)),Number(raw.slice(5,7))))return empty
 return {start:raw,end:null}
}
// Only structured ISO values or strict standalone legacy values. Never
// extract a year from a free-form testimony (possibly another calendar).
export function calendarAnchor(d:DateValue|null):string|null{
 if(!d||d.precision==='unknown')return null
 const structured=d.start||d.end
 if(structured&&dayPattern.test(structured)&&calendarBounds(structured,'day').start)return structured
 const raw=d.original_text.trim()
 if(d.precision==='year'&&validYear(raw))return raw
 if(d.precision==='month'&&monthPattern.test(raw)&&validYear(raw.slice(0,4)))return raw
 return null
}
export function calendarUnit(d:DateValue):CalendarUnit{
 if(d.precision==='year')return 'year'
 if(d.precision==='month')return 'month'
 if(d.precision==='exact'||d.precision==='range')return 'day'
 const a=d.start||d.end
 if(!a)return 'year'
 if(!d.start)return 'day'
 if(d.end===a.slice(0,4)+'-12-31'&&a.endsWith('-01-01'))return 'year'
 if(d.end===calendarBounds(a.slice(0,7),'month').end&&a.endsWith('-01'))return 'month'
 return 'day'
}
export function anchorYear(d:DateValue|null):number|null{
 const anchor=calendarAnchor(d)
 return anchor?Number(anchor.slice(0,4)):null
}
export function calendarLabel(d:DateValue|null):string{
 if(!d||d.precision==='unknown')return ''
 const a=calendarAnchor(d);if(!a)return ''
 const unit=calendarUnit(d)
 const label=unit==='year'?a.slice(0,4):unit==='month'?a.slice(0,7):a
 if(d.precision==='range'&&d.end)return label+' — '+d.end
 if(d.start&&d.end&&(d.precision==='year'||d.precision==='month')&&d.start.slice(0,unit==='year'?4:7)!==d.end.slice(0,unit==='year'?4:7))return label+' — '+d.end.slice(0,unit==='year'?4:7)
 return (d.precision==='about'?'≈ ':d.precision==='before'?'До ':d.precision==='after'?'После ':'')+label
}
export function chronologicalKey(d:DateValue|null):string|null{
 const a=calendarAnchor(d);if(!a||!d)return null
 const unit=calendarUnit(d)
 return unit==='year'?a.slice(0,4):unit==='month'?a.slice(0,7):a
}
export function dateYearBounds(d:DateValue|null):[number|null,number|null]{
 if(!d||d.precision==='unknown'||d.precision==='about')return [null,null]
 const a=anchorYear(d),end=d.end&&dayPattern.test(d.end)&&calendarBounds(d.end,'day').start?Number(d.end.slice(0,4)):null
 if(d.precision==='before')return [null,end??a]
 if(d.precision==='after')return [a,null]
 if(d.precision==='range')return [d.start?a:null,end]
 // Old/API records may contain noncanonical intervals. Do not collapse
 // a multi-year interval to its first year just because of the precision tag.
 if(d.precision==='year'||d.precision==='month')return [a,end??a]
 return [a,a]
}
