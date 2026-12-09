import {useEffect,useState} from 'react'
import {api} from './api'
import type {IndexJob} from './api'
export function IndexJobs({projectId}:{projectId:string}){
 const [jobs,setJobs]=useState<IndexJob[]>([])
 const [error,setError]=useState('')
 const [open,setOpen]=useState(false)
 useEffect(()=>{
   if(!open)return
   let alive=true
   const refresh=()=>void api.indexJobs(projectId).then(values=>{if(alive){setJobs(values);setError('')}}).catch(e=>{if(alive)setError(String(e))})
   refresh()
   const timer=setInterval(refresh,3000)
   return ()=>{alive=false;clearInterval(timer)}
 },[projectId,open])
 return <details className="batch-photos" open={open} onToggle={e=>setOpen(e.currentTarget.open)}><summary>Очередь импорта папок</summary>
 <p className="muted">Создание и запуск очереди — через локальную команду familytree.indexer. Здесь отображается сохранённый прогресс. После завершения обновите архив.</p>
 {jobs.map(j=><article key={j.id} className="record-card"><small>{j.id}</small><progress max={Math.max(j.total,1)} value={j.total-j.pending}/><p>Добавлено: {j.done}; дубли: {j.duplicates}; ошибки: {j.errors}; осталось: {j.pending}</p>
 {j.cancelled?<small>Запрошена остановка. Возобновите через CLI.</small>:j.pending>0?<button onClick={()=>void api.cancelIndex(projectId,j.id).then(value=>setJobs(old=>old.map(x=>x.id===value.id?value:x))).catch(e=>setError(String(e)))}>Остановить</button>:<small>Обработка завершена</small>}</article>)}
 {!jobs.length&&<p>Нет очередей.</p>}{error&&<p role="alert">{error}</p>}
 </details>
}
