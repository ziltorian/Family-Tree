import {useState} from 'react'
import type {Graph,Mutation,CustomLink,LinkType,EndpointKind} from './types'
import {personName} from './types'
import {DateEditor} from './PersonForm'
import type {LinkDetails} from './types'
type Props={graph:Graph;initialFrom:string;initialTo:string;initial?:CustomLink;busy:boolean;mutate:(m:Mutation)=>Promise<boolean>;onClose:()=>void;onOrdinary?:()=>void}
function split(id:string):[EndpointKind,string]{return [id.startsWith('p:')?'person':'record',id.slice(2)]}
export function CustomLinkForm({graph,initialFrom,initialTo,initial,busy,mutate,onClose,onOrdinary}:Props){
 const [from,setFrom]=useState(initialFrom)
 const [to,setTo]=useState(initialTo)
 const [type,setType]=useState(()=>initial?.type_id||(graph.types||[]).find(t=>t.category==='link'&&!t.retired&&t.from_kinds.includes(split(initialFrom)[0])&&t.to_kinds.includes(split(initialTo)[0]))?.id||'new')
 const [name,setName]=useState('')
 const [symmetric,setSymmetric]=useState(true)
 const [note,setNote]=useState(initial?.note||'')
 const [details,setDetails]=useState<LinkDetails>(()=>structuredClone(initial?.details||{start:null,end:null,role:'',status:'recorded',fields:[],source_ids:[]}))
 const options=[...graph.people.map(p=>({id:'p:'+p.id,label:personName(p)})),...graph.records.map(r=>({id:'r:'+r.id,label:r.title}))]
 const [a,aid]=split(from),[b,bid]=split(to)
 const types=(graph.types||[]).filter(t=>t.category==='link'&&(!t.retired||t.id===initial?.type_id)&&t.from_kinds.includes(a)&&t.to_kinds.includes(b))
 const valid=!!from&&!!to&&from!==to&&(type==='new'?!!name.trim():types.some(t=>t.id===type))
 return <form className="person-form" onSubmit={async e=>{e.preventDefault();if(!valid||busy)return
  const newType:LinkType|undefined=type==='new'?{category:'link',name:name.trim(),symmetric,retired:false,from_kinds:['person','record'],to_kinds:['person','record']}:undefined
  if(await mutate({op:initial?'update_custom_link':'add_custom_link',id:initial?.id||crypto.randomUUID(),link:{type_id:type==='new'?crypto.randomUUID():type,from_kind:a,from_id:aid,to_kind:b,to_id:bid,note,details},...(newType?{new_type:newType}:{})}))onClose()
 }}><fieldset className="form-lock" disabled={busy}>
 <h3>{initial?'Редактирование произвольной связи':'Произвольная связь'}</h3><p className="muted">Такая связь не меняет генеалогическое родство.</p>
 {onOrdinary&&<button type="button" disabled={busy} onClick={onOrdinary}>Обычная связь с материалом</button>}
 <label>От карточки<select required value={from} onChange={e=>setFrom(e.target.value)}><option value="">Выберите</option>{options.map(o=><option key={o.id} value={o.id}>{o.label}</option>)}</select></label>
 <label>К карточке<select required value={to} onChange={e=>setTo(e.target.value)}><option value="">Выберите</option>{options.filter(o=>o.id!==from).map(o=><option key={o.id} value={o.id}>{o.label}</option>)}</select></label>
 <label>Пользовательский тип связи<select value={type} onChange={e=>setType(e.target.value)}>{types.map(t=><option key={t.id} value={t.id}>{t.name}{t.retired?' (выведен)':''}</option>)}{!initial&&<option value="new">+ Создать новый тип</option>}</select></label>
 {type==='new'&&<><label>Название нового типа<input required maxLength={200} value={name} onChange={e=>setName(e.target.value)} placeholder="Например, Друзья"/></label><label className="inline-check"><input type="checkbox" checked={symmetric} onChange={e=>setSymmetric(e.target.checked)}/> Симметричная связь</label></>}
 <DateEditor label="Начало связи" value={details.start} onChange={start=>setDetails({...details,start})}/>
 <DateEditor label="Окончание связи" value={details.end} onChange={end=>setDetails({...details,end})}/>
 <label>Роль / должность<input maxLength={300} value={details.role} onChange={e=>setDetails({...details,role:e.target.value})}/></label>
 <label>Статус сведений<select value={details.status} onChange={e=>setDetails({...details,status:e.target.value as LinkDetails['status']})}><option value="recorded">Записано, не оценено</option><option value="unverified">Гипотеза</option><option value="supported">Подкреплено источником</option><option value="disputed">Спорно</option></select></label>
 <fieldset><legend>Дополнительные свойства</legend>{details.fields.map((f,i)=><div key={i}><label>Название<input required maxLength={200} value={f.label} onChange={e=>setDetails({...details,fields:details.fields.map((x,j)=>i===j?{...x,label:e.target.value}:x)})}/></label><label>Значение<textarea maxLength={20000} value={f.value} onChange={e=>setDetails({...details,fields:details.fields.map((x,j)=>i===j?{...x,value:e.target.value}:x)})}/></label><button type="button" onClick={()=>setDetails({...details,fields:details.fields.filter((_,j)=>i!==j)})}>Убрать</button></div>)}<button type="button" disabled={details.fields.length>=100} onClick={()=>setDetails({...details,fields:[...details.fields,{label:'',kind:'key_value',value:''}]})}>+ Свойство</button></fieldset>
 <fieldset><legend>Подтверждающие материалы</legend><select multiple size={Math.min(6,Math.max(2,graph.records.length))} value={details.source_ids} onChange={e=>setDetails({...details,source_ids:[...Array.from(e.target.selectedOptions).map(o=>o.value),...details.source_ids.filter(id=>!graph.records.some(r=>r.id===id))]})}>{graph.records.map(r=><option key={r.id} value={r.id}>{r.title}</option>)}</select><small>Выберите один или несколько материалов (Ctrl/⌘). Скрытые ранее связанные источники сохраняются.</small></fieldset>
 <label>Примечание<textarea maxLength={20000} value={note} onChange={e=>setNote(e.target.value)}/></label>
 <div className="actions"><button className="primary" disabled={!valid||busy}>Сохранить связь</button><button type="button" disabled={busy} onClick={onClose}>Отмена</button>{initial&&<button type="button" disabled={busy} onClick={async()=>{if(confirm('Удалить связь?')&&await mutate({op:'delete_custom_link',id:initial.id}))onClose()}}>Удалить связь</button>}</div></fieldset></form>
}
