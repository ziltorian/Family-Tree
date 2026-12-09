import {useState} from 'react'
import type {Graph} from './types'
import {exportGraph,printGraph} from './exportGraph'
type Props={graph:Graph;focus:string|null;busy:boolean}
export function ExportPanel({graph,focus,busy}:Props){
 const [open,setOpen]=useState(false)
 const [hide,setHide]=useState(true)
 const [scope,setScope]=useState<'all'|'focus'>(focus?'focus':'all')
 const [working,setWorking]=useState(false)
 const [message,setMessage]=useState('')
 async function run(mode:'png'|'print'){
   if(working||busy)return
   setWorking(true);setMessage('')
   try{
     const branch=scope==='focus'?focus:null
     if(mode==='png'){await exportGraph(graph,branch,hide);setMessage('Файл PNG подготовлен')}
     else{await printGraph(graph,branch,hide);setMessage('Открыто окно печати. Выберите «Сохранить как PDF».')}
   }catch(e){setMessage(e instanceof Error?e.message:'Не удалось подготовить экспорт')}
   finally{setWorking(false)}
 }
 return <div className="export-menu">
  <button disabled={busy||!graph.people.length} onClick={()=>setOpen(v=>!v)}>PNG / PDF</button>
  {open&&<section className="export-panel"><h3>Экспорт дерева</h3>
   <label>Область<select value={scope} onChange={e=>setScope(e.target.value as typeof scope)}><option value="all">Всё дерево</option><option value="focus" disabled={!focus}>Выбранная ветвь</option></select></label>
   <label className="inline-check"><input type="checkbox" checked={hide} onChange={e=>setHide(e.target.checked)}/> Скрыть имена и даты</label>
   <p className="muted">{hide?'Имена и даты скрыты, но структура родства остаётся видимой.':'Файл будет содержать личные данные. Передавайте только доверенным людям.'}</p>
   <div className="actions"><button className="primary" disabled={working||busy||(scope==='focus'&&!focus)} onClick={()=>void run('png')}>Скачать PNG</button><button disabled={working||busy||(scope==='focus'&&!focus)} onClick={()=>void run('print')}>Печать / PDF</button></div>
   {message&&<p role="status">{message}</p>}<button onClick={()=>setOpen(false)}>Закрыть</button>
  </section>}
 </div>
}
