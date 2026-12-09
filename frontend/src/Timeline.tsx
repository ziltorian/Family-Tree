import {useMemo,useState} from 'react'
import type {DateValue,Graph} from './types'
import {chronologicalKey} from './dateSemantics'
import {personName,dateLabel,recordTypeLabel} from './types'
type Entry={id:string;type:string;label:string;date:DateValue;personIds:string[];recordId?:string;personId?:string}
// Sort known boundaries and strict standalone year/month. Do not invent a day for display.
export const sortKey=chronologicalKey
export function entries(graph:Graph):Entry[]{
  const result:Entry[]=[]
  for(const p of graph.people){
    for(const [type,d] of [['Рождение',p.birth],['Смерть',p.death]] as const)
      if(d)result.push({id:p.id+type,type,label:personName(p),date:d,personIds:[p.id],personId:p.id})
  }
  for(const r of graph.records)
    if(r.date)result.push({id:r.id,type:recordTypeLabel(graph,r),label:r.title,date:r.date,personIds:r.people,recordId:r.id})
  return result.sort((a,b)=>(sortKey(a.date)||'99999').localeCompare(sortKey(b.date)||'99999')||a.label.localeCompare(b.label))
}
export function Timeline({graph,selected,onPerson,onRecord}:{graph:Graph;selected:string|null;onPerson:(id:string)=>void;onRecord:(id:string)=>void}){
 const [only,setOnly]=useState(false)
 const [query,setQuery]=useState('')
 const data=useMemo(()=>entries(graph),[graph])
 const shown=data.filter(e=>(!only||!selected||e.personIds.includes(selected))&&[e.type,e.label,dateLabel(e.date)].join(' ').toLocaleLowerCase().includes(query.toLocaleLowerCase()))
 return <section className="timeline"><div className="record-toolbar"><input placeholder="Поиск по хронологии" value={query} onChange={e=>setQuery(e.target.value)}/><label><input type="checkbox" disabled={!selected} checked={only} onChange={e=>setOnly(e.target.checked)}/> Выбранный человек</label></div>
 <p className="muted">Приблизительные даты с календарным ориентиром участвуют в сортировке, но не становятся точными. Текст без ориентира — отдельной группой.</p>
 {['dated','unknown'].map(group=><section key={group}><h2>{group==='dated'?'Хронология':'Без определённой даты'}</h2>
 {shown.filter(e=>!!sortKey(e.date)===(group==='dated')).map(e=><button className="timeline-item" key={e.id} onClick={()=>e.recordId?onRecord(e.recordId):onPerson(e.personId!)}>
 <span>{dateLabel(e.date)||'Неизвестно'}</span><div><small>{e.type}</small><strong>{e.label}</strong>{e.date.precision==='range'&&e.date.end&&<small>До {e.date.end}</small>}</div></button>)}</section>)}
 {!shown.length&&<p>Нет дат для выбранного фильтра.</p>}</section>
}
