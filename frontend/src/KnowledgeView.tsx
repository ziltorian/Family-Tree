import {HelpTip} from './HelpTip'
import {memo,useEffect,useMemo,useState} from 'react'
import {GroupEditor} from './GroupEditor'
import {groupProjection,groupColors} from './groups'
import {WikiText} from './WikiText'
import {ReactFlow,Background,Controls,MiniMap,ReactFlowProvider,useStore,useReactFlow} from '@xyflow/react'
import {GraphNodeCard,graphPortraits} from './GraphNodeCard'
import {graphWire,routeGraphEdges} from './graphEdges'
import {generationLayout} from './layout'
import {canvasKeyboardPoint,canvasMenuPoint,useCanvasMenu} from './CanvasMenu'
import type {CanvasAction,MenuRequest} from './CanvasMenu'
import type {PortraitFace} from './PersonPortrait'
import {canvasFit} from './canvasViewport'
import type {Node,Edge,NodeProps} from '@xyflow/react'
import type {Graph,Mutation,SavedLensInput} from './types'
import type {Theme} from './api'
import {dateLabel,lifeLabel,customValueLabel} from './types'
import {knowledgeIndex,defaultLens,historicalState,neighborhood,neighbors,knowledgePath,searchKnowledge,yearRange,historicalTitle,timelineSections} from './knowledge'
import type {KnowledgeNode,Lens} from './knowledge'
type KNode=Node<{item:KnowledgeNode;center:boolean;historical:string;project:string;revision:number;portrait?:PortraitFace|null;year:number|null;groupColor?:string;groupName?:string;groupCount?:number},'knowledge'>
function KnowledgeCard({data}:NodeProps<KNode>){
 const zoomLevel=useStore(s=>s.transform[2]<.23?'dot':s.transform[2]<.57?'compact':'full')
 const item=data.item
 return <GraphNodeCard title={historicalTitle(item,data.year)} category={data.groupName||item.label} person={item.person} record={item.record} portrait={data.portrait}
  project={data.project} revision={data.revision} selected={data.center} connectable={false}
  detail={data.groupCount===undefined?undefined:data.groupCount+' карточек'} style={data.groupColor?{borderColor:data.groupColor}:undefined}
  className={'knowledge-node kg-'+data.historical+' kg-'+zoomLevel}/>
}
const nodeTypes={knowledge:memo(KnowledgeCard)}
type SavedLens={name:string;lens:Lens;depth:number;center:string}
function readLenses(project:string):SavedLens[]{try{const x=JSON.parse(localStorage.getItem('familytree:lenses:'+project)||'[]');return Array.isArray(x)?x.filter(v=>v&&typeof v.name==='string'&&typeof v.center==='string'&&Number.isInteger(v.depth)&&v.depth>=1&&v.depth<=4&&v.lens&&Array.isArray(v.lens.categories)&&Array.isArray(v.lens.relations)&&typeof v.lens.query==='string'&&(v.lens.year===null||Number.isInteger(v.lens.year))&&typeof v.lens.unknown==='boolean').slice(0,30):[]}catch{return []}}
function View({graph,initial,theme,busy,onPerson,onRecord,mutate,onDraft,formBusy}:{onDraft:(v:boolean)=>void;formBusy:boolean;mutate:(m:Mutation)=>Promise<boolean>;graph:Graph;initial:string|null;theme:Theme;busy:boolean;onPerson:(id:string)=>void;onRecord:(id:string)=>void}){
 const index=useMemo(()=>knowledgeIndex(graph),[graph])
 const flow=useReactFlow<KNode,Edge>()
 const requestMenu=useCanvasMenu()
 const portraits=useMemo(()=>graphPortraits(graph.records),[graph.records])
 const [controlsOpen,setControlsOpen]=useState(false)
 const [backlinksOpen,setBacklinksOpen]=useState(false)
 const [mapOpen,setMapOpen]=useState(false)
 const [center,setCenter]=useState<string>(initial&&index.nodes.has(initial)?initial:index.nodes.keys().next().value||'')
 const [trail,setTrail]=useState<string[]>([])
 useEffect(()=>{if(!index.nodes.has(center)){setCenter(index.nodes.keys().next().value||'');setTrail([]);setTarget('')}},[index,center])
 const [depth,setDepth]=useState(1)
 const [lens,setLens]=useState<Lens>(defaultLens)
 const saved=(graph.saved_views||[]).flatMap(v=>v.kind==='lens'?[v]:[])
 const thematic=useMemo(()=>(graph.saved_views||[]).flatMap(v=>v.kind==='group'?[v]:[]),[graph.saved_views])
 const [collapsed,setCollapsed]=useState<Set<string>>(()=>new Set())
 function toggleGroup(id:string){setCollapsed(old=>{const next=new Set(old);if(next.has(id))next.delete(id);else next.add(id);return next})}
 const [legacy,setLegacy]=useState(()=>readLenses(graph.id))
 const [lensName,setLensName]=useState('')
 const [error,setError]=useState('')
 const [target,setTarget]=useState('')
 const [mode,setMode]=useState<'graph'|'bio'|'photos'|'timeline'>('graph')
 const focus=index.nodes.get(center)
 const [firstYear,lastYear]=useMemo(()=>yearRange(index),[index])
 const minYear=Math.min(firstYear,lens.year??firstYear),maxYear=Math.max(lastYear,lens.year??lastYear)
 const projection=useMemo(()=>neighborhood(index,center,depth,lens),[index,center,depth,lens])
 const hits=useMemo(()=>searchKnowledge(index,lens.query,lens),[index,lens])
 const route=useMemo(()=>target?knowledgePath(index,center,target,lens):null,[index,center,target,lens])
 const categories=new Map([...index.nodes.values()].map(n=>[n.category,n.label]))
 const relationTypes=new Map(index.edges.map(e=>[e.category,e.label]))
 const direct=neighbors(index,center,lens)
 function jump(id:string){if(id===center||!index.nodes.has(id))return;setTrail(t=>[...t,center]);setCenter(id);setTarget('');setMode('graph')}
 function open(n:KnowledgeNode){if(busy)return;n.person?onPerson(n.person.id):n.record&&onRecord(n.record.id)}
 async function saveLens(v:SavedLens){
  if(!index.nodes.has(v.center)){setError('Центр линзы недоступен');return false}
  const view:SavedLensInput={kind:'lens',name:v.name,center:v.center,depth:v.depth,lens:v.lens}
  return mutate({op:'add_view',id:crypto.randomUUID(),view})
 }
 function applyLens(v:SavedLens){if(!index.nodes.has(v.center)){setError('Центр линзы удалён; восстановите карточку');return}setError('');setLens(v.lens);setDepth(v.depth);jump(v.center);setTarget('')}
 async function migrateLegacy(i:number){if(await saveLens(legacy[i])){const next=legacy.filter((_,j)=>j!==i);try{localStorage.setItem('familytree:lenses:'+graph.id,JSON.stringify(next));setLegacy(next)}catch{setError('Линза сохранена в архиве; старую копию удалить не удалось')}}}
 const {distances,visibleIds,positions,edges}=useMemo(()=>{
  const pathIds=new Set(route?.map(p=>p.edge.id))
  const distances=new Map(projection.distances)
  if(route)route.forEach((step,i)=>{if(!distances.has(step.id)&&distances.size<250)distances.set(step.id,i+1)})
  const projectedEdges=new Set(projection.edges.map(e=>e.id))
  const sourceEdges=index.edges.filter(e=>distances.has(e.from)&&distances.has(e.to)&&(projectedEdges.has(e.id)||pathIds.has(e.id)))
  const display=groupProjection(distances,sourceEdges,thematic,collapsed,center)
  const visiblePeople=graph.people.filter(p=>display.visible.has('p:'+p.id))
  const visibleRelations=sourceEdges.filter(e=>e.category==='parent'||e.category==='partner').map(e=>e.id.slice(4))
  const visibleRelationIds=new Set(visibleRelations)
  const families=generationLayout(visiblePeople,graph.relationships.filter(r=>visibleRelationIds.has(r.id)))
  const familyPositions=new Map(families.map(p=>['p:'+p.id,p]))
  const centerRow=familyPositions.get(center)?.y||0
  const materials=[...display.visible].filter(([id])=>!familyPositions.has(id)).sort(([a,x],[b,y])=>{
   const first=index.nodes.get(a),second=index.nodes.get(b)
   return x-y||(first?.category||'').localeCompare(second?.category||'')||(first?.title||a).localeCompare(second?.title||b,'ru')
  })
  const materialX=families.length?Math.max(...families.map(p=>p.x))+330:0
  const materialAnchors=new Map<string,number[]>()
  for(const edge of display.edges){
   const from=familyPositions.get(edge.from),to=familyPositions.get(edge.to)
   if(Boolean(from)===Boolean(to))continue
   const id=from?edge.to:edge.from
   const anchors=materialAnchors.get(id)||[]
   anchors.push((from||to)!.y)
   materialAnchors.set(id,anchors)
  }
  const materialColumns=Math.max(3,Math.min(8,Math.ceil(Math.sqrt(materials.length))))
  const materialRows=new Map<number,number>()
  const materialPositions=new Map(materials.map(([id,distance])=>{
   const anchors=materialAnchors.get(id)
   let y=anchors?.length?Math.round(anchors.reduce((sum,n)=>sum+n,0)/(anchors.length*180))*180:centerRow+Math.max(0,distance-1)*180
   while((materialRows.get(y)||0)>=materialColumns)y+=180
   const slot=materialRows.get(y)||0
   materialRows.set(y,slot+1)
   return [id,{x:materialX+slot*250,y:y-centerRow}]
  }))
  const positions:KNode[]=[...display.visible].map(([id,d])=>{
   const group=id.startsWith('g:')?thematic.find(g=>'g:'+g.id===id):thematic.find(g=>g.members.includes(id))
   const item=index.nodes.get(id)||{id,title:group?.name||'Группа',category:'group',label:'Тематическая группа',search:''}
   const personPosition=familyPositions.get(id)
   return {id,type:'knowledge',position:personPosition?{x:personPosition.x,y:personPosition.y-centerRow}:materialPositions.get(id)!,
    data:{item,center:d===0,historical:lens.year===null?'present':historicalState(item,lens.year),project:graph.id,revision:graph.revision,portrait:item.person?portraits.get(item.person.id):null,year:lens.year,groupColor:group?groupColors[group.color]:undefined,groupName:group?.name,groupCount:display.members.get(id)?.length}}
  })
  const visibleIds=new Set(distances.keys())
  const parentEdges=new Set<string>(),partnerEdges=new Set<string>()
  const projected:Edge[]=display.edges.map(e=>{
   const isPath=e.edges.some(x=>pathIds.has(x.id))
   const first=e.edges[0]
   if(first.category==='parent')parentEdges.add(e.id)
   if(first.category==='partner')partnerEdges.add(e.id)
   const tone=isPath?'route':partnerEdges.has(e.id)?'partner':first.category==='source'?'source':parentEdges.has(e.id)?'kin':'material'
   return {id:e.id,source:e.from,target:e.to,ariaLabel:e.edges.length>1?e.edges.length+' связей':first.label,
    style:graphWire(tone,e.edges.length>1||first.category==='adoptive'||first.category==='partner'||e.edges.some(x=>x.category==='source'||x.details?.status==='unverified'||x.details?.status==='disputed'))}
  })
  const edges=routeGraphEdges(projected,new Map(positions.map(n=>[n.id,n.position])),parentEdges,partnerEdges)
  return {distances,visibleIds,positions,edges}
 },[center,collapsed,graph,index,lens.year,portraits,projection,route,thematic])
 function edgeActions(edge:Edge):CanvasAction[]{
  return [edge.source,edge.target].flatMap((id,end)=>{
   const endpoint=positions.find(node=>node.id===id)
   if(!endpoint||id===center)return []
   const title=historicalTitle(endpoint.data.item,lens.year)
   return id.startsWith('g:')?[{label:'Раскрыть группу «'+title+'»',run:()=>toggleGroup(id.slice(2))}]:
    [{label:(end?'К карточке':'К началу связи')+' «'+title+'»',run:()=>jump(id)}]
  })
 }
 function openMenu(point:Pick<MenuRequest,'x'|'y'|'origin'>,node?:KNode,edge?:Edge){
  const local:CanvasAction[]=node?node.id.startsWith('g:')?[{label:'Раскрыть группу',run:()=>toggleGroup(node.id.slice(2))}]:[
   {label:'Исследовать связи',run:()=>jump(node.id),disabled:node.id===center},
   {label:'Открыть запись',run:()=>open(node.data.item),disabled:busy},
  ]:edge?edgeActions(edge):[]
  requestMenu({...point,title:node?.data.item.title||edge?.ariaLabel||'Сеть знаний',actions:[
   ...local,{label:'Фильтры и режимы сети',run:()=>setControlsOpen(v=>!v)},
   {label:'Связанные записи',run:()=>setBacklinksOpen(v=>!v)},
   {label:'Вместить граф',run:()=>void flow.fitView(canvasFit)},
   {label:mapOpen?'Скрыть мини-карту':'Показать мини-карту',run:()=>setMapOpen(v=>!v)},
  ]})
 }
 const toggle=(key:'categories'|'relations',id:string,all:string[])=>setLens(l=>{const current=l[key].length?l[key]:all;const next=current.includes(id)?current.filter(x=>x!==id):[...current,id];return {...l,[key]:next.length?next:['__none__']}})
 const renderRelated=({edge,node}:{edge:typeof direct[number]['edge'];node:KnowledgeNode},i:number,uncertain=false)=><article className={'kg-related'+(uncertain?' kg-uncertain':'')} key={edge.id+':'+i}>{node.record?.kind==='photo'&&<img loading="lazy" alt={node.title} src={'/api/v1/projects/'+graph.id+'/records/'+node.record.id+'/preview'}/>}<div><small>{edge.label} · {node.label} · {dateLabel(node.record?.date||null)}{uncertain?' · Дата с неопределённостью':''}</small><h3>{node.title}</h3>{mode==='bio'&&<><p><WikiText graph={graph} value={node.record?.description||edge.note} onExplore={jump}/></p>{edge.details&&<div><p>{edge.details.role} · {dateLabel(edge.details.start)} — {dateLabel(edge.details.end)} · {edge.details.status}</p>{edge.details.fields.map((f,i)=><p key={i}>{f.label}: {f.value}</p>)}{edge.details.source_ids.map(id=>index.nodes.get('r:'+id)).map((src,i)=>src?<button key={i} onClick={()=>jump(src.id)}>Источник: {src.title}</button>:<small key={i}>Скрытый источник</small>)}</div>}</>}<button onClick={()=>jump(node.id)}>Исследовать связи</button> <button disabled={busy} onClick={()=>open(node)}>Открыть</button></div></article>
 return <section className="kg-view">
 <button type="button" className="view-panel-trigger" aria-expanded={controlsOpen} aria-controls="knowledge-controls" onClick={()=>setControlsOpen(v=>!v)}>Фильтры сети</button>
 <button type="button" className="view-panel-trigger view-panel-secondary" aria-expanded={backlinksOpen} aria-controls="knowledge-backlinks" hidden={mode!=='graph'} onClick={()=>setBacklinksOpen(v=>!v)}>Связанные записи</button>
 <div className="kg-controls floating-window view-floating-panel" id="knowledge-controls" hidden={!controlsOpen}>
 <div className="floating-window-heading"><h2>Сеть знаний</h2><HelpTip label="Сеть знаний" text="Исследуйте окрестность выбранной карточки. Глубина и линзы ограничивают отображение; найденный путь не доказывает родство."/><button type="button" aria-label="Свернуть фильтры сети" onClick={()=>setControlsOpen(false)}>×</button></div>
<div className="actions"><button disabled={!trail.length} onClick={()=>{const previous=[...trail].reverse().find(id=>index.nodes.has(id));if(previous){setCenter(previous);setTrail(t=>t.slice(0,t.lastIndexOf(previous)))}else setTrail([]);setTarget('')}}>← Назад</button><strong>{focus?historicalTitle(focus,lens.year):'Выберите объект'}</strong>{focus&&<button disabled={busy} onClick={()=>open(focus)}>Открыть запись</button>}{(['graph','bio','photos','timeline'] as const).map((v,i)=><button key={v} className={mode===v?'active':''} aria-pressed={mode===v} onClick={()=>setMode(v)}>{['Сеть','История','Фото','Даты'][i]}</button>)}</div>
 <div className="kg-filter-grid"><label>Поиск по библиотеке<input maxLength={1000} value={lens.query} onChange={e=>setLens({...lens,query:e.target.value})} placeholder="Имя, событие, документ…"/></label><label>Центр сети<select value={center} onChange={e=>jump(e.target.value)}><option value="">Выберите</option>{hits.slice(0,500).map(n=><option key={n.id} value={n.id}>{n.title} · {n.label}</option>)}{focus&&!hits.slice(0,500).some(n=>n.id===center)&&<option value={center}>{focus.title}</option>}</select></label><label>Глубина связей: {depth}<input type="range" min="1" max="4" value={depth} onChange={e=>setDepth(Number(e.target.value))}/></label><label>Найти путь до<select value={target} onChange={e=>setTarget(e.target.value)}><option value="">Выберите</option>{hits.filter(n=>n.id!==center).slice(0,500).map(n=><option key={n.id} value={n.id}>{n.title}</option>)}</select></label></div>
 <details><summary>Линзы · типы, связи и время</summary><div className="kg-filter-grid"><fieldset><legend>Типы карточек</legend>{[...categories].map(([id,label])=><label className="inline-check" key={id}><input type="checkbox" checked={!lens.categories.length||lens.categories.includes(id)} onChange={()=>toggle('categories',id,[...categories.keys()])}/>{label}</label>)}</fieldset><fieldset><legend>Типы связей</legend>{[...relationTypes].map(([id,label])=><label className="inline-check" key={id}><input type="checkbox" checked={!lens.relations.length||lens.relations.includes(id)} onChange={()=>toggle('relations',id,[...relationTypes.keys()])}/>{label}</label>)}</fieldset><fieldset><legend>Машина времени (год)</legend><label className="inline-check"><input type="checkbox" checked={lens.year!==null} onChange={e=>setLens({...lens,year:e.target.checked?maxYear:null})}/>Исторический срез</label>{lens.year!==null&&<><label>{lens.year}<input type="range" min={minYear} max={maxYear} value={lens.year} onChange={e=>setLens({...lens,year:Number(e.target.value)})}/></label><label className="inline-check"><input type="checkbox" checked={lens.unknown} onChange={e=>setLens({...lens,unknown:e.target.checked})}/>Неопределённые даты</label><small>Будущие объекты скрываются, умершие приглушены; неизвестные даты отмечены. Родственные связи без дат не реконструируются. Если историческое имя не определено, показывается текущее название карточки.</small></>}</fieldset><fieldset><legend>Линзы в архиве</legend><input aria-label="Название линзы" value={lensName} onChange={e=>setLensName(e.target.value)} maxLength={80}/><button disabled={busy||!focus||!lensName.trim()} onClick={async()=>{if(await saveLens({name:lensName.trim(),lens,depth,center}))setLensName('')}}>Сохранить линзу</button>{saved.map(v=><div className="actions" key={v.id}><button onClick={()=>applyLens(v)}>{v.name}</button><button disabled={busy} aria-label={'Удалить линзу '+v.name} onClick={()=>void mutate({op:'delete_view',id:v.id})}>×</button></div>)}{!!legacy.length&&<details><summary>Старые локальные линзы ({legacy.length})</summary>{legacy.map((v,i)=><div className="actions" key={i}><button onClick={()=>applyLens(v)}>{v.name}</button><button disabled={busy} onClick={()=>void migrateLegacy(i)}>Перенести в архив</button></div>)}</details>}</fieldset></div><button onClick={()=>{setLens(defaultLens());setDepth(1);setTarget('')}}>Сбросить фильтры</button></details><GroupEditor graph={graph} onDraft={onDraft} index={index} groups={thematic} visible={[...distances.keys()]} collapsed={collapsed} onToggle={toggleGroup} busy={formBusy} mutate={mutate}/>{error&&<p role="alert">{error}</p>}
 <small>{projection.distances.size} объектов в окрестности · {hits.length} результатов поиска из {index.nodes.size}{projection.truncated?' · предел 250 объектов':''}. Поиск выбирает центр; фильтры не меняют архив.</small>
 {target&&<div className="kg-route">{route?<>Путь: {focus?.title}{route.map((p,i)=><span key={i}> → <small>{p.edge.label}</small> → <button onClick={()=>jump(p.id)}>{index.nodes.get(p.id)?.title}</button></span>)}</>:<>Путь в выбранных типах не найден.</>} <small>Путь знаний не равен родству. {route?.some(step=>!visibleIds.has(step.id))?'Часть маршрута доступна только в списке из-за лимита холста.':''}</small></div>}
 </div>
 {mode==='graph'?<div className="kg-canvas" tabIndex={0} aria-label="Холст сети знаний" onKeyDown={event=>{
  const point=canvasKeyboardPoint(event)
  if(!point)return
  const id=point.origin.closest('.react-flow__node')?.getAttribute('data-id')
  const edgeId=point.origin.closest('.react-flow__edge')?.getAttribute('data-id')
  openMenu(point,positions.find(n=>n.id===id),edges.find(edge=>edge.id===edgeId))
 }}><ReactFlow<KNode,Edge> key={JSON.stringify([center,depth,lens.categories,lens.relations,lens.year,lens.unknown,target,[...collapsed]])}
 nodes={positions} edges={edges} nodeTypes={nodeTypes} nodesDraggable={false} nodesConnectable={false} deleteKeyCode={null}
 onNodeClick={(_,n)=>n.id.startsWith('g:')?toggleGroup(n.id.slice(2)):jump(n.id)}
 onNodeDoubleClick={(_,n)=>{if(!n.id.startsWith('g:'))open(n.data.item)}}
 onPaneContextMenu={e=>{e.preventDefault();openMenu(canvasMenuPoint(e))}}
 onNodeContextMenu={(e,n)=>{e.preventDefault();e.stopPropagation();openMenu(canvasMenuPoint(e),n)}}
 onEdgeContextMenu={(e,edge)=>{e.preventDefault();e.stopPropagation();openMenu(canvasMenuPoint(e),undefined,edge)}}
 fitView fitViewOptions={canvasFit} minZoom={.05} maxZoom={2} colorMode={theme} proOptions={{hideAttribution:true}}>
 <Background gap={24}/><Controls position="bottom-right" showInteractive={false} fitViewOptions={canvasFit}/>{mapOpen&&<MiniMap position="bottom-right" pannable zoomable/>}</ReactFlow></div>:mode==='timeline'?<div className="kg-content">{focus&&<><h2>{focus.title}</h2><p className="muted">{focus.label}{focus.person?' · '+lifeLabel(focus.person):''}</p>{focus.person&&<p>{dateLabel(focus.person.birth)} — {dateLabel(focus.person.death)}</p>}</>}{timelineSections(direct.filter(({node})=>!!node.record)).map(section=><section key={section.kind+section.label}><h3>{section.label}</h3>{section.items.map((item,i)=>renderRelated(item,i,section.kind==='uncertain'))}</section>)}</div>:<div className="kg-content">{focus&&<><h2>{focus.title}</h2><p className="muted">{focus.label}{focus.person?' · '+lifeLabel(focus.person):''}</p>{mode==='bio'&&<><p className="notes"><WikiText graph={graph} value={focus.person?.notes||focus.record?.description||''} onExplore={jump}/></p>{focus.record&&Object.entries(focus.record.custom_values||{}).map(([id,value])=><p key={id}>{customValueLabel(value)}</p>)}</>}</>}{direct.filter(({node})=>mode==='photos'?node.record?.kind==='photo':true).map((item,i)=>renderRelated(item,i))}</div>}
 {mode==='graph'&&<div id="knowledge-backlinks" className="kg-backlinks floating-window view-floating-panel" hidden={!backlinksOpen}><div className="floating-window-heading"><h2>Связанные записи ({direct.length})</h2><button type="button" aria-label="Свернуть связанные записи" onClick={()=>setBacklinksOpen(false)}>×</button></div>{direct.slice(0,100).map(({edge,node})=><button key={edge.id} onClick={()=>jump(node.id)}>{edge.from===center?'→':'←'} {edge.label}: {node.title}</button>)}</div>}
 </section>
}
export function KnowledgeView(props:Parameters<typeof View>[0]){return <ReactFlowProvider><View {...props}/></ReactFlowProvider>}
