import {useEffect,useMemo,useState} from 'react'
import {relatedRecordIds} from './relatedRecords'
import {api} from './api'
import type {ArchiveRecord,ArchiveRecordInput,Graph,Mutation,RecordKind} from './types'
import {personName,dateLabel,recordTypeLabel,customValueLabel} from './types'
import {DateEditor} from './PersonForm'
import {CustomFields} from './CustomFields'
import {GeoEditor} from './GeoEditor'
import {FaceEditor} from './FaceEditor'
import {WikiEditor,WikiText} from './WikiText'
import {UnknownPhotoPerson} from './UnknownPhotoPerson'
import {BatchPhotos} from './BatchPhotos'
import {IndexJobs} from './IndexJobs'
import {MediaSourceFinder} from './MediaSourceFinder'
export const kinds:Record<RecordKind,string>={photo:'Фотографии',document:'Документы',audio:'Аудиозаписи',video:'Видеозаписи',event:'События',story:'Истории',place:'Места',source:'Источники',claim:'Версии фактов',custom:'Пользовательские карточки'}
type Props={onInspect?:(id:string)=>void;initialRelated?:boolean;onExplore?:(id:string)=>void;onWorking:(v:boolean)=>void;onDraft:(v:boolean)=>void;graph:Graph;selected:string|null;recordFocus?:string|null;busy:boolean;mutate:(m:Mutation)=>Promise<boolean>}
const fileKind=(kind:RecordKind)=>['photo','document','audio','video'].includes(kind)
export function Records({graph,selected,recordFocus,busy,mutate,onWorking,onDraft,onExplore,onInspect,initialRelated=false}:Props){
 const [filter,setFilter]=useState<RecordKind|'all'>('all')
 const [related,setRelated]=useState(initialRelated)
 const [focusedOnly,setFocusedOnly]=useState(!!recordFocus)
 const [search,setSearch]=useState('')
 const [unknownRecord,setUnknownRecord]=useState<string|null>(null)
 const [draft,setDraft]=useState<ArchiveRecordInput|null>(null)
 const [editing,setEditing]=useState<string|null>(null)
 const [file,setFile]=useState<File|null>(null)
 const [saving,setSaving]=useState(false)
 const [error,setError]=useState('')
 const [limit,setLimit]=useState(48)
 const [batchWorking,setBatchWorking]=useState(false)
 const [batchDraft,setBatchDraft]=useState(false)
 useEffect(()=>{onWorking(saving||batchWorking)},[saving,batchWorking,onWorking])
 useEffect(()=>{onDraft(!!draft||batchDraft||!!unknownRecord)},[!!draft,batchDraft,!!unknownRecord,onDraft])
 useEffect(()=>()=>{onWorking(false);onDraft(false)},[onWorking,onDraft])
 const schemas=(graph.types||[]).filter(t=>t.category==='node')
 const schema=schemas.find(t=>t.id===draft?.custom_type_id)
 const locked=busy||saving||batchWorking
 const unknownPhoto=graph.records.find(r=>r.id===unknownRecord&&r.kind==='photo')
 const relatedIds=useMemo(()=>relatedRecordIds(graph,new Set(selected?[selected]:[])),[graph,selected])
 const records=graph.records.filter(r=>(!focusedOnly||r.id===recordFocus)&&(filter==='all'||r.kind===filter)&&(!related||!selected||relatedIds.has(r.id))&&[r.title,r.description,r.transcript,dateLabel(r.date),recordTypeLabel(graph,r),...Object.values(r.custom_values||{}).map(customValueLabel)].join(' ').toLocaleLowerCase().includes(search.toLocaleLowerCase()))
 const begin=(kind:RecordKind,r?:ArchiveRecord)=>{
   setError('');setFile(null);setEditing(r?.id||null)
   setDraft(r?{transcript:r.transcript||'',geo:r.geo||null,position:r.position||null,custom_type_id:r.custom_type_id||null,custom_values:{...r.custom_values},kind:r.kind,title:r.title,description:r.description,date:r.date,people:[...r.people],asset_hash:r.asset_hash,original_name:r.original_name,links:[...(r.links||[])],faces:[...(r.faces||[])],claim_key:r.claim_key||'',claim_status:r.claim_status||'unverified'}:{custom_type_id:kind==='custom'?schemas.find(t=>!t.retired)?.id||null:null,custom_values:{},kind,title:'',description:'',date:null,people:selected?[selected]:[],asset_hash:null,original_name:'',links:[],faces:[],claim_key:'',claim_status:'unverified'})
 }
 const url=(r:ArchiveRecord,part:string)=>'/api/v1/projects/'+graph.id+'/records/'+r.id+'/'+part
 async function save(){
   if(!draft||locked||(draft.kind==='custom'&&!draft.custom_type_id))return
   setSaving(true);setError('')
   try{
     let value={...draft}
     if(file){
       const asset=await api.stageAsset(graph.id,file)
       value={...value,asset_hash:asset.hash,original_name:file.name,faces:[]}
     }
     const ok=await mutate({op:editing?'update_record':'add_record',id:editing||crypto.randomUUID(),record:value})
     if(ok){setDraft(null);setFile(null);setEditing(null)}
   }catch(e){setError(e instanceof Error?e.message:'Не удалось сохранить файл')}
   finally{setSaving(false)}
 }
 return <section className="archive-records">
   {focusedOnly&&<div className="focused-record-bar"><span>Открытая карточка: {graph.records.find(r=>r.id===recordFocus)?.title||'Материал удалён или недоступен'}</span><button onClick={()=>{setFocusedOnly(false);setRelated(false);setFilter('all');setSearch('')}}>Все материалы</button></div>}
   <div className="record-toolbar"><select aria-label="Тип материалов" value={filter} onChange={e=>{setFilter(e.target.value as typeof filter);setLimit(48)}}><option value="all">Все материалы</option>{Object.entries(kinds).map(([k,v])=><option value={k} key={k}>{v}</option>)}</select>
   <input aria-label="Поиск материалов" placeholder="Поиск материалов" value={search} onChange={e=>{setSearch(e.target.value);setLimit(48)}}/>
   <label><input type="checkbox" checked={related} disabled={!selected} onChange={e=>setRelated(e.target.checked)}/> Выбранный человек</label>
   <button className="primary" disabled={locked||!!draft||batchDraft||!!unknownRecord} onClick={()=>begin(filter==='all'?'photo':filter)}>+ Материал</button></div>
   <IndexJobs key={graph.id+':jobs'} projectId={graph.id}/>
   <BatchPhotos key={graph.id} graph={graph} selected={selected} busy={busy||saving||!!draft||!!unknownRecord} mutate={mutate} onWorking={setBatchWorking} onDraft={setBatchDraft}/>
   {error&&<p role="alert" className="error">{error}</p>}
   {unknownPhoto&&<UnknownPhotoPerson projectId={graph.id} record={unknownPhoto} busy={locked} mutate={mutate} onClose={()=>setUnknownRecord(null)}/>}
   {draft&&<form className="record-editor" onSubmit={e=>{e.preventDefault();void save()}}><fieldset className="form-lock" disabled={locked}>
     <h2>{editing?'Редактирование материала':'Новый материал'}</h2>
     <label>Тип<select disabled={!!editing||locked} value={draft.kind} onChange={e=>{setFile(null);setDraft({...draft,kind:e.target.value as RecordKind,transcript:'',geo:null,custom_type_id:e.target.value==='custom'?schemas.find(t=>!t.retired)?.id||null:null,custom_values:{},asset_hash:null,original_name:''})}}>{Object.entries(kinds).map(([k,v])=><option value={k} key={k}>{v}</option>)}</select></label>
     {draft.kind==='custom'&&<><label>Схема карточки<select required disabled={!!editing||locked} value={draft.custom_type_id||''} onChange={e=>setDraft({...draft,custom_type_id:e.target.value||null,custom_values:{}})}><option value="">Выберите тип</option>{schemas.filter(t=>!t.retired||t.id===draft.custom_type_id).map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>{schema?.category==='node'?<CustomFields fields={schema.fields} values={draft.custom_values||{}} disabled={locked} onChange={custom_values=>setDraft({...draft,custom_values})}/>:<p>Создайте тип в менеджере типов.</p>}</>}
     <label>Название<input required maxLength={300} value={draft.title} onChange={e=>setDraft({...draft,title:e.target.value})}/></label>
     {fileKind(draft.kind)&&<label>Файл {draft.original_name}<input type="file" required={!draft.asset_hash} disabled={locked} accept={draft.kind==='photo'?'image/jpeg,image/png,image/webp':draft.kind==='audio'?'.wav,.m4a,.mp4':draft.kind==='video'?'.mp4':'application/pdf'} onChange={e=>{const f=e.target.files?.[0]||null;setFile(f);if(f&&!draft.title)setDraft({...draft,title:f.name.slice(0,300)})}}/></label>}
     {draft.kind==='place'&&<GeoEditor key={editing||'new'} value={draft.geo||null} disabled={locked} onChange={geo=>setDraft({...draft,geo})}/>}
     <DateEditor label="Дата" value={draft.date} onChange={date=>setDraft({...draft,date})}/>
     {(draft.kind==='audio'||draft.kind==='video')&&<label>Расшифровка / субтитры (вручную)<textarea maxLength={100000} rows={5} value={draft.transcript||''} onChange={e=>setDraft({...draft,transcript:e.target.value})} placeholder="Текст записи, при необходимости с временными метками"/></label>}
     <WikiEditor graph={graph} label="Описание" value={draft.description} disabled={locked} onChange={description=>setDraft({...draft,description})}/>
     {draft.kind==='claim'&&<>
       <label>Свойство / вопрос<input required maxLength={200} value={draft.claim_key} placeholder="Например: место рождения" onChange={e=>setDraft({...draft,claim_key:e.target.value})}/></label>
       <label>Статус версии<select value={draft.claim_status} onChange={e=>setDraft({...draft,claim_status:e.target.value as ArchiveRecordInput['claim_status']})}><option value="unverified">Не проверено</option><option value="supported">Подтверждается источниками</option><option value="disputed">Спорно</option><option value="rejected">Опровергнуто</option></select></label>
       <p className="muted">Другие версии этого факта не будут перезаписаны. Название — краткая формулировка версии; описание — аргументы.</p>
     </>}
     <fieldset><legend>Связанные материалы</legend>
       {draft.links.map((link,i)=><div className="record-link-editor" key={i}>
         <label>Тип<select value={link.kind} onChange={e=>setDraft({...draft,links:draft.links.map((l,j)=>i===j?{...l,kind:e.target.value as typeof l.kind}:l)})}><option value="related">Связан с</option><option value="source">Источник / доказательство</option><option value="place">Место</option></select></label>
         <label>Материал<select required value={link.target_id} onChange={e=>setDraft({...draft,links:draft.links.map((l,j)=>i===j?{...l,target_id:e.target.value}:l)})}><option value="">Выберите</option>{!graph.records.some(r=>r.id===link.target_id)&&link.target_id&&<option value={link.target_id}>Удалённый материал</option>}{graph.records.filter(r=>r.id!==editing&&(link.kind==='related'||(link.kind==='place'?r.kind==='place':['source','document','photo','audio','video'].includes(r.kind)))).map(r=><option key={r.id} value={r.id}>{r.title}</option>)}</select></label>
         <label>Ссылка / страница / пояснение<input value={link.note} maxLength={2000} onChange={e=>setDraft({...draft,links:draft.links.map((l,j)=>i===j?{...l,note:e.target.value}:l)})}/></label>
         <button type="button" onClick={()=>setDraft({...draft,links:draft.links.filter((_,j)=>j!==i)})}>Убрать связь</button>
       </div>)}
       <button type="button" onClick={()=>setDraft({...draft,links:[...draft.links,{target_id:'',kind:'related',note:''}]})}>+ Связанный материал</button>
     </fieldset>
     {draft.kind==='photo'&&editing&&!file&&draft.asset_hash&&<FaceEditor projectId={graph.id} recordId={editing} src={'/api/v1/projects/'+graph.id+'/records/'+editing+'/preview'} people={graph.people} faces={draft.faces} disabled={locked} onChange={faces=>setDraft({...draft,faces,people:[...new Set([...draft.people,...faces.map(f=>f.person_id)])]})}/>}
     <fieldset><legend>Люди, связанные с материалом</legend><div className="record-people">{graph.people.map(p=><label key={p.id}><input type="checkbox" checked={draft.people.includes(p.id)} onChange={e=>setDraft({...draft,people:e.target.checked?[...draft.people,p.id]:draft.people.filter(id=>id!==p.id),faces:e.target.checked?draft.faces:draft.faces.filter(f=>f.person_id!==p.id)})}/>{personName(p)}</label>)}</div></fieldset>
     <div className="actions"><button className="primary" disabled={locked}>Сохранить</button><button disabled={locked} type="button" onClick={()=>setDraft(null)}>Отмена</button></div>
   </fieldset></form>}
   <div className="record-grid">{records.slice(0,limit).map(r=><article className="record-card" key={r.id}>
      {r.kind==='audio'&&<audio controls preload="none" src={url(r,'play')}/>} {r.kind==='video'&&<video controls preload="none" src={url(r,'play')}/>} {r.transcript&&<details><summary>Расшифровка</summary><p className="record-description">{r.transcript}</p></details>}
      {r.kind==='photo'&&<a href={url(r,'file')}><img loading="lazy" src={url(r,'preview')} alt={r.title}/></a>}
      <small>{recordTypeLabel(graph,r)} · {dateLabel(r.date)}</small><h3>{r.title}</h3><p className="record-description">{onExplore?<WikiText graph={graph} value={r.description} disabled={locked||!!draft||batchDraft||!!unknownRecord} onExplore={id=>onExplore(id)}/>:r.description}</p>{r.kind==='custom'&&schemas.find(t=>t.id===r.custom_type_id)?.category==='node'&&schemas.flatMap(t=>t.category==='node'&&t.id===r.custom_type_id?t.fields.map(f=><p key={f.id}><b>{f.name}:</b> {customValueLabel(r.custom_values?.[f.id])}</p>):[])}
      <small>{r.people.map(id=>graph.people.find(p=>p.id===id)).filter(p=>p!==undefined).map(p=>personName(p!)).join(', ')}</small>
      {r.kind==='claim'&&<p><b>{r.claim_key}</b> · {({unverified:'Не проверено',supported:'Подтверждается',disputed:'Спорно',rejected:'Опровергнуто'})[r.claim_status]}</p>}
      {!!r.faces?.length&&<small>Размечено областей: {r.faces.length}</small>}
      {!!r.links?.length&&<ul className="material-links">{r.links.map((l,i)=><li key={i}>{l.kind==='source'?'Источник':l.kind==='place'?'Место':'Связь'}: {graph.records.find(x=>x.id===l.target_id)?.title||'Удалённый материал'} {l.note&&' — '+l.note}</li>)}</ul>}
      {fileKind(r.kind)&&r.asset_hash&&<MediaSourceFinder key={r.asset_hash} projectId={graph.id} recordId={r.id} disabled={locked||!!draft||batchDraft||!!unknownRecord}/>}
      <div className="actions">{onInspect&&<button disabled={locked||!!draft||batchDraft||!!unknownRecord} onClick={()=>onInspect('r:'+r.id)}>Подробности</button>}{fileKind(r.kind)&&<a href={url(r,'file')}>Оригинал</a>}{onExplore&&<button disabled={locked||!!draft||batchDraft||!!unknownRecord} onClick={()=>onExplore('r:'+r.id)}>Сеть знаний</button>}<button disabled={locked||!!draft||batchDraft||!!unknownRecord} onClick={()=>begin(r.kind,r)}>Изменить</button>{r.kind==='photo'&&<button disabled={locked||!!draft||batchDraft||!!unknownRecord} onClick={()=>setUnknownRecord(r.id)}>+ Неизвестный участник</button>}<button disabled={locked||!!draft||batchDraft||!!unknownRecord} onClick={()=>{if(confirm('Удалить материал? Его можно восстановить.'))void mutate({op:'delete_record',id:r.id})}}>Удалить</button></div>
   </article>)}</div>
   {!records.length&&<p className="muted">Нет материалов.</p>}{records.length>limit&&<button onClick={()=>setLimit(limit+48)}>Показать ещё</button>}
   {!!graph.deleted_records.length&&<details><summary>Удалённые материалы ({graph.deleted_records.length})</summary>{graph.deleted_records.map(r=><div className="trash" key={r.id}>{r.title}<button disabled={locked||!!draft||batchDraft||!!unknownRecord} onClick={()=>void mutate({op:'restore_record',id:r.id})}>Вернуть</button></div>)}</details>}
 </section>
}
