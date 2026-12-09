import {useMemo,useState} from 'react'
import type {Graph} from './types'
import {personName} from './types'
import {analyze,birthdays,commonAncestors,kinship,relationshipPath} from './research'
import type {Issue,ParentMode} from './research'

type Props={graph:Graph;selected:string|null;busy:boolean;onPerson:(id:string)=>void;onRecord:(id:string)=>void}
export function Research({graph,selected,busy,onPerson,onRecord}:Props){
 const [tab,setTab]=useState<'stats'|'kinship'|'issues'|'calendar'>('stats')
 const [a,setA]=useState(selected||'')
 const [b,setB]=useState('')
 const [mode,setMode]=useState<ParentMode>('all')
 const [partners,setPartners]=useState(false)
 const [filter,setFilter]=useState<Issue['kind']|'all'>('all')
 const [limit,setLimit]=useState(50)
 const report=useMemo(()=>analyze(graph),[graph])
 const path=useMemo(()=>a&&b?relationshipPath(graph,a,b,mode,partners):null,[graph,a,b,mode,partners])
 const ancestors=useMemo(()=>a&&b?commonAncestors(graph,a,b,mode):[],[graph,a,b,mode])
 const names=new Map(graph.people.map(p=>[p.id,personName(p)]))
 const records=new Map(graph.records.map(r=>[r.id,r.title]))
 const issues=report.issues.filter(i=>filter==='all'||i.kind===filter)
 const max=Math.max(1,...report.histogram.map(([,n])=>n))
 const labels={missing:'Пробелы',contradiction:'Даты',duplicate:'Возможные дубли',unlinked:'Без связей',evidence:'Источники и версии'}
 const navigatePerson=(id:string)=>{if(!busy)onPerson(id)}
 return <section className="research-inbox"><h2>Исследование семьи</h2><p className="muted">Анализ записанных сведений; приложение не дополняет архив автоматически.</p>
 <div className="record-toolbar">{([['stats','Статистика'],['kinship','Родство'],['issues','Что проверить'],['calendar','Семейные даты']] as const).map(([key,title])=><button key={key} className={tab===key?'active':''} onClick={()=>setTab(key)}>{title}</button>)}</div>
 {tab==='stats'&&<>
 <div className="research-stats">{[['Людей',report.people],['Материалов',report.records],['Связей',report.relationships],['Связанных групп',report.components],['Средняя продолжительность жизни',report.averageLife===null?'Нет данных':report.averageLife.toFixed(1)+' лет']].map(([label,value])=><article className="record-card" key={label}><small>{label}</small><h2>{value}</h2></article>)}</div>
 <p className="muted">Продолжительность жизни рассчитана только для {report.lifeCount} человек с точными непротиворечивыми датами рождения и смерти; это не оценка для всей семьи.</p>
 <h3>Заполненность</h3>{[['Дата рождения',report.knownBirth],['Дата смерти',report.knownDeath],['Два или более записанных родителя',report.withParents],['Есть фото',report.withPhotos]].map(([name,n])=><div className="research-meter" key={name}><span>{name} · {n}/{report.people}</span><progress max={Math.max(report.people,1)} value={Number(n)}/></div>)}
 <h3>Рождения по десятилетиям</h3><p className="muted">Только точные даты и однозначно указанные годы.</p>{report.histogram.map(([y,n])=><div className="research-meter" key={y}><span>{y}–{y+9}: {n}</span><progress max={max} value={n}/></div>)}
 </>}
 {tab==='kinship'&&<>
 <div className="record-editor"><label>Первый человек<select value={a} onChange={e=>setA(e.target.value)}><option value="">Выберите</option>{graph.people.map(p=><option key={p.id} value={p.id}>{personName(p)}</option>)}</select></label>
 <label>Второй человек<select value={b} onChange={e=>setB(e.target.value)}><option value="">Выберите</option>{graph.people.map(p=><option key={p.id} value={p.id}>{personName(p)}</option>)}</select></label>
 <label>Тип родительских связей<select value={mode} onChange={e=>setMode(e.target.value as ParentMode)}><option value="all">Все записанные</option><option value="biological">Только биологические (явно отмеченные)</option></select></label>
 <label className="inline-check"><input type="checkbox" checked={partners} onChange={e=>setPartners(e.target.checked)}/> Включить партнёров в кратчайший путь</label></div>
 {a&&b&&<><h3>Кратчайший путь</h3>{path===null?<p>Связь в записанном графе не найдена.</p>:<><p>{path.length} переходов</p><button disabled={busy} onClick={()=>navigatePerson(a)}>{names.get(a)}</button>{path.map((s,i)=><div className="kinship-step" key={i}><small>↓ {s.direction==='parent'?'Родитель':s.direction==='child'?'Ребёнок':'Партнёр'} · {s.relation.subtype}</small><button disabled={busy} onClick={()=>navigatePerson(s.to)}>{names.get(s.to)}</button></div>)}</>}
 <h3>Общие предки и прямые линии</h3><p className="muted">Показаны кратчайшие пути по родительским связям. Не учитывается пол; несколько общих предков могут давать разные варианты.</p>{ancestors.slice(0,50).map(x=><article className="record-card" key={x.id}><button disabled={busy} onClick={()=>navigatePerson(x.id)}>{names.get(x.id)}</button><p>{kinship(x)} · {x.distanceA} / {x.distanceB} покол.</p></article>)}{ancestors.length>50&&<p>Показаны 50 ближайших из {ancestors.length}.</p>}{!ancestors.length&&<p>Общий предок в записанных связях не найден.</p>}</>}
 </>}
 {tab==='issues'&&<><p className="muted">Пробелы не являются ошибками. Совпадение имён не доказывает идентичность. Ничего не объединяется или исправляется автоматически.</p>
 <select value={filter} onChange={e=>{setFilter(e.target.value as typeof filter);setLimit(50)}}><option value="all">Все ({report.issues.length})</option>{Object.entries(labels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>
 {issues.slice(0,limit).map((i,n)=><article className="record-card research-proposal" key={n}><small>{labels[i.kind]}</small><h3>{i.title}</h3><p>{i.detail}</p><div className="actions">{i.people.slice(0,20).map(id=><button key={id} disabled={busy} onClick={()=>navigatePerson(id)}>{names.get(id)||id}</button>)}{i.records.slice(0,20).map(id=><button key={id} disabled={busy} onClick={()=>onRecord(id)}>{records.get(id)||id}</button>)}</div></article>)}
 {issues.length>limit&&<button onClick={()=>setLimit(limit+50)}>Показать ещё ({issues.length-limit})</button>}
 {!issues.length&&<p>Нет результатов для фильтра.</p>}</>}
 {tab==='calendar'&&<><p className="muted">Дни рождения с точной датой, без записанной даты смерти (жизненный статус не проверен). Без напоминаний и внешней синхронизации.</p>{birthdays(graph).map(p=><div className="timeline-item" key={p.id}><span>{p.day.slice(3)}.{p.day.slice(0,2)}</span><button disabled={busy} onClick={()=>navigatePerson(p.id)}>{p.name}</button></div>)}</>}
 </section>
}
