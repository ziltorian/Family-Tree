import {useMemo,useState} from 'react'
import {ReactFlow,Background,Controls,MarkerType} from '@xyflow/react'
import type {Node,Edge} from '@xyflow/react'
import type {Graph} from './types'
import type {Theme} from './api'
import {dateLabel} from './types'
import {calendarLabel} from './dateSemantics'
import {knowledgeIndex,yearRange} from './knowledge'
import {archiveAt} from './timeMachine'
import {generationLayout} from './layout'
export function TimeMachine({graph,busy,onInspect,theme}:{graph:Graph;busy:boolean;onInspect:(id:string)=>void;theme:Theme}){
 const index=useMemo(()=>knowledgeIndex(graph),[graph])
 const [min,max]=useMemo(()=>yearRange(index),[index])
 const [chosen,setChosen]=useState(max),[unknown,setUnknown]=useState(true),[past,setPast]=useState(true)
 const year=Math.min(max,Math.max(min,chosen))
 const snapshot=useMemo(()=>archiveAt(index,year,unknown,past),[index,year,unknown,past])
 const position=useMemo(()=>{
  const map=new Map(generationLayout(graph.people,graph.relationships).map(p=>['p:'+p.id,{x:p.x,y:p.y}]))
  const base=Array.from(map.values()).reduce((m,p)=>Math.max(m,p.y),0)+240
  graph.records.forEach((r,i)=>map.set('r:'+r.id,r.position||{x:(i%6)*250,y:base+Math.floor(i/6)*150}))
  return map
 },[graph])
 const nodes=useMemo<Node[]>(()=>snapshot.nodes.map(n=>({id:n.node.id,position:position.get(n.node.id)||{x:0,y:0},data:{label:<div><small>{n.node.label}</small><strong>{n.title}</strong><small>{n.state==='past'?'Умер к этому году':n.state==='uncertain'?'Дата / статус неясны':n.age||dateLabel(n.node.record?.date||null)}</small>{n.node.record?.date?.precision==='about'&&<small>{calendarLabel(n.node.record.date)}</small>}{n.node.person?.birth?.precision==='about'&&<small>Рождение: {calendarLabel(n.node.person.birth)||'приблизительно'}</small>}{n.node.person?.death?.precision==='about'&&<small>Смерть: {calendarLabel(n.node.person.death)||'приблизительно'}</small>}</div>},style:{width:205,background:'var(--paper)',color:'inherit',borderColor:'var(--line)',opacity:n.state==='past'?.55:1,borderStyle:n.state==='uncertain'?'dashed':'solid'},draggable:false})),[snapshot,position])
 const edges=useMemo<Edge[]>(()=>snapshot.edges.map(({edge,status})=>({id:edge.id,source:edge.from,target:edge.to,label:edge.label,style:{stroke:edge.category==='partner'?'#b9829a':'#769b92',strokeDasharray:status==='uncertain'?'5 4':undefined},markerEnd:edge.category==='parent'?{type:MarkerType.ArrowClosed}:undefined})),[snapshot])
 const events=snapshot.events
 return <section className="time-machine"><div className="section-heading"><h3>Семья в {year} году</h3><small>Только просмотр</small></div>
 <label>Год<input aria-label="Исторический год" type="range" min={min} max={max} value={year} onChange={e=>setChosen(Number(e.target.value))}/></label>
 <div className="actions"><button disabled={year<=min} onClick={()=>setChosen(year-1)}>← Год</button><button disabled={year>=max} onClick={()=>setChosen(year+1)}>Год →</button><button onClick={()=>setChosen(max)}>Последний год</button><label className="inline-check"><input type="checkbox" checked={unknown} onChange={e=>setUnknown(e.target.checked)}/> Неопределённые сведения</label><label className="inline-check"><input type="checkbox" checked={past} onChange={e=>setPast(e.target.checked)}/> Ушедшие из жизни</label></div>
 <p className="muted">{snapshot.nodes.length} из {snapshot.total} объектов · {snapshot.uncertain} с неопределёнными датами. Возраст — диапазон по году. Пунктир означает, что существование связи в этот год не подтверждено; родство и брак без даты не становятся историческим фактом. Карточка открывает актуальные сведения, а не изменяет архив.</p>
 <div className="time-machine-canvas"><ReactFlow nodes={nodes} edges={edges} colorMode={theme} fitView fitViewOptions={{padding:.2}} nodesDraggable={false} nodesConnectable={false} deleteKeyCode={null} minZoom={.05} onNodeClick={(_,n)=>{if(!busy)onInspect(n.id)}}><Background/><Controls showInteractive={false}/></ReactFlow></div>
 <h3>События и ориентиры этого года ({events.length})</h3>{events.slice(0,50).map(n=><button key={n.node.id} className="object-related" disabled={busy} onClick={()=>onInspect(n.node.id)}><small>{n.node.label} · {calendarLabel(n.node.record?.date||null)||dateLabel(n.node.record?.date||null)}</small><strong>{n.title}</strong></button>)}{events.length>50&&<p className="muted">Показаны первые 50 из {events.length} записей. Остальные доступны через хронологию.</p>}{!events.length&&<p>Нет записей с определённым годом или приблизительным ориентиром.</p>}
 </section>
}
