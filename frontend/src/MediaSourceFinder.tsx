import {useEffect,useState} from 'react'
import {api} from './api'
import type {MediaSourceStatus,MediaSourceSearch} from './api'
import {HelpTip} from './HelpTip'

const states:Record<MediaSourceStatus['state'],string>={unlinked:'Не привязан',available:'Точное совпадение подтверждено',not_approved:'Папка больше не разрешена',missing:'Файл не найден',changed:'Содержимое изменилось',unavailable:'Нет доступа или файл недоступен'}
export function MediaSourceFinder({projectId,recordId,disabled}:{projectId:string;recordId:string;disabled:boolean}){
 const [open,setOpen]=useState(false),[roots,setRoots]=useState<string[]>([]),[root,setRoot]=useState('')
 const [status,setStatus]=useState<MediaSourceStatus|null>(null),[result,setResult]=useState<MediaSourceSearch|null>(null)
 const [busy,setBusy]=useState(false),[error,setError]=useState('')
 useEffect(()=>{if(!open)return;let live=true;setBusy(true);setError('');setResult(null)
  void Promise.all([api.mediaRoots(),api.mediaSourceStatus(projectId,recordId)]).then(([folders,current])=>{if(live){setRoots(folders.roots);setRoot(folders.roots.includes(current.binding?.root||'')?current.binding!.root:folders.roots[0]||'');setStatus(current)}}).catch(e=>{if(live)setError(e instanceof Error?e.message:'Не удалось проверить источник')}).finally(()=>{if(live)setBusy(false)})
  return()=>{live=false}
 },[open,projectId,recordId])
 async function run(fn:()=>Promise<void>){if(disabled||busy)return;setBusy(true);setError('');try{await fn()}catch(e){setError(e instanceof Error?e.message:'Ошибка проверки')}finally{setBusy(false)}}
 return <details className="media-source-finder" open={open} onToggle={e=>setOpen(e.currentTarget.open)}>
  <summary>Локальный оригинал</summary>
  {open&&<div className="import-report">
   <div className="help-row"><strong>Поиск точной копии</strong><HelpTip label="Локальный источник файла" text="Сравнивает размер и SHA-256 в разрешённой папке. Привязка сохраняется только на этом компьютере, не переносится в архив и не удаляет имеющуюся копию."/></div>
   {status&&<p>{states[status.state]}{status.binding&&<><br/>{status.binding.relative}</>}</p>}
   {!roots.length?<p>Добавьте папку с оригиналами в настройках.</p>:<label>Папка поиска<select value={root} disabled={busy||disabled} onChange={e=>{setRoot(e.target.value);setResult(null)}}>{roots.map(r=><option key={r} value={r}>{r}</option>)}</select></label>}
   <button type="button" disabled={busy||disabled||!root} onClick={()=>void run(async()=>{setResult(null);setResult(await api.searchMediaSource(projectId,recordId,root))})}>Найти точный оригинал</button>
   {busy&&<p role="status">Проверка файлов…</p>}
   {result&&<><p>Совпадений: {result.matches.length}. Проверено: {result.checked} из {result.candidates} кандидатов.</p>{!result.complete&&<p>Поиск неполный: достигнут лимит или есть недоступные файлы. Отсутствие совпадения не доказывает отсутствие оригинала.</p>}
    {result.matches.map(m=><div className="settings-root" key={m.relative}><span>{m.relative}</span><button type="button" disabled={busy||disabled} onClick={()=>void run(async()=>setStatus(await api.bindMediaSource(projectId,recordId,result.root,m.relative)))}>Привязать</button></div>)}</>}
   {status?.binding&&<button type="button" disabled={busy||disabled} onClick={()=>void run(async()=>setStatus(await api.unbindMediaSource(projectId,recordId)))}>Убрать локальную привязку</button>}
   <p className="muted">Хранящаяся в архиве копия остаётся без изменений.</p>
   {error&&<p role="alert">{error}</p>}
  </div>}
 </details>
}
