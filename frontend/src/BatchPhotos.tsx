import {useEffect,useRef,useState} from 'react'
import {api} from './api'
import type {Graph,Mutation} from './types'
import {personName} from './types'
type Props={onWorking:(v:boolean)=>void;onDraft:(v:boolean)=>void;graph:Graph;selected:string|null;busy:boolean;mutate:(m:Mutation)=>Promise<boolean>}
type Photo={id:string;asset_hash:string;original_name:string;title:string}
export function BatchPhotos({graph,selected,busy,mutate,onWorking,onDraft}:Props){
 const [files,setFiles]=useState<File[]>([])
 const [ready,setReady]=useState<Photo[]>([])
 const [errors,setErrors]=useState<string[]>([])
 const [progress,setProgress]=useState(0)
 const [working,setWorking]=useState(false)
 const [person,setPerson]=useState(selected||'')
 const [skip,setSkip]=useState(true)
 const [message,setMessage]=useState('')
 const cancel=useRef(false)
 useEffect(()=>{onWorking(working)},[working,onWorking])
 useEffect(()=>{onDraft(files.length>0||ready.length>0)},[files.length,ready.length,onDraft])
 useEffect(()=>()=>{onWorking(false);onDraft(false)},[onWorking,onDraft])
 const known=new Set(graph.records.filter(r=>r.kind==='photo').map(r=>r.asset_hash))
 async function prepare(){
   setWorking(true);setReady([]);setErrors([]);setProgress(0);setMessage('')
   cancel.current=false
   const output:Photo[]=[],failures:string[]=[]
   for(const [i,file] of files.entries()){
     if(cancel.current)break
     try{
       const asset=await api.stageAsset(graph.id,file)
       if(!asset.mime.startsWith('image/'))throw new Error('Не является фотографией')
       output.push({id:crypto.randomUUID(),asset_hash:asset.hash,original_name:file.name.slice(0,255),title:file.name.slice(0,300)})
     }catch(e){failures.push(file.name+': '+(e instanceof Error?e.message:'Ошибка'))}
     setProgress(i+1)
   }
   setReady(output);setErrors(failures);setWorking(false)
   if(cancel.current)setMessage('Подготовка остановлена. Можно сохранить обработанные файлы или отменить.')
 }
 const duplicates=ready.reduce((state,p)=>{if(state.hashes.has(p.asset_hash))state.count++;else state.hashes.add(p.asset_hash);return state},{hashes:new Set(known),count:0}).count
 return <details className="batch-photos"><summary>Массовый импорт фотографий</summary>
 <p className="muted">Выберите до 200 фото за одну операцию. Копии сохраняются в архиве; оригиналы не изменяются. Дубли проверяются по содержимому.</p>
 <input aria-label="Несколько фотографий" type="file" multiple accept="image/jpeg,image/png,image/webp" disabled={busy||working} onChange={e=>{
    const chosen=Array.from(e.target.files||[])
    setReady([]);setErrors([]);setProgress(0);setFiles(chosen.slice(0,200));setMessage(chosen.length>200?'Выбраны первые 200 файлов':'')
 }}/>
 <label>Привязать все к человеку<select disabled={busy||working} value={person} onChange={e=>setPerson(e.target.value)}><option value="">Без привязки</option>{graph.people.map(p=><option value={p.id} key={p.id}>{personName(p)}</option>)}</select></label>
 <label><input type="checkbox" checked={skip} onChange={e=>setSkip(e.target.checked)}/> Пропускать дубликаты активных фото</label>
 <div className="actions"><button type="button" disabled={!files.length||busy||working} onClick={()=>void prepare()}>Подготовить ({files.length})</button>{working&&<button type="button" onClick={()=>{cancel.current=true}}>Остановить после текущего файла</button>}</div>
 {(working||progress>0)&&<progress max={Math.max(files.length,1)} value={progress}/>}
 {!!ready.length&&<><p>Готово: {ready.length}. Дубликатов: {duplicates}.</p><button type="button" className="primary" disabled={busy||working||(skip&&duplicates===ready.length)} onClick={async()=>{
   const ok=await mutate({op:'import_photos',photos:ready,person_id:person||null,skip_duplicates:skip})
   if(ok){setReady([]);setFiles([]);setMessage('Фотографии добавлены в архив. Операцию можно отменить.')}
 }}>Добавить фотографии</button></>}
 {!working&&files.length>0&&<button type="button" disabled={busy} onClick={()=>{setFiles([]);setReady([]);setErrors([]);setProgress(0);setMessage('Подготовка отменена')}}>Отменить подготовку</button>}
 {!!errors.length&&<details><summary>Ошибки ({errors.length})</summary>{errors.map((e,i)=><p key={i}>{e}</p>)}</details>}
 {message&&<p role="status">{message}</p>}
 </details>
}
