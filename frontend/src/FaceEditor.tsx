import {useRef,useState} from 'react'
import type {PointerEvent} from 'react'
import type {FaceRegion,Person} from './types'
import {personName} from './types'
import {api} from './api'
type Rect={x:number;y:number;width:number;height:number}
type Props={initialPerson?:string;projectId:string;recordId:string;src:string;people:Person[];faces:FaceRegion[];onChange:(faces:FaceRegion[])=>void;disabled:boolean}
export function FaceEditor({projectId,recordId,src,people,faces,onChange,disabled,initialPerson=''}:Props){
 const [person,setPerson]=useState(initialPerson)
 const [suggestions,setSuggestions]=useState<Rect[]>([])
 const [detecting,setDetecting]=useState(false)
 const [message,setMessage]=useState('')
 const [drawing,setDrawing]=useState<Rect|null>(null)
 const start=useRef<{x:number;y:number}|null>(null)
 const surface=useRef<HTMLDivElement>(null)
 const point=(e:PointerEvent)=>{
   const b=surface.current!.getBoundingClientRect()
   return {x:Math.max(0,Math.min(1,(e.clientX-b.left)/b.width)),y:Math.max(0,Math.min(1,(e.clientY-b.top)/b.height))}
 }
 const rect=(a:{x:number;y:number},b:{x:number;y:number}):Rect=>({x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),width:Math.abs(a.x-b.x),height:Math.abs(a.y-b.y)})
 return <fieldset><legend>Ручная разметка людей на фото</legend>
 <p className="muted">Выберите известного вам человека и обведите область лица. Разметка хранится локально, автоматического определения личности нет.</p>
 <label>Человек<select disabled={disabled} value={person} onChange={e=>setPerson(e.target.value)}><option value="">Выберите человека</option>{people.map(p=><option key={p.id} value={p.id}>{personName(p)}</option>)}</select></label>
 <button type="button" disabled={disabled||detecting} onClick={async()=>{
   setDetecting(true);setMessage('')
   try{
     const result=await api.detectRegions(projectId,recordId)
     setSuggestions(result.regions)
     setMessage(result.regions.length?'Найдено областей: '+result.regions.length+'. Проверьте каждую вручную.':'Области не найдены. Можно продолжить ручную разметку.')
   }catch(e){setMessage(e instanceof Error?e.message:'Обнаружение недоступно')}
   finally{setDetecting(false)}
 }}> {detecting?'Обработка…':'Найти области лиц локально'} </button>
 {message&&<p role="status">{message}</p>}
 <div className="face-surface" ref={surface} onPointerDown={e=>{
   if(disabled||!people.some(p=>p.id===person)||e.button!==0)return
   e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);start.current=point(e);setDrawing({...start.current,width:0,height:0})
 }} onPointerMove={e=>{if(start.current)setDrawing(rect(start.current,point(e)))}} onPointerUp={e=>{
   if(!start.current)return
   const r=rect(start.current,point(e));start.current=null;setDrawing(null)
   if(!disabled&&people.some(p=>p.id===person)&&r.width>=.01&&r.height>=.01&&faces.length<200)onChange([...faces,{...r,id:crypto.randomUUID(),person_id:person}])
 }} onPointerCancel={()=>{start.current=null;setDrawing(null)}}>
 <img src={src} alt="Фото для ручной разметки" draggable={false}/>
 {[...faces,...(drawing?[{...drawing,id:'draft',person_id:person}]:[])].map(f=><div key={f.id} className="face-rect" style={{left:f.x*100+'%',top:f.y*100+'%',width:f.width*100+'%',height:f.height*100+'%'}}><span>{people.find(p=>p.id===f.person_id)?personName(people.find(p=>p.id===f.person_id)!):'Скрытый человек'}</span></div>)}
 {suggestions.map((r,i)=><div key={'suggestion:'+i} className="face-suggestion" style={{left:r.x*100+'%',top:r.y*100+'%',width:r.width*100+'%',height:r.height*100+'%'}}><span>{i+1}</span></div>)}
 </div>
 {suggestions.map((r,i)=><div className="trash" key={i}><span>Предложенная область {i+1}</span><button type="button" disabled={disabled||!people.some(p=>p.id===person)||faces.length>=200} onClick={()=>{
   onChange([...faces,{...r,id:crypto.randomUUID(),person_id:person}]);setSuggestions(old=>old.filter((_,j)=>j!==i))
 }}>Привязать выбранного</button><button type="button" onClick={()=>setSuggestions(old=>old.filter((_,j)=>j!==i))}>Пропустить</button></div>)}
 {!!suggestions.length&&<button type="button" onClick={()=>setSuggestions([])}>Очистить предложения</button>}
 {faces.map((f,i)=><div key={f.id} className="trash"><span>Область {i+1}: {people.find(p=>p.id===f.person_id)?personName(people.find(p=>p.id===f.person_id)!):'Скрытый человек'}</span><button type="button" disabled={disabled} onClick={()=>onChange(faces.filter(x=>x.id!==f.id))}>Убрать</button></div>)}
 </fieldset>
}
