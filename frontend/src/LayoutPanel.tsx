import {useState} from 'react'
import type {Graph,Mutation,LayoutInput} from './types'
type Props={graph:Graph;display:Graph;active:string|null;focus:string|null;busy:boolean;onChoose:(id:string|null)=>void;mutate:(m:Mutation)=>Promise<boolean>}
export function LayoutPanel({graph,display,active,focus,busy,onChoose,mutate}:Props){
 const [name,setName]=useState('')
 const current=graph.layouts.find(l=>l.id===active)
 const payload=(n:string):LayoutInput=>({name:n,positions:display.people.map(p=>({id:p.id,...p.position})),record_positions:display.records.flatMap(r=>r.position?[{id:r.id,...r.position}]:[]),focus_id:focus})
 return <details className="layout-panel"><summary>Рабочие пространства ({graph.layouts.length})</summary>
 <p className="muted">Каждая раскладка хранит собственные координаты людей и материалов. Для перетаскивания материалов создайте или выберите рабочее пространство, затем откройте «Граф архива».</p>
 <select aria-label="Рабочее пространство" disabled={busy} value={active||''} onChange={e=>onChoose(e.target.value||null)}>
 <option value="">Основной граф</option>{graph.layouts.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select>
 <form onSubmit={async e=>{e.preventDefault();const id=crypto.randomUUID();if(await mutate({op:'add_layout',id,layout:payload(name.trim())})){setName('');onChoose(id)}}}>
 <input aria-label="Название раскладки" placeholder="Например, семья бабушки" maxLength={200} value={name} onChange={e=>setName(e.target.value)}/>
 <button disabled={busy||!name.trim()||graph.layouts.length>=100}>Сохранить как новую</button></form>
 {current&&<><button disabled={busy} onClick={()=>void mutate({op:'update_layout',id:current.id,layout:payload(current.name)})}>Сохранить текущую ветвь</button>
 <button disabled={busy||!name.trim()} onClick={async()=>{if(await mutate({op:'update_layout',id:current.id,layout:{name:name.trim(),positions:current.positions,record_positions:current.record_positions,focus_id:current.focus_id}}))setName('')}}>Переименовать</button>
 <button disabled={busy} onClick={async()=>{if(confirm('Удалить только раскладку? Люди и связи останутся.')&&await mutate({op:'delete_layout',id:current.id}))onChoose(null)}}>Удалить раскладку</button></>}
 </details>
}
