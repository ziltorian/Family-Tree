import {useMemo,useState} from 'react'
import type {Graph,Mutation} from './types'
import {personName} from './types'
import {discoverFamilyGroups} from './familyGroups'
import {groupColors} from './groups'
import {HelpTip} from './HelpTip'
export function FamilyGroupSuggestions({graph,busy,mutate}:{graph:Graph;busy:boolean;mutate:(m:Mutation)=>Promise<boolean>}){
 const [open,setOpen]=useState(false)
 const result=useMemo(()=>open?discoverFamilyGroups(graph):null,[open,graph])
 const people=useMemo(()=>new Map(graph.people.map(p=>['p:'+p.id,personName(p)])),[graph.people])
 return <section className="family-group-suggestions">
  <div className="help-row"><button type="button" disabled={busy} onClick={()=>setOpen(v=>!v)}>{open?'Скрыть предложения':'Найти семейные группы'}</button><HelpTip label="Семейные группы" text="Предлагает группы по записанному родству и брачным связям. Не доказывает отсутствие родства. Общие потомки могут входить в обе ветви."/></div>
  {result&&<div className="family-group-results">
   <p className="muted">Предпросмотр без записи. Сохранение создаёт обычную тематическую группу людей. Координаты и связи сохраняются.</p>
   {result.limited&&<p className="muted">Часть предложений не рассчитана или превышает предел 500 участников. Большие группы требуют отдельной обработки.</p>}
   {!result.suggestions.length&&<p>Нет новых групп по известным связям.</p>}
   {result.suggestions.map(s=><article className="family-group-proposal" key={s.key}>
    <strong><span style={{color:groupColors[s.value.color]}}>● </span>{s.value.name}</strong><small>{s.value.members.length} человек · {s.reason}</small>
    <details><summary>Участники ({s.value.members.length})</summary><ul>{s.value.members.map(id=><li key={id}>{people.get(id)||id}</li>)}</ul></details>
    <button type="button" disabled={busy} onClick={()=>void mutate({op:'add_view',id:crypto.randomUUID(),view:s.value})}>Сохранить предложенную группу</button>
   </article>)}
  </div>}
 </section>
}
