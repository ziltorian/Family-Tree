import {TimeMachine} from './HistoricalTimeMachine'
import type {Theme} from './api'
import {InterviewView} from './InterviewView'
import {GeographyView} from './GeographyView'
import {useMemo,useState} from 'react'
import type {Graph,ArchiveRecord,Mutation,SavedCollectionInput} from './types'
import {personName,dateLabel,recordTypeLabel} from './types'
import {dateBounds,knowledgeIndex,searchKnowledge,defaultLens} from './knowledge'
import {anchorYear,calendarLabel} from './dateSemantics'
import {moments,exactYear,markerYear,anniversaryRecords,memoryRecords} from './museum'
type Collection={name:string;query:string;kind:string;before:string;after:string}
const initial=():Collection=>({name:'',query:'',kind:'all',before:'',after:''})
function load(project:string):Collection[]{try{const v=JSON.parse(localStorage.getItem('familytree:collections:'+project)||'[]');return Array.isArray(v)?v.filter(x=>x&&['name','query','kind','before','after'].every(k=>typeof x[k]==='string')).slice(0,30):[]}catch{return []}}
export function MuseumView({graph,selected,busy,onExplore,onInspect,mutate,onDraft,formBusy,theme}:{theme:Theme;onInspect?:(id:string)=>void;onDraft:(v:boolean)=>void;formBusy:boolean;mutate:(m:Mutation)=>Promise<boolean>;graph:Graph;selected:string|null;busy:boolean;onExplore:(id:string)=>void}){
 const [tab,setTab]=useState<'memories'|'lives'|'collections'|'geography'|'interviews'|'time'>('memories')
 const [random,setRandom]=useState<string|null>(null)
 const [chosen,setChosen]=useState<string[]>(()=>selected?[selected]:graph.people.slice(0,2).map(p=>p.id))
 const [ageMode,setAgeMode]=useState(false)
 const [collection,setCollection]=useState<Collection>(initial)
 const saved=(graph.saved_views||[]).flatMap(v=>v.kind==='collection'?[v]:[])
 const [legacy,setLegacy]=useState(()=>load(graph.id))
 const [error,setError]=useState('')
 const [limit,setLimit]=useState(36)
 const library=useMemo(()=>knowledgeIndex(graph),[graph])
 const pool=memoryRecords(graph),memory=pool.find(r=>r.id===random)||pool[0]
 const now=new Date(),md=String(now.getMonth()+1).padStart(2,'0')+'-'+String(now.getDate()).padStart(2,'0')
 const anniversary=anniversaryRecords(graph,md)
 const people=graph.people.filter(p=>chosen.includes(p.id))
 const lanes=useMemo(()=>people.map(p=>({person:p,birth:exactYear(p.birth),death:exactYear(p.death),events:moments(graph,p)})),[graph,chosen])
 const years=lanes.flatMap(l=>l.events.map(m=>markerYear(m.date)).filter((v):v is number=>v!==null))
 const lo=ageMode?0:Math.min(now.getFullYear()-1,...years),hi=ageMode?Math.max(1,...lanes.flatMap(l=>l.birth===null?[]:l.events.flatMap(m=>{const y=markerYear(m.date);return y===null||y<l.birth!?[]:[y-l.birth!]}))):Math.max(now.getFullYear(),...years)
 const x=(y:number)=>Math.max(0,Math.min(100,(y-lo)/Math.max(1,hi-lo)*100))
 function card(r:ArchiveRecord){return <article className="record-card museum-card" key={r.id}>{r.kind==='photo'&&<img loading="lazy" alt={r.title} src={'/api/v1/projects/'+graph.id+'/records/'+r.id+'/preview'}/>}{r.kind==='audio'&&<audio controls preload="none" src={'/api/v1/projects/'+graph.id+'/records/'+r.id+'/play'}/>} {r.kind==='video'&&<video controls preload="none" src={'/api/v1/projects/'+graph.id+'/records/'+r.id+'/play'}/>}<small>{recordTypeLabel(graph,r)} · {dateLabel(r.date)}</small><h3>{r.title}</h3>{onInspect&&<button disabled={busy} onClick={()=>onInspect('r:'+r.id)}>Подробности</button>}<p>{r.description.slice(0,500)}</p><button disabled={busy} onClick={()=>onExplore('r:'+r.id)}>Исследовать связи</button></article>}
 const validYear=(v:string)=>!v||(/^\d{1,4}$/.test(v)&&Number(v)>=1&&Number(v)<=9999)
 function valid(c:Collection){return !!c.name.trim()&&validYear(c.after)&&validYear(c.before)&&(!c.after||!c.before||Number(c.after)<=Number(c.before))}
 function unpack(v:SavedCollectionInput):Collection{return {name:v.name,query:v.query,kind:v.category,after:v.after===null?'':String(v.after),before:v.before===null?'':String(v.before)}}
 async function persist(c:Collection){if(!valid(c)){setError('Проверьте название и границы периода');return false}setError('');return mutate({op:'add_view',id:crypto.randomUUID(),view:{kind:'collection',name:c.name.trim(),query:c.query,category:c.kind,after:c.after?Number(c.after):null,before:c.before?Number(c.before):null}})}
 async function migrateLegacy(i:number){if(await persist(legacy[i])){const next=legacy.filter((_,j)=>i!==j);try{localStorage.setItem('familytree:collections:'+graph.id,JSON.stringify(next));setLegacy(next)}catch{setError('Коллекция сохранена; старая локальная копия осталась')}}}
 const matches=searchKnowledge(library,collection.query,defaultLens()).filter(n=>{
  if(collection.kind!=='all'&&n.category!==collection.kind)return false
  if(!collection.before&&!collection.after)return true
  const d=n.record?.date||n.person?.birth||null
  const estimate=d?.precision==='about'?anchorYear(d):null
  const [a,b]=estimate!==null?[estimate,estimate]:dateBounds(d)
  return (!collection.after||(b!==null&&b>=Number(collection.after)))&&(!collection.before||(a!==null&&a<=Number(collection.before)))
 })
 const categories=new Map([...library.nodes.values()].map(n=>[n.category,n.label]))
 return <section className="museum"><h2>Семейный музей</h2><p className="muted">Один архив — разные способы вспоминать и исследовать. Просмотр не изменяет записи. Интервью и сохранение коллекций — явные операции.</p><div className="actions museum-tabs">{(['memories','lives','collections','geography','interviews','time'] as const).map((t,i)=><button key={t} disabled={busy&&tab!==t} aria-pressed={tab===t} className={tab===t?'active':''} onClick={()=>setTab(t)}>{['Воспоминания','Линии жизни','Умные коллекции','География','Интервью','Машина времени'][i]}</button>)}</div>
 {tab==='time'&&<TimeMachine graph={graph} theme={theme} busy={busy} onInspect={onInspect||onExplore}/>}
 {tab==='interviews'&&<InterviewView graph={graph} selected={selected} busy={formBusy} onDraft={onDraft} mutate={mutate} onExplore={onExplore}/>}
 {tab==='geography'&&<GeographyView graph={graph} selected={selected} busy={busy} onExplore={onExplore}/>}
 {tab==='memories'&&<><div className="section-heading"><h3>Случайное воспоминание</h3><button disabled={!pool.length} onClick={()=>{const other=pool.filter(r=>r.id!==memory?.id);setRandom((other.length?other:pool)[Math.floor(Math.random()*(other.length||pool.length))]?.id||null)}}>Другое воспоминание</button></div>{memory?card(memory):<p>Добавьте материалы семейной истории.</p>}<h3>В этот день · {now.toLocaleDateString('ru-RU',{day:'numeric',month:'long'})}</h3><p className="muted">Только материалы с точной календарной датой.</p><div className="record-grid">{anniversary.map(card)}</div>{!anniversary.length&&<p>Записанных событий на эту дату нет.</p>}</>}
 {tab==='lives'&&<><h3>Сравнение поколений</h3><label>Люди (до 6)<select multiple size={Math.min(7,Math.max(2,graph.people.length))} value={chosen} onChange={e=>setChosen(Array.from(e.target.selectedOptions).map(o=>o.value).slice(0,6))}>{graph.people.map(p=><option key={p.id} value={p.id}>{personName(p)}</option>)}</select></label><label className="inline-check"><input type="checkbox" checked={ageMode} onChange={e=>setAgeMode(e.target.checked)}/> Сравнивать по возрасту, а не по календарным годам</label><p className="muted">Точки показывают год, не точный возраст. Пунктирные точки — приблизительные ориентиры. Разница годов рождения и события может отличаться от возраста на день события на один год. Неизвестные и приблизительные даты — отдельно. Линия между известными годами рождения и смерти не утверждает непрерывность записанных сведений.</p>
 <div className="life-axis"><span>{lo}{ageMode?' лет':''}</span><span>{hi}{ageMode?' лет':''}</span></div>
 {lanes.map(l=><article key={l.person.id} className="life-lane"><button disabled={busy} onClick={()=>onExplore('p:'+l.person.id)}>{personName(l.person)}</button><small>{dateLabel(l.person.birth)} — {dateLabel(l.person.death)}</small>
 <div className="life-track">{l.birth!==null&&l.death!==null&&l.death>=l.birth&&<div className="life-span" style={{left:x(ageMode?0:l.birth)+'%',width:Math.max(0,x(ageMode?l.death-l.birth:l.death)-x(ageMode?0:l.birth))+'%'}}/>}{l.events.flatMap(m=>{const y=markerYear(m.date);if(y===null||(ageMode&&(l.birth===null||y<l.birth)))return [];const pos=ageMode?y-l.birth!:y;return [<button key={m.id} title={m.title+' · '+(calendarLabel(m.date)||dateLabel(m.date))} aria-label={m.title+' · '+(calendarLabel(m.date)||dateLabel(m.date))} disabled={busy} className={'life-marker'+(m.date.precision==='about'?' approximate-marker':'')} style={{left:x(pos)+'%'}} onClick={()=>onExplore(m.target)}/>]})}</div>
 <div className="life-events">{l.events.map(m=><button key={m.id} disabled={busy} onClick={()=>onExplore(m.target)}>{dateLabel(m.date)||'Неизвестно'} · {m.title}</button>)}</div></article>)}{!lanes.length&&<p>Выберите людей для сравнения.</p>}</>}
 {tab==='collections'&&<><h3>Коллекция по запросу</h3><p className="muted">Состав пересчитывается из данных архива. Условие поиска сохраняется в архиве и переносится вместе с ним.</p><div className="kg-filter-grid"><label>Название<input value={collection.name} maxLength={80} onChange={e=>setCollection({...collection,name:e.target.value})}/></label><label>Текст / тема<input maxLength={1000} value={collection.query} onChange={e=>{setCollection({...collection,query:e.target.value});setLimit(36)}}/></label><label>Тип<select value={collection.kind} onChange={e=>setCollection({...collection,kind:e.target.value})}><option value="all">Все</option>{[...categories].map(([k,v])=><option value={k} key={k}>{v}</option>)}</select></label><label>Не раньше года<input type="number" min="1" max="9999" value={collection.after} onChange={e=>setCollection({...collection,after:e.target.value})}/></label><label>Не позже года<input type="number" min="1" max="9999" value={collection.before} onChange={e=>setCollection({...collection,before:e.target.value})}/></label></div><div className="actions"><button disabled={busy||!valid(collection)} onClick={()=>void persist(collection)}>Сохранить коллекцию</button><button onClick={()=>setCollection(initial())}>Очистить</button></div>{saved.map(c=><div className="actions" key={c.id}><button onClick={()=>{setCollection(unpack(c));setLimit(36)}}>{c.name}</button><button disabled={busy} aria-label={'Удалить '+c.name} onClick={()=>void mutate({op:'delete_view',id:c.id})}>×</button></div>)}{!!legacy.length&&<details><summary>Старые локальные коллекции ({legacy.length})</summary>{legacy.map((c,i)=><div className="actions" key={i}><button onClick={()=>setCollection(c)}>{c.name}</button><button disabled={busy} onClick={()=>void migrateLegacy(i)}>Перенести в архив</button></div>)}</details>}{error&&<p role="alert">{error}</p>}<h3>Найдено: {matches.length}</h3><div className="record-grid">{matches.slice(0,limit).map(n=>n.record?card(n.record):<article className="record-card" key={n.id}><small>{n.label}</small><h3>{n.title}</h3><button disabled={busy} onClick={()=>onExplore(n.id)}>Исследовать связи</button></article>)}</div>{matches.length>limit&&<button onClick={()=>setLimit(n=>n+36)}>Показать ещё</button>}</>}
 </section>
}
