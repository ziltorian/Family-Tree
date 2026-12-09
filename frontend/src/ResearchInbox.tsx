import {useEffect,useRef,useState} from 'react'
import {api} from './api'
import type {ResearchProposal} from './api'
import type {Graph} from './types'
import {personName} from './types'
import {ResearchJournal} from './ResearchJournal'

export function ResearchInbox({graph,busy,onRefresh,onWorking}:{graph:Graph;busy:boolean;onRefresh:()=>Promise<void>;onWorking:(value:boolean)=>void}){
 const [tab,setTab]=useState<'inbox'|'journal'>('inbox')
 const [items,setItems]=useState<ResearchProposal[]>([])
 const [filter,setFilter]=useState('pending')
 const [offset,setOffset]=useState(0)
 const [total,setTotal]=useState(0)
 const [working,setWorking]=useState(false)
 const decisionLock=useRef(false)
 const [loading,setLoading]=useState(true)
 const [reload,setReload]=useState(0)
 const [error,setError]=useState('')
 useEffect(()=>{onWorking(working)},[working,onWorking])
 useEffect(()=>()=>onWorking(false),[onWorking])
 function refresh(){setLoading(true);setReload(n=>n+1)}
 useEffect(()=>{
   let live=true
   setLoading(true)
   void api.researchInbox(graph.id,filter,offset).then(result=>{
     if(!live)return
     if(offset>0&&offset>=result.total){
       setOffset(Math.max(0,Math.floor((result.total-1)/30)*30))
       return
     }
     setItems(result.items);setTotal(result.total);setLoading(false)
   }).catch(e=>{if(live){setItems([]);setTotal(0);setError(String(e));setLoading(false)}})
   return ()=>{live=false}
 },[graph.id,filter,offset,reload])
 async function decide(p:ResearchProposal,action:'approve'|'reject'){
   if(decisionLock.current||working||busy||loading)return
   if(!confirm(action==='approve'?'Добавить предложенную запись в архив? Проверьте личность, источники и содержание.':'Отклонить предложение?'))return
   decisionLock.current=true
   setWorking(true);onWorking(true);setError('')
   let decided=false
   try{
     const result=await api.researchDecision(graph.id,p.id,action,graph.revision)
     decided=true
     setItems(old=>old.flatMap(item=>item.id!==result.id?[item]:filter==='all'||filter===result.status?[result]:[]))
     await onRefresh()
   }catch(e){setError(decided?'Решение записано, но архив не удалось перечитать. Нажмите «Обновить» в основном интерфейсе.':String(e)+' — проверьте статус предложения и обновите архив перед повтором.')}
   finally{refresh();decisionLock.current=false;setWorking(false);onWorking(false)}
 }
 function display(value:unknown):string{
   return JSON.stringify(value,null,2)||''
 }
 return <section className="research-inbox"><div className="record-toolbar"><button className={tab==='inbox'?'active':''} disabled={working||busy} onClick={()=>setTab('inbox')}>Находки</button><button className={tab==='journal'?'active':''} disabled={working||busy} onClick={()=>setTab('journal')}>Журнал</button></div>{tab==='journal'?<ResearchJournal projectId={graph.id}/>:<><h2>Находки исследовательских агентов</h2>
 <p className="muted">Предложения не изменяют архив до подтверждения. Ссылки и наблюдения предоставлены агентами, а не проверены приложением. Одобряйте источники и людей раньше связанных утверждений и отношений. Принятие не означает доказанность.</p>
 <div className="record-toolbar"><select aria-label="Статус предложений" value={filter} disabled={working||busy} onChange={e=>{setLoading(true);setError('');setFilter(e.target.value);setOffset(0)}}><option value="pending">Ожидают проверки</option><option value="approved">Принятые</option><option value="rejected">Отклонённые</option><option value="all">Все</option></select><button disabled={busy||working||loading} onClick={()=>{setError('');refresh()}}>Обновить находки</button><small>Всего: {total}</small></div>
 {error&&<p role="alert" className="error">{error}</p>}
 {loading&&<p role="status">Загрузка находок…</p>}
 {!loading&&items.map(p=><article className="record-card research-proposal" key={p.id}>
 <h3>{p.draft.op==='add_person'?'Новый человек':p.draft.op==='add_relationship'?'Родственная связь':'Материал / факт'} · {p.author}</h3><small>{p.created} · {p.status}</small>
 <p>{p.rationale}</p>{p.draft.op==='add_local_media'&&p.status==='pending'&&<><p className="muted">Локальный файл ожидает принятия. Люди и даты не определялись автоматически.</p>{(p.draft.record as {kind?:string}|undefined)?.kind==='photo'?<img className="proposal-preview" loading="lazy" src={'/api/v1/projects/'+graph.id+'/research-inbox/'+p.id+'/preview'} alt="Предложенная фотография"/>:<p>Проверьте оригинал PDF/аудио/видео по указанному локатору перед принятием.</p>}</>}<pre>{display(p.draft)}</pre>
 <details><summary>Идентификаторы существующих людей</summary>{graph.people.filter(x=>display(p.draft).includes(x.id)).map(x=><p key={x.id}>{personName(x)} — {x.id}</p>)}</details>
 {p.evidence.map((e,i)=><div className="field" key={i}><b>{e.repository} · {e.level}</b><p>{e.locator}</p>{e.url&&<p className="source-url">{e.url}</p>}<small>Дата обращения: {e.accessed}</small><p>{e.observation}</p>{e.sha256&&<small className="source-url">SHA-256: {e.sha256}</small>}</div>)}
 {p.status==='pending'&&<div className="actions"><button className="primary" disabled={busy||working} onClick={()=>void decide(p,'approve')}>Принять в архив</button><button disabled={busy||working} onClick={()=>void decide(p,'reject')}>Отклонить</button></div>}
 </article>)}
 {!loading&&!items.length&&!error&&<p>Нет предложений для этого фильтра.</p>}
 <div className="actions"><button disabled={offset===0||working||busy||loading} onClick={()=>{setLoading(true);setOffset(Math.max(0,offset-30))}}>Назад</button><button disabled={offset+30>=total||working||busy||loading} onClick={()=>{setLoading(true);setOffset(offset+30)}}>Далее</button></div>
 </>}</section>
}
