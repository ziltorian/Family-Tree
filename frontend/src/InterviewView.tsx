import {useEffect,useState} from 'react'
import type {Graph,Mutation} from './types'
import {personName,dateLabel} from './types'
import {DateEditor} from './PersonForm'
import {interviewQuestions,interviewRecord} from './interview'
import type {InterviewDraft} from './interview'
export function InterviewView({graph,selected,busy,onDraft,mutate,onExplore}:{graph:Graph;selected:string|null;busy:boolean;onDraft:(v:boolean)=>void;mutate:(m:Mutation)=>Promise<boolean>;onExplore:(id:string)=>void}){
 const [draft,setDraft]=useState<InterviewDraft|null>(null)
 const [error,setError]=useState('')
 const [saving,setSaving]=useState(false)
 useEffect(()=>{onDraft(!!draft)},[!!draft,onDraft])
 useEffect(()=>()=>onDraft(false),[onDraft])
 function start(){
  const p=graph.people.find(p=>p.id===selected)||graph.people[0]
  setDraft({personId:p?.id||'',personTitle:p?personName(p):'',title:'Семейное интервью',date:null,answers:interviewQuestions.map(question=>({question,answer:''})),audioId:'',notes:'',consent:false})
 }
 const interviews=graph.records.filter(r=>r.kind==='story'&&r.description.startsWith('Интервью. Рассказчик: '))
 function patch(p:Partial<InterviewDraft>){setDraft(d=>d?{...d,...p}:null)}
 async function save(){
  if(!draft||saving||busy)return
  setError('')
  try{
   if(!graph.people.some(p=>p.id===draft.personId))throw Error('Выберите существующего рассказчика')
   if(draft.audioId&&!graph.records.some(r=>r.id===draft.audioId&&['audio','video'].includes(r.kind)))throw Error('Запись недоступна')
   const record=interviewRecord(draft)
   setSaving(true)
   if(await mutate({op:'add_record',id:crypto.randomUUID(),record}))setDraft(null)
  }catch(e){setError(e instanceof Error?e.message:'Не удалось сохранить интервью')}finally{setSaving(false)}
 }
 return <section className="interview-view"><h3>Интервью с родственниками</h3><p className="muted">Сохраните рассказ человека его собственными словами. Можно заранее импортировать аудиозапись или видео в «Материалы» и прикрепить к интервью. Ответы не создают автоматически людей, связи или доказанные факты.</p>
 {!draft&&<button className="primary" disabled={busy||!graph.people.length} onClick={start}>+ Новое интервью</button>}
 {!graph.people.length&&<p>Сначала добавьте карточку рассказчика.</p>}
 {draft&&<form className="record-editor interview-form" onSubmit={e=>{e.preventDefault();void save()}}><fieldset className="form-lock" disabled={busy||saving}>
 <label className="inline-check"><input required type="checkbox" checked={draft.consent} disabled={saving} onChange={e=>patch({consent:e.target.checked})}/> Рассказчик согласен на сохранение интервью в семейном архиве.</label>
 <label>Рассказчик<select required value={draft.personId} onChange={e=>{const p=graph.people.find(p=>p.id===e.target.value);patch({personId:e.target.value,personTitle:p?personName(p):''})}}><option value="">Выберите человека</option>{graph.people.map(p=><option key={p.id} value={p.id}>{personName(p)}</option>)}</select></label>
 <label>Название<input required maxLength={300} value={draft.title} onChange={e=>patch({title:e.target.value})}/></label>
 <DateEditor label="Дата интервью" value={draft.date} onChange={date=>patch({date})}/>
 <label>Оригинальная запись<select value={draft.audioId} onChange={e=>patch({audioId:e.target.value})}><option value="">Без записи</option>{graph.records.filter(r=>['audio','video'].includes(r.kind)).map(r=><option key={r.id} value={r.id}>{r.title}</option>)}</select></label>
 {draft.answers.map((a,i)=><fieldset key={i}><legend>Вопрос {i+1}</legend><label>Вопрос<input maxLength={1000} value={a.question} onChange={e=>patch({answers:draft.answers.map((v,j)=>i===j?{...v,question:e.target.value}:v)})}/></label><label>Ответ<textarea rows={4} maxLength={20000} value={a.answer} onChange={e=>patch({answers:draft.answers.map((v,j)=>i===j?{...v,answer:e.target.value}:v)})}/></label><button type="button" onClick={()=>patch({answers:draft.answers.filter((_,j)=>i!==j)})}>Убрать вопрос</button></fieldset>)}
 <button type="button" disabled={draft.answers.length>=30||saving} onClick={()=>patch({answers:[...draft.answers,{question:'',answer:''}]})}>+ Свой вопрос</button>
 <label>Что необходимо уточнить<textarea rows={3} maxLength={20000} value={draft.notes} onChange={e=>patch({notes:e.target.value})}/></label>
 {error&&<p role="alert">{error}</p>}<div className="actions"><button className="primary" disabled={busy||saving||!draft.consent||!draft.personId||!draft.title.trim()}>Сохранить интервью</button><button type="button" disabled={saving||busy} onClick={()=>{if(confirm('Отменить несохранённое интервью?'))setDraft(null)}}>Отмена</button></div></fieldset></form>}
 <h3>Сохранённые интервью ({interviews.length})</h3>{interviews.map(r=><article className="interview-row" key={r.id}><div><strong>{r.title}</strong><small>{dateLabel(r.date)||'Дата не указана'}</small></div><button disabled={busy||!!draft} onClick={()=>onExplore('r:'+r.id)}>Исследовать</button></article>)}</section>
}
