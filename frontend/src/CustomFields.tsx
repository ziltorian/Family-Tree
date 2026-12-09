import type {CustomValue,FieldDefinition} from './types'
import {DateEditor} from './PersonForm'
export function CustomFields({fields,values,onChange,disabled}:{fields:FieldDefinition[];values:Record<string,CustomValue>;onChange:(v:Record<string,CustomValue>)=>void;disabled:boolean}){
 const set=(id:string,value:CustomValue)=>onChange({...values,[id]:value})
 return <fieldset disabled={disabled}><legend>Поля типа карточки</legend>{fields.map(f=>{
  const v=values[f.id]
  if(f.kind==='date')return <DateEditor key={f.id} label={f.name} value={v&&typeof v==='object'?v:null} onChange={d=>set(f.id,d)}/>
  return <label key={f.id}>{f.name}{f.kind==='long_text'?<textarea rows={3} maxLength={20000} value={typeof v==='string'?v:''} onChange={e=>set(f.id,e.target.value)}/>:f.kind==='boolean'?<select value={v==null?'':String(v)} onChange={e=>set(f.id,e.target.value===''?null:e.target.value==='true')}><option value="">Не указано</option><option value="true">Да</option><option value="false">Нет</option></select>:f.kind==='number'?<input type="number" step="any" value={typeof v==='number'?v:''} onChange={e=>set(f.id,e.target.value===''?null:Number(e.target.value))}/>:<input maxLength={20000} value={typeof v==='string'?v:''} onChange={e=>set(f.id,e.target.value)}/>}</label>
 })}{!fields.length&&<p className="muted">У типа нет дополнительных полей.</p>}</fieldset>
}
