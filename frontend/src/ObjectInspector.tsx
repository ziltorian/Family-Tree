import {useMemo,useState} from 'react'
import type {ReactNode} from 'react'
import type {Graph} from './types'
import {dateLabel,customValueLabel} from './types'
import {knowledgeIndex,neighbors,timelineSections} from './knowledge'
import {WikiText} from './WikiText'
type Tab='overview'|'life'|'materials'|'links'
const tabs:{id:Tab;label:string}[]=[{id:'overview',label:'Обзор'},{id:'life',label:'История'},{id:'materials',label:'Материалы'},{id:'links',label:'Связи'}]
export function ObjectInspector({graph,id,busy,onInspect,onExplore,onDeleteEdge,header,children}:{onDeleteEdge?:(id:string)=>Promise<void>;graph:Graph;id:string;busy:boolean;onInspect:(id:string)=>void;onExplore:(id:string)=>void;header:ReactNode;children:ReactNode}){
 const [tab,setTab]=useState<Tab>('overview')
 const [limit,setLimit]=useState(24)
 const index=useMemo(()=>knowledgeIndex(graph),[graph])
 const item=index.nodes.get(id)
 const related=useMemo(()=>neighbors(index,id),[index,id])
 const materials=useMemo(()=>Array.from(new Map(related.filter(x=>x.node.record).map(x=>[x.node.id,x])).values()),[related])
 const chronology=useMemo(()=>timelineSections(materials),[materials])
 if(!item)return null
 const r=item.record,p=item.person
 const url=(action:string)=>'/api/v1/projects/'+graph.id+'/records/'+r?.id+'/'+action
 function select(t:Tab){setTab(t);setLimit(24)}
 return <section className="object-inspector">
 {header}
 <div className="object-inspector-summary"><small>{item.label} · {related.length} связей · {materials.length} материалов</small><button disabled={busy} onClick={()=>onExplore(id)}>Сеть знаний</button></div>
 <nav className="object-tabs" aria-label="Раздел карточки">{tabs.map(t=><button key={t.id} type="button" aria-pressed={tab===t.id} className={tab===t.id?'active':''} onClick={()=>select(t.id)}>{t.label}</button>)}</nav>
 {tab==='overview'&&<>{r?.kind==='photo'&&<img className="object-media" loading="lazy" alt={r.title} src={url('preview')}/>}
 {r?.kind==='audio'&&<audio className="object-media" controls preload="none" src={url('play')}/>}
 {r?.kind==='video'&&<video className="object-media" controls preload="none" src={url('play')}/>}
 {r?.asset_hash&&<a href={url('file')}>Оригинал файла</a>}
 {r?.geo&&<p>Координаты: {r.geo.latitude}, {r.geo.longitude} · {r.geo.source||'Источник не указан'}</p>}
 {r?.custom_type_id&&graph.types?.flatMap(t=>t.category==='node'&&t.id===r.custom_type_id?t.fields.map(f=><div className="field" key={f.id}><b>{f.name}</b><p>{customValueLabel(r.custom_values?.[f.id])||'—'}</p></div>):[])}
 {r?.transcript&&<details><summary>Расшифровка</summary><p>{r.transcript}</p></details>}{children}</>}
 {tab==='life'&&<div className="object-content">
 {p&&<><p>Рождение: {dateLabel(p.birth)||'Неизвестно'}</p>{p.death&&<p>Смерть: {dateLabel(p.death)}</p>}{p.name_history?.map((n,i)=><p key={i}>{[n.given_names,n.patronymic,n.family_name].filter(Boolean).join(' ')} · {dateLabel(n.start)||'?'} — {dateLabel(n.end)||'?'}</p>)}</>}
 {r&&<p>Дата записи: {dateLabel(r.date)||'Неизвестно'}</p>}
 {chronology.map(section=><section key={section.kind+section.label}><h3>{section.label}</h3>{section.items.map(({node,edge})=><button className="object-related" key={node.id} disabled={busy} onClick={()=>onInspect(node.id)}><small>{edge.label} · {dateLabel(node.record?.date||null)}</small><strong>{node.title}</strong></button>)}</section>)}
 {related.filter(x=>x.edge.details?.start||x.edge.details?.end).map(({node,edge})=><button className="object-related" disabled={busy} key={edge.id} onClick={()=>onInspect(node.id)}><small>{edge.details?.role||edge.label} · {dateLabel(edge.details?.start||null)||'?'} — {dateLabel(edge.details?.end||null)||'?'}</small><strong>{node.title}</strong></button>)}
 </div>}
 {tab==='materials'&&<div className="object-content">{materials.slice(0,limit).map(({node,edge})=><button className="object-related" disabled={busy} key={node.id} onClick={()=>onInspect(node.id)}>{node.record?.kind==='photo'&&<img loading="lazy" alt="" src={'/api/v1/projects/'+graph.id+'/records/'+node.record.id+'/preview'}/>}<span><small>{node.label} · {edge.label}</small><strong>{node.title}</strong><small>{dateLabel(node.record?.date||null)}</small></span></button>)}{materials.length>limit&&<button onClick={()=>setLimit(n=>n+24)}>Показать ещё</button>}{!materials.length&&<p className="muted">Нет связанных материалов.</p>}</div>}
 {tab==='links'&&<div className="object-content">{related.slice(0,limit).map(({node,edge})=><article key={edge.id}><button className="object-related" disabled={busy} onClick={()=>onInspect(node.id)}><small>{edge.details?.role||edge.label}</small><strong>{node.title}</strong><small>{edge.details?.status==='disputed'?'Спорно':edge.details?.status==='unverified'?'Гипотеза':node.label}</small></button>{onDeleteEdge&&!edge.id.startsWith('wiki:')&&<button className="danger" disabled={busy} onClick={()=>void onDeleteEdge(edge.id.startsWith('kin:')?edge.id.slice(4):edge.id.startsWith('participant:')?'person:'+edge.id.slice(12):edge.id.startsWith('record:')?'link:'+edge.id.slice(7):edge.id)}>Удалить связь</button>}{edge.note&&<p><WikiText graph={graph} value={edge.note} disabled={busy} onExplore={onInspect}/></p>}</article>)}{related.length>limit&&<button onClick={()=>setLimit(n=>n+24)}>Показать ещё</button>}{!related.length&&<p className="muted">Нет связанных объектов.</p>}</div>}
 </section>
}
