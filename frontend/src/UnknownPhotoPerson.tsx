import {useState} from 'react'
import type {ArchiveRecord,FaceRegion,Mutation,Person} from './types'
import {emptyPerson} from './types'
import {FaceEditor} from './FaceEditor'
export function UnknownPhotoPerson({projectId,record,busy,mutate,onClose}:{projectId:string;record:ArchiveRecord;busy:boolean;mutate:(m:Mutation)=>Promise<boolean>;onClose:()=>void}){
 const [id]=useState(()=>crypto.randomUUID())
 const [label,setLabel]=useState('Неизвестный участник · '+record.title.slice(0,230))
 const [note,setNote]=useState('')
 const [faces,setFaces]=useState<FaceRegion[]>([])
 const person:Person={...emptyPerson(),display_label:label,id,position:{x:0,y:0}}
 return <section className="record-editor"><h2>Неизвестный человек на фотографии</h2><p className="muted">Временная карточка, не установленная личность. Обведите ровно одну область или оставьте её пустой. Имя, родство и жизненный статус не предполагаются. Карточка и связь с фото сохраняются одной операцией.</p>
 <label>Временная метка<input disabled={busy} maxLength={300} value={label} onChange={e=>setLabel(e.target.value)}/></label>
 <label>Наблюдение<textarea disabled={busy} maxLength={20000} value={note} onChange={e=>setNote(e.target.value)}/></label>
 <FaceEditor projectId={projectId} recordId={record.id} src={'/api/v1/projects/'+projectId+'/records/'+record.id+'/preview'} people={[person]} initialPerson={id} faces={faces} onChange={v=>setFaces(v.slice(-1))} disabled={busy}/>
 <div className="actions"><button className="primary" disabled={busy||!label.trim()} onClick={async()=>{const ok=await mutate({op:'add_person_from_record',id,person:{...emptyPerson(),display_label:label.trim(),notes:note},record_id:record.id,...(faces[0]?{face:faces[0]}:{})});if(ok)onClose()}}>Создать неизвестного участника</button><button disabled={busy} onClick={onClose}>Отмена</button></div></section>
}
