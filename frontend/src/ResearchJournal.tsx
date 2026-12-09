import {useEffect,useState} from 'react'
import {api} from './api'
import type {ResearchTask,SearchAttempt} from './api'
export function ResearchJournal({projectId}:{projectId:string}){
 const [tasks,setTasks]=useState<ResearchTask[]>([])
 const [total,setTotal]=useState(0)
 const [offset,setOffset]=useState(0)
 const [selected,setSelected]=useState<string|null>(null)
 const [attempts,setAttempts]=useState<SearchAttempt[]>([])
 const [attemptTotal,setAttemptTotal]=useState(0)
 const [attemptOffset,setAttemptOffset]=useState(0)
 const [error,setError]=useState('')
 const [filter,setFilter]=useState('all')
 const [loading,setLoading]=useState(true)
 const [reload,setReload]=useState(0)
 const [attemptLoading,setAttemptLoading]=useState(false)
 useEffect(()=>{
   let live=true
   setLoading(true)
   void api.researchTasks(projectId,filter,offset).then(r=>{
     if(!live)return
     if(offset>0&&offset>=r.total){setOffset(Math.max(0,Math.floor((r.total-1)/30)*30));return}
     setTasks(r.items);setTotal(r.total);setLoading(false)
   }).catch(e=>{if(live){setTasks([]);setTotal(0);setError(String(e));setLoading(false)}})
   return ()=>{live=false}
 },[projectId,filter,offset,reload])
 useEffect(()=>{
   if(!selected)return
   let live=true
   setAttemptLoading(true)
   void api.searchAttempts(projectId,selected,attemptOffset).then(r=>{if(live){setAttempts(r.items);setAttemptTotal(r.total);setAttemptLoading(false)}}).catch(e=>{if(live){setAttempts([]);setAttemptTotal(0);setError(String(e));setAttemptLoading(false)}})
   return ()=>{live=false}
 },[projectId,selected,attemptOffset])
 const states:Record<string,string>={planned:'Запланировано',in_progress:'В работе',completed:'Завершено',blocked:'Заблокировано'}
 const outcomes:Record<string,string>={found:'Найдено',not_found:'Без результата',blocked:'Нет доступа',inconclusive:'Неопределённо'}
 return <section><h2>Журнал исследования</h2><p className="muted">Сохранённые задачи и фактически выполненные поиски. Статус заявлен агентом; это не фоновая активность FamilyTree.</p>
 <div className="record-toolbar"><select value={filter} onChange={e=>{setLoading(true);setError('');setFilter(e.target.value);setOffset(0);setSelected(null)}}><option value="all">Все задачи</option>{Object.entries(states).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select><button disabled={loading} onClick={()=>{setLoading(true);setError('');setSelected(null);setReload(n=>n+1)}}>Обновить журнал</button><small>{total} задач</small></div>
 {error&&<p role="alert">{error}</p>}
 {loading&&<p role="status">Загрузка журнала…</p>}
 {!loading&&tasks.map(t=><article className="record-card research-proposal" key={t.id}><h3>{t.title}</h3><small>{states[t.state]||t.state} · {t.assigned_role||'Без назначения'}</small><p>{t.scope}</p><p>{t.state_note}</p><button onClick={()=>{setSelected(selected===t.id?null:t.id);setAttempts([]);setAttemptTotal(0);setAttemptOffset(0);setAttemptLoading(selected!==t.id)}}>{selected===t.id?'Скрыть поиски':'Показать поиски'}</button>
 {selected===t.id&&<div><p>Попыток: {attemptTotal}</p>{attemptLoading&&<p role="status">Загрузка поисков…</p>}{!attemptLoading&&attempts.map(a=><div className="field" key={a.id}><b>{a.repository} · {outcomes[a.result]}</b><p>{a.locator_or_query}</p><small>{a.searched_on} · {a.author}</small><p>{a.note}</p>{a.proposal_ids.length>0&&<small>Предложения: {a.proposal_ids.join(', ')}</small>}</div>)}<div className="actions"><button disabled={!attemptOffset||attemptLoading} onClick={()=>{setAttemptLoading(true);setAttemptOffset(n=>Math.max(0,n-30))}}>Назад</button><button disabled={attemptOffset+30>=attemptTotal||attemptLoading} onClick={()=>{setAttemptLoading(true);setAttemptOffset(n=>n+30)}}>Далее</button></div></div>}
 </article>)}
 <div className="actions"><button disabled={!offset||loading} onClick={()=>{setLoading(true);setSelected(null);setOffset(n=>Math.max(0,n-30))}}>Назад</button><button disabled={offset+30>=total||loading} onClick={()=>{setLoading(true);setSelected(null);setOffset(n=>n+30)}}>Далее</button></div></section>
}
