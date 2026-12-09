import {HelpTip} from './HelpTip'
import {useState} from 'react'
import type {Graph,Person,PersonInput,Mutation} from './types'
import {personName,dateLabel,lifeLabel} from './types'
import {api} from './api'
const scalars=['display_label','given_names','patronymic','family_name','birth_family_name','birth','death','life_status'] as const
const labels:Record<typeof scalars[number],string>={display_label:'Подпись',given_names:'Имя',patronymic:'Отчество',family_name:'Фамилия',birth_family_name:'Фамилия при рождении',birth:'Рождение',death:'Смерть',life_status:'Жизненный статус'}
function text(value:unknown){return value==null||value===''?'—':typeof value==='object'?dateLabel(value as PersonInput['birth']):String(value)}
function unique<T>(values:T[]){return Array.from(new Map(values.map(v=>[JSON.stringify(v),v])).values())}
function compose(target:Person,source:Person,choice:Partial<Record<typeof scalars[number],'target'|'source'>>):PersonInput{
 const {id,position,avatar_color,...person}=target
 for(const key of scalars){
  const val=choice[key]==='source'?source[key]:target[key]
  Object.assign(person,{[key]:val})
 }
 person.aliases=unique([...target.aliases,...source.aliases,...(personName(source)!==personName(person)?[personName(source)]:[])])
 person.name_history=unique([...(target.name_history||[]),...(source.name_history||[])])
 person.fields=unique([...target.fields,...source.fields])
 if(source.notes&&source.notes!==target.notes)person.notes=[target.notes,'Заметки из объединяемой карточки: '+personName(source),source.notes].filter(Boolean).join('\n\n')
 return person
}
export function MergePeople({graph,target,busy,mutate,onClose}:{graph:Graph;target:Person;busy:boolean;mutate:(m:Mutation)=>Promise<boolean>;onClose:()=>void}){
 const [sourceId,setSourceId]=useState(''),[choice,setChoice]=useState<Partial<Record<typeof scalars[number],'target'|'source'>>>({})
 const [preview,setPreview]=useState<{rows:Record<string,number>;folded_edges:number;warnings:string[];revision:number;payload:Extract<Mutation,{op:'merge_person'}>}|null>(null)
 const [working,setWorking]=useState(false),[error,setError]=useState('')
 const source=graph.people.find(p=>p.id===sourceId)
 async function prepare(){
  if(!source||busy||working)return
  setWorking(true);setError('');setPreview(null)
  try{
   const payload={op:'merge_person' as const,id:target.id,source_id:source.id,person:compose(target,source,choice)}
   const result=await api.mergePreview(graph.id,{...payload,command_id:crypto.randomUUID(),expected_revision:graph.revision})
   setPreview({...result,revision:graph.revision,payload})
  }catch(e){setError(e instanceof Error?e.message:'Не удалось подготовить объединение')}finally{setWorking(false)}
 }
 return <section className="person-form"><div className="help-row"><h3>Объединить карточки людей</h3><HelpTip label="Объединение людей" text="Используйте только для двух карточек одного человека. Сравните поля и предупреждения; операцию можно отменить целиком через Undo."/></div><p className="muted">Сохраняется карточка «{personName(target)}». Выберите дубликат и проверьте каждое различие. Автоматического установления личности нет.</p>
 <label>Дубликат<select value={sourceId} disabled={busy||working} onChange={e=>{setSourceId(e.target.value);setChoice({});setPreview(null)}}><option value="">Выберите человека</option>{graph.people.filter(p=>p.id!==target.id).map(p=><option key={p.id} value={p.id}>{personName(p)} · {dateLabel(p.birth)||'дата неизвестна'}</option>)}</select></label>
 {source&&<><p>Поля с отличиями:</p>{scalars.filter(k=>JSON.stringify(target[k])!==JSON.stringify(source[k])).map(k=><label key={k}>{labels[k]}<select disabled={busy||working} value={choice[k]||'target'} onChange={e=>{setChoice({...choice,[k]:e.target.value as 'target'|'source'});setPreview(null)}}><option value="target">Основная: {k==='life_status'?lifeLabel(target):text(target[k])}</option><option value="source">Дубликат: {k==='life_status'?lifeLabel(source):text(source[k])}</option></select></label>)}<p>Имена-синонимы, история имён, поля и заметки объединяются без автоматической замены; сервер проверяет ограничения. Исходная карточка остаётся в удалённых. Для отмены всего объединения используйте Undo, а не обычное восстановление.</p></>}
 {error&&<p role="alert">{error}</p>}
 <button disabled={!source||working||busy} onClick={()=>void prepare()}>Предпросмотр объединения</button>
 {preview&&<div><h3>Изменяемые записи</h3>{Object.entries(preview.rows).map(([k,v])=><p key={k}>{({people:'Люди',records:'Материалы',relationships:'Родственные связи',custom_links:'Произвольные связи',layouts:'Раскладки',saved_views:'Сохранённые представления'} as Record<string,string>)[k]||k}: {v}</p>)}<p>Совпадающих связей: {preview.folded_edges}</p>{!!preview.warnings?.length&&<ul>{preview.warnings.map((warning,i)=><li key={i}>{warning}</li>)}</ul>}<p className="muted">Исследовательские предложения и задания не переписываются; проверьте их после объединения.</p><button className="primary" disabled={busy||working||preview.revision!==graph.revision} onClick={async()=>{if(confirm('Объединить выбранные карточки? Доступна отмена всей операции.')&&await mutate(preview.payload))onClose()}}>Объединить</button></div>}
 <button disabled={busy||working} onClick={onClose}>Отмена</button>
 </section>
}
