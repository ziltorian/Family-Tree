import {useState} from 'react'
import type {Graph,Relationship,Mutation} from './types'
import {personName} from './types'
type Kind='biological'|'adoptive'|'unspecified'
export function UnionChildForm({graph,union,busy,onSave,onCancel,initialChild=''}:{graph:Graph;union:Relationship;initialChild?:string;busy:boolean;onSave:(m:Mutation)=>Promise<boolean>;onCancel:()=>void}){
 const [child,setChild]=useState(initialChild)
 const [chosen,setChosen]=useState<Record<string,Kind>>({})
 const members=[union.from_id,union.to_id]
 const existing=new Set(graph.relationships.filter(r=>r.kind==='parent'&&r.to_id===child).map(r=>r.from_id))
 const parents=Object.entries(chosen).filter(([id])=>!existing.has(id))
 return <form className="person-form" onSubmit={async e=>{e.preventDefault();if(!child||!parents.length||busy)return;if(await onSave({op:'add_union_child',union_id:union.id,child_id:child,parents:parents.map(([parent_id,subtype])=>({id:crypto.randomUUID(),parent_id,subtype}))}))onCancel()}}><fieldset className="form-lock" disabled={busy}>
 <h3>Ребёнок союза</h3><p className="muted">Брак сам по себе не подтверждает родительство. Отметьте только известных родителей. Все выбранные связи сохраняются одной операцией.</p>
 <label>Ребёнок<select required value={child} onChange={e=>{setChild(e.target.value);setChosen({})}}><option value="">Выберите человека</option>{graph.people.filter(p=>!members.includes(p.id)).map(p=><option key={p.id} value={p.id}>{personName(p)}</option>)}</select></label>
 {members.map(id=><fieldset key={id}><legend>{personName(graph.people.find(p=>p.id===id)!)}</legend><label className="inline-check"><input type="checkbox" checked={id in chosen} disabled={!child||existing.has(id)||busy} onChange={e=>setChosen(old=>{const next={...old};if(e.target.checked)next[id]='unspecified';else delete next[id];return next})}/>{existing.has(id)?'Родительство уже записано':'Добавить как родителя'}</label>{id in chosen&&<label>Тип родительства<select value={chosen[id]} onChange={e=>setChosen(old=>({...old,[id]:e.target.value as Kind}))}><option value="unspecified">Не указано</option><option value="biological">Биологическое</option><option value="adoptive">Усыновление</option></select></label>}</fieldset>)}
 <div className="actions"><button disabled={busy||!child||!parents.length} className="primary">Сохранить родство</button><button type="button" disabled={busy} onClick={onCancel}>Отмена</button></div></fieldset></form>
}
