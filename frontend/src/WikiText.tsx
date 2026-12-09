import {useMemo,useRef,useState} from 'react'
import type {Graph} from './types'
import {personName,recordTypeLabel,nameSearch} from './types'
import {parseWiki,wikiToken} from './wiki'
function options(graph:Graph){
 return [...graph.people.map(p=>({id:'p:'+p.id,title:personName(p),search:nameSearch(p).join(' '),kind:'Человек'})),...graph.records.map(r=>({id:'r:'+r.id,title:r.title,search:r.title,kind:recordTypeLabel(graph,r)}))]
}
export function WikiEditor({graph,label,value,onChange,disabled=false}:{graph:Graph;label:string;value:string;onChange:(v:string)=>void;disabled?:boolean}){
 const ref=useRef<HTMLTextAreaElement>(null)
 const [picker,setPicker]=useState(false),[query,setQuery]=useState('')
 const choices=useMemo(()=>options(graph).filter(o=>o.search.toLocaleLowerCase().includes(query.toLocaleLowerCase())).slice(0,30),[graph,query])
 function insert(id:string,title:string){
  const field=ref.current,start=field?.selectionStart??value.length,end=field?.selectionEnd??start
  const token=wikiToken(id,title),next=value.slice(0,start)+token+value.slice(end)
  if(next.length>100000)return
  onChange(next);setPicker(false);setQuery('')
  requestAnimationFrame(()=>{ref.current?.focus();ref.current?.setSelectionRange(start+token.length,start+token.length)})
 }
 return <div className="wiki-editor"><label>{label}<textarea ref={ref} rows={5} maxLength={100000} value={value} disabled={disabled} onChange={e=>onChange(e.target.value)}/></label><button type="button" disabled={disabled} onClick={()=>setPicker(v=>!v)}>[[ + Внутренняя ссылка ]]</button>{picker&&<div className="wiki-picker"><input aria-label="Найти объект для ссылки" autoFocus value={query} onChange={e=>setQuery(e.target.value)} placeholder="Имя или название"/>{choices.map(o=><button type="button" key={o.id} disabled={disabled} onClick={()=>insert(o.id,o.title)}>{o.title} · {o.kind}<small> {o.id.slice(-8)}</small></button>)}{!choices.length&&<small>Нет результатов</small>}</div>}<small>Ссылка хранит UUID, а не имя. При переименовании она не теряется.</small></div>
}
export function WikiText({graph,value,onExplore,disabled=false}:{graph:Graph;value:string;onExplore:(id:string)=>void;disabled?:boolean}){
 const parts=parseWiki(value)
 const names=new Map(options(graph).map(o=>[o.id,o.title]))
 return <>{parts.map((p,i)=>p.target?names.has(p.target)?<button className="wiki-link" key={i} type="button" disabled={disabled} onClick={()=>onExplore(p.target!)}>{names.get(p.target)}</button>:<span key={i} className="wiki-missing" title="Объект удалён или отсутствует">{p.text} (нет объекта)</span>:<span key={i}>{p.text}</span>)}</>
}
