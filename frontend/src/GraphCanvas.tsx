import {memo,useEffect,useMemo,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {ReactFlow,Background,Controls,MiniMap,BaseEdge,EdgeLabelRenderer,getBezierPath,MarkerType,ReactFlowProvider,useReactFlow,useStore,applyNodeChanges} from '@xyflow/react'
import type {Node,Edge,EdgeProps,NodeProps,Connection,OnNodesChange} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import type {Graph,Position,Person,ArchiveRecord,QuickNodeKind,Relationship} from './types'
import {personName,nameSearch,recordTypeLabel} from './types'
import {graphProjection} from './graphFilter'
import {groupMarks} from './groups'
import type {GroupMark} from './groups'
import {overviewGroups,aggregateEndpoints} from './archiveOverview'
import {useSavedViewport} from './useViewport'
import type {Theme,SavedViewport} from './api'
import {GraphNodeCard,graphPortraits} from './GraphNodeCard'
import {graphWire,routeGraphEdges} from './graphEdges'
import {canvasKeyboardPoint,canvasMenuPoint,useCanvasMenu} from './CanvasMenu'
import type {CanvasAction,MenuRequest} from './CanvasMenu'
import type {PortraitFace} from './PersonPortrait'
import {canvasFit} from './canvasViewport'
import {preserveNodeMeasurements} from './canvasNodes'

type CardData={project:string;revision:number;connectable:boolean;groupMarks?:GroupMark[]}
type PersonNode=Node<CardData & {person:Person;portrait:PortraitFace|null},'person'>
type RecordNode=Node<CardData & {record:ArchiveRecord;label:string},'record'>
type SummaryNode=Node<{title:string;count:number;members:string[];project:string;revision:number},'summary'>
type MixedNode=PersonNode|RecordNode|SummaryNode
function Card({data,selected}:NodeProps<PersonNode>){
 return <GraphNodeCard {...data} title={personName(data.person)} category="Человек" selected={selected}/>
}
function MaterialCard({data,selected}:NodeProps<RecordNode>){
 return <GraphNodeCard {...data} title={data.record.title} category={data.label} selected={selected}/>
}
function SummaryCard({data,selected}:NodeProps<SummaryNode>){return <GraphNodeCard title={data.title} category="Группа" detail={data.count+' объектов · приблизить'} project={data.project} revision={data.revision} selected={selected} connectable={false} className="summary-node"/>}
// The reconciled graph retains unchanged rows. Asset hashes are immutable;
// only unversioned image URLs need a revision-based cache invalidation.
function samePortrait(a:PortraitFace|null,b:PortraitFace|null,ar:number,br:number){
 if(!a||!b)return a===b
 const x=a.face,y=b.face
 return a.record.id===b.record.id&&(a.record.asset_hash||ar)===(b.record.asset_hash||br)&&x.id===y.id&&x.x===y.x&&x.y===y.y&&x.width===y.width&&x.height===y.height
}
function sameCard(a:CardData,b:CardData){return a.project===b.project&&a.connectable===b.connectable&&JSON.stringify(a.groupMarks)===JSON.stringify(b.groupMarks)}
const nodeTypes={
 person:memo(Card,(a,b)=>a.selected===b.selected&&sameCard(a.data,b.data)&&a.data.person===b.data.person&&samePortrait(a.data.portrait,b.data.portrait,a.data.revision,b.data.revision)),
 record:memo(MaterialCard,(a,b)=>a.selected===b.selected&&sameCard(a.data,b.data)&&a.data.record===b.data.record&&a.data.label===b.data.label&&(a.data.record.kind!=='photo'||!!a.data.record.asset_hash||a.data.revision===b.data.revision)),
 summary:memo(SummaryCard)
}
type PartnerEdge=Edge<{onChild?:(id:string,child?:string)=>void},'union'>
function UnionEdge(props:EdgeProps<PartnerEdge>){
 const [line,setLine]=useState<{x:number;y:number;toX:number;toY:number}|null>(null)
 const [path,x,y]=getBezierPath(props)
 return <><BaseEdge id={props.id} path={path} style={props.style}/><EdgeLabelRenderer><button className="union-handle nodrag nopan" type="button" title="Потяните к ребёнку или нажмите для выбора" aria-label="Добавить ребёнка к союзу" style={{position:'absolute',transform:'translate(-50%,-50%) translate('+x+'px,'+y+'px)',pointerEvents:'all'}}
 onPointerDown={e=>{if(e.button!==0)return;e.stopPropagation();e.currentTarget.setPointerCapture(e.pointerId);setLine({x:e.clientX,y:e.clientY,toX:e.clientX,toY:e.clientY})}}
 onPointerMove={e=>{if(line)setLine({...line,toX:e.clientX,toY:e.clientY})}}
 onPointerCancel={()=>setLine(null)}
 onPointerUp={e=>{e.stopPropagation();setLine(null);if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId);const root=e.currentTarget.closest('.react-flow');const target=document.elementsFromPoint(e.clientX,e.clientY).map(el=>el.closest('.react-flow__node')).find(node=>node&&root?.contains(node))?.getAttribute('data-id');props.data?.onChild?.(props.id,target&&!target.startsWith('r:')&&!target.startsWith('summary:')?target:undefined)}}
 onClick={e=>{e.stopPropagation();if(e.detail===0)props.data?.onChild?.(props.id)}}>＋</button></EdgeLabelRenderer>
 {line&&createPortal(<svg className="union-drag-overlay" aria-hidden><line x1={line.x} y1={line.y} x2={line.toX} y2={line.toY} stroke="#b9829a" strokeWidth="3" strokeDasharray="6 4"/></svg>,document.body)}</>
}
const edgeTypes={union:UnionEdge}
type Props={
 viewKind:'graph'|'tree';layoutId:string|null;theme:Theme;graph:Graph;selected:string|null;focus:string|null;busy:boolean;showRecords?:boolean;semanticZoom?:boolean;recordKind?:string;recordLimit?:number;focusDepth?:number;selectedRecord?:string|null;onInspectRecord?:(id:string,details?:boolean)=>void;onDeleteNode?:(id:string)=>Promise<void>;onDeleteEdge?:(id:string)=>Promise<void>;
 onSelect:(id:string|null,details?:boolean)=>void;onRecord?:(id:string)=>void;onMove:(positions:Position[],records?:Position[])=>Promise<boolean>;
 onConnect:(a:string,b:string)=>void;onCreate?:(kind:QuickNodeKind,x:number,y:number,source?:string,relationKind?:Relationship['kind'],typeId?:string)=>void;
 onEdge:(id:string)=>void;onManageTypes?:()=>void;onUnion?:(id:string,child?:string)=>void;actions:(id?:string)=>CanvasAction[];
}
function Canvas({graph,selected,focus,busy,onSelect,onRecord,onMove,onConnect,onEdge,onCreate,onManageTypes,onUnion,showRecords,theme,viewport,saveViewport,actions,semanticZoom=false,recordKind='all',recordLimit=500,focusDepth=Infinity,selectedRecord,onInspectRecord,onDeleteNode,onDeleteEdge}:Props & {viewport:SavedViewport|null;saveViewport:(v:SavedViewport)=>void}){
 const flow=useReactFlow<MixedNode,Edge>()
 // A focus change only filters the projection. The asynchronously loaded
 // viewport may become null while switching focus keys; never let this
 // re-enable React Flow's initial fit or replace its mounted camera.
 const initialViewport=useRef(viewport).current
 const canvas=useRef<HTMLDivElement>(null)
 const overview=useStore(s=>semanticZoom&&s.transform[2]<.28)
 const previousFocus=useRef(focus)
 useEffect(()=>{
  if(previousFocus.current===focus)return
  previousFocus.current=focus
  // Filtering is not a camera navigation. Persist the live camera for the new scope.
  saveViewport(flow.getViewport())
 },[focus,flow,saveViewport])
 const [connecting,setConnecting]=useState(false)
 const [mapOpen,setMapOpen]=useState(false)
 const requestMenu=useCanvasMenu()
 const portraits=useMemo(()=>graphPortraits(graph.records),[graph.records])
 const recordSlots=useMemo(()=>new Map(graph.records.map((record,i)=>[record.id,i])),[graph.records])
 const [menu,setMenu]=useState<{x:number;y:number;screenX:number;screenY:number;source:string}|null>(null)
 const [query,setQuery]=useState('')
 const [relationKind,setRelationKind]=useState<Relationship['kind']>('parent')
 useEffect(()=>{const close=(e:KeyboardEvent)=>{if(e.key==='Escape'){setMenu(null);setConnecting(false)}};window.addEventListener('keydown',close);return()=>window.removeEventListener('keydown',close)},[])
 useEffect(()=>{if(busy||overview){setMenu(null);setConnecting(false)}},[busy,overview])
 function openConnection(x:number,y:number,source:string){
  if(busy||overview||!onCreate)return
  setQuery('');setRelationKind('parent');setMenu({...flow.screenToFlowPosition({x,y}),screenX:x,screenY:y,source})
 }
 function create(kind:QuickNodeKind,typeId?:string){if(!menu)return;onCreate?.(kind,menu.x,menu.y,menu.source,relationKind,typeId);setMenu(null)}
 function openMenu(point:Pick<MenuRequest,'x'|'y'|'origin'>,node?:MixedNode,edge?:Edge){
  if(overview)return
  const position=flow.screenToFlowPosition({x:point.x,y:point.y})
  const createAt=(kind:QuickNodeKind,typeId?:string)=>()=>onCreate?.(kind,position.x,position.y,undefined,undefined,typeId)
  const local:CanvasAction[]=node?node.id.startsWith('r:')?[
   {label:'Подробности карточки',run:()=>onInspectRecord?.(node.id.slice(2)),disabled:busy||!onInspectRecord},
   {label:'Открыть материал',run:()=>onRecord?.(node.id.slice(2)),disabled:busy||!onRecord},
   ...(onDeleteNode?[{label:'Удалить запись',run:()=>void onDeleteNode(node.id),disabled:busy}]:[]),
  ]:actions(node.id):edge?[
   {label:'Открыть связь',run:()=>onEdge(edge.id),disabled:busy&&!!onCreate},
   ...(onDeleteEdge?[{label:'Удалить связь',run:()=>void onDeleteEdge(edge.id),disabled:busy}]:[]),
   ...(edge.type==='union'&&onUnion?[{label:'Добавить ребёнка к союзу',run:()=>onUnion(edge.id)}]:[]),
  ]:onCreate?[
   ...([['person','Человек'],['event','Событие'],['story','История'],['place','Место'],['source','Источник']] as const).map(([kind,title])=>({label:'+ '+title,run:createAt(kind),disabled:busy})),
   ...(graph.types||[]).filter(t=>t.category==='node'&&!t.retired).map(t=>({label:'+ '+t.name,run:createAt('custom',t.id),disabled:busy})),
   ...(onManageTypes?[{label:'Управление типами',run:onManageTypes,disabled:busy}]:[]),
   ...actions(),
  ]:actions()
  requestMenu({...point,title:node?(node.type==='person'?personName(node.data.person):node.type==='record'?node.data.record.title:node.data.title):edge?'Связь':'Холст',actions:[
   ...local,
   ...(node&&onCreate?[{label:'Продолжить связь',run:()=>openConnection(point.x,point.y,node.id),disabled:busy}]:[]),
   {label:'Вместить граф',run:()=>void flow.fitView(canvasFit)},
   {label:mapOpen?'Скрыть мини-карту':'Показать мини-карту',run:()=>setMapOpen(v=>!v)},
  ]})
 }
 const projection=useMemo(()=>graphProjection(graph,focus,focusDepth,!!showRecords,recordKind,recordLimit),[graph,focus,focusDepth,showRecords,recordKind,recordLimit])
 const visible=useMemo(()=>new Set(projection.graph.people.map(p=>p.id)),[projection])
 const records=projection.graph.records
 const marks=useMemo(()=>groupMarks((graph.saved_views||[]).flatMap(v=>v.kind==='group'?[v]:[])),[graph.saved_views])
 const source=useMemo<MixedNode[]>(()=>{
  const common={project:graph.id,revision:graph.revision,connectable:!busy&&!overview}
  const people:MixedNode[]=graph.people.filter(p=>visible.has(p.id)).map(p=>({id:p.id,type:'person',position:p.position,data:{...common,groupMarks:marks.get(p.id),person:p,portrait:portraits.get(p.id)||null},selected:p.id===selected}))
  const baseY=graph.people.reduce((max,p)=>Math.max(max,p.position.y),0)+210
  return [...people,...records.map((r):RecordNode=>{
   const i=recordSlots.get(r.id)||0
   return {id:'r:'+r.id,type:'record',position:r.position||{x:(i%6)*250,y:baseY+Math.floor(i/6)*180},data:{...common,groupMarks:marks.get('r:'+r.id),record:r,label:recordTypeLabel(graph,r)},selected:r.id===selectedRecord}
  })]
 },[graph,visible,selected,selectedRecord,records,busy,overview,portraits,recordSlots,marks])
 const [nodes,setNodes]=useState(source)
 useEffect(()=>setNodes(previous=>preserveNodeMeasurements(source,previous)),[source])
 const edges=useMemo<Edge[]>(()=>{
  const relations=graph.relationships.filter(r=>visible.has(r.from_id)&&visible.has(r.to_id))
  const parents=new Set(relations.filter(r=>r.kind==='parent').map(r=>r.id))
  const partners=new Set(relations.filter(r=>r.kind==='partner').map(r=>r.id))
  const recordIds=new Set(records.map(r=>r.id)),nodeIds=new Set(source.map(n=>n.id))
  const endpoint=(kind:string,id:string)=>kind==='person'?id:'r:'+id
  const kin:Edge[]=relations.map(r=>({
   id:r.id,source:r.from_id,target:r.to_id,type:r.kind==='partner'&&onUnion&&!busy?'union':undefined,data:{onChild:onUnion},
   ariaLabel:r.kind==='partner'?'Партнёры':r.subtype==='adoptive'?'Усыновление':'Родитель',
   markerEnd:r.kind==='parent'?{type:MarkerType.ArrowClosed,color:'#688d85',width:14,height:14}:undefined,
   style:graphWire(r.kind==='parent'?'kin':'partner',r.kind==='partner'||r.subtype==='adoptive'),
  }))
  return routeGraphEdges([...kin,...records.flatMap(r=>r.people.filter(id=>visible.has(id)).map(id=>({id:'person:'+r.id+':'+id,source:id,target:'r:'+r.id,style:graphWire('material',true)}))),...records.flatMap(r=>r.links.filter(l=>recordIds.has(l.target_id)).map(l=>({id:'link:'+r.id+':'+l.target_id+':'+l.kind,source:'r:'+r.id,target:'r:'+l.target_id,label:l.kind==='source'?'Источник':l.kind==='place'?'Место':'Связь',style:graphWire(l.kind==='source'?'source':'material')}))),...(onCreate?(graph.custom_links||[]).filter(l=>nodeIds.has(endpoint(l.from_kind,l.from_id))&&nodeIds.has(endpoint(l.to_kind,l.to_id))).map(l=>({id:'custom:'+l.id,source:endpoint(l.from_kind,l.from_id),target:endpoint(l.to_kind,l.to_id),label:graph.types?.find(t=>t.id===l.type_id)?.name||'Связь',style:graphWire('custom',l.details?.status==='unverified'||l.details?.status==='disputed')})):[])] ,new Map(source.map(n=>[n.id,n.position])),parents,partners)
 },[graph,visible,records,source,onCreate,onUnion,busy])
 const groups=useMemo(()=>semanticZoom?overviewGroups(projection.graph):[],[semanticZoom,projection])
 const summary=useMemo(()=>{
  if(!overview)return null
  const byId=new Map(nodes.map(n=>[n.id,n])),hidden=new Set(groups.flatMap(group=>group.members))
  const summaries:SummaryNode[]=groups.map(group=>{
   const members=group.members.flatMap(id=>byId.has(id)?[byId.get(id)!]:[])
   const count=Math.max(1,members.length)
   const position={x:members.reduce((sum,n)=>sum+n.position.x,0)/count,y:members.reduce((sum,n)=>sum+n.position.y,0)/count}
   return {id:group.id,type:'summary',position,data:{title:group.title,count:group.members.length,members:group.members,project:graph.id,revision:graph.revision},draggable:false,connectable:false}
  })
  const displayed=[...nodes.filter(n=>!hidden.has(n.id)),...summaries]
  return {nodes:displayed,edges:aggregateEndpoints(edges,groups).map(e=>({id:e.id,source:e.source,target:e.target,sourceHandle:'out',targetHandle:'in',label:e.count>1?String(e.count):undefined,style:graphWire('material',true)}))}
 },[overview,nodes,edges,groups,graph.id,graph.revision])
 function expandSummary(n:SummaryNode){const first=nodes.find(x=>n.data.members.includes(x.id));const p=first?.position||n.position;void flow.setCenter(p.x+102,p.y+45,{zoom:.75,duration:200})}
 const change:OnNodesChange<MixedNode>=changes=>{if(!overview)setNodes(ns=>applyNodeChanges(changes,ns))}
 function connect(c:Connection){if(!busy&&!overview&&c.source&&c.target&&c.source!==c.target)onConnect(c.source,c.target)}
 return <div ref={canvas} className={'canvas graph-canvas '+(connecting?'is-connecting':'')} tabIndex={0} aria-label="Холст графа" onKeyDown={event=>{
  const point=canvasKeyboardPoint(event)
  if(!point)return
  const id=point.origin.closest('.react-flow__node')?.getAttribute('data-id')
  const edgeId=point.origin.closest('.react-flow__edge')?.getAttribute('data-id')
  openMenu(point,nodes.find(n=>n.id===id),edges.find(e=>e.id===edgeId))
 }}><ReactFlow<MixedNode,Edge>
 nodes={summary?.nodes||nodes} edges={summary?.edges||edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} onNodesChange={change}
 onNodeClick={(_,n)=>{if(n.type==='summary'){expandSummary(n);return}if(overview)return;if(n.type==='record')onInspectRecord?.(n.id.slice(2),false);else onSelect(n.id,false)}}
 onNodeDoubleClick={(_,n)=>{if(overview||n.type==='summary')return;if(n.type==='record'){if(!busy)(onInspectRecord||onRecord)?.(n.id.slice(2))}else onSelect(n.id)}}
 onPaneClick={()=>{setMenu(null);if(!overview)onSelect(null,false)}}
 onPaneContextMenu={e=>{e.preventDefault();openMenu(canvasMenuPoint(e))}}
 onNodeContextMenu={(e,node)=>{e.preventDefault();e.stopPropagation();openMenu(canvasMenuPoint(e),node)}}
 onEdgeContextMenu={(e,edge)=>{e.preventDefault();e.stopPropagation();openMenu(canvasMenuPoint(e),undefined,edge)}}
 onEdgeClick={(_,e)=>{if(!overview)onEdge(e.id)}} onConnect={connect} connectionRadius={34}
 onConnectStart={()=>setConnecting(true)} onConnectEnd={(e,state)=>{
  setConnecting(false);if(busy||overview||state.isValid||!state.fromNode||state.fromHandle?.type!=='source')return
  const point='changedTouches' in e?e.changedTouches[0]:e;if(!point)return
  if(e.type==='touchcancel'||e.type==='pointercancel')return
  const hits=document.elementsFromPoint(point.clientX,point.clientY)
  const target=hits.map(hit=>hit.closest('.react-flow__node')).find(node=>node&&canvas.current?.contains(node))?.getAttribute('data-id')
  if(target){if(target!==state.fromNode.id)onConnect(state.fromNode.id,target);return}
  if(hits.some(el=>canvas.current?.contains(el)))openConnection(point.clientX,point.clientY,state.fromNode.id)
 }}
 onNodeDragStop={async(_,node,dragged)=>{if(overview||busy||node.type==='summary')return;const moved=dragged.length?dragged:[node];const people=moved.filter(n=>n.type==='person').map(n=>({id:n.id,...n.position}));const materials=moved.filter(n=>n.type==='record').map(n=>({id:n.id.slice(2),...n.position}));if(!await onMove(people,materials))setNodes(source)}}
 nodesDraggable={!busy&&!overview} nodesConnectable={!busy&&!overview} deleteKeyCode={null} fitView={!initialViewport} defaultViewport={initialViewport||undefined} colorMode={theme} onMoveEnd={(_,v)=>saveViewport(v)} fitViewOptions={canvasFit} minZoom={.05} maxZoom={2} proOptions={{hideAttribution:true}}>
 <Background gap={24}/><Controls position="bottom-right" showInteractive={false} fitViewOptions={canvasFit}/>{mapOpen&&<MiniMap position="bottom-right" pannable zoomable/>}
 </ReactFlow>{onCreate&&<button type="button" className="graph-add" disabled={busy||overview} aria-label="Создать узел графа" onClick={e=>{const r=canvas.current?.getBoundingClientRect();if(r)openMenu({x:r.left+r.width/2,y:r.top+r.height/2,origin:e.currentTarget})}}>＋</button>}
 {overview?<small className="graph-limit">Обзор: {groups.length} групп. Приблизьте масштаб для редактирования.</small>:showRecords&&projection.total>recordLimit&&<small className="graph-limit">Показано {records.length} из {projection.total} материалов.</small>}
 {menu&&<section className="graph-create-menu nodrag nopan" role="dialog" aria-label="Создать или соединить узел"
  style={{left:Math.max(8,Math.min(menu.screenX,window.innerWidth-290)),top:Math.max(8,Math.min(menu.screenY,window.innerHeight-470))}}>
  <h3>Продолжить связь</h3>
  <label>Найти карточку<input autoFocus value={query} onChange={e=>setQuery(e.target.value)} placeholder="Имя или название…"/></label>
  <div className="graph-targets">{[
   ...graph.people.map(p=>({id:p.id,title:personName(p),search:nameSearch(p).join(' ')})),
   ...graph.records.map(r=>({id:'r:'+r.id,title:r.title,search:r.title+' '+recordTypeLabel(graph,r)})),
  ].filter(p=>p.id!==menu.source&&p.search.toLocaleLowerCase().includes(query.toLocaleLowerCase())).slice(0,30).map(p=>(
   <button type="button" key={p.id} onClick={()=>{onConnect(menu.source,p.id);setMenu(null)}}>{p.title}</button>
  ))}</div>
  {!menu.source.startsWith('r:')&&<label>Связь с новым человеком<select value={relationKind} onChange={e=>setRelationKind(e.target.value as Relationship['kind'])}><option value="parent">Родитель → ребёнок</option><option value="partner">Партнёры</option></select></label>}
  {([['person','Человек'],['event','Событие'],['story','История'],['place','Место'],['source','Источник']] as const).map(([k,title])=><button type="button" key={k} onClick={()=>create(k)}>+ {title}</button>)}
  {(graph.types||[]).filter(t=>t.category==='node'&&!t.retired).map(t=><button type="button" key={t.id} onClick={()=>create('custom',t.id)}>+ {t.name}</button>)}
  {onManageTypes&&<button type="button" onClick={()=>{setMenu(null);onManageTypes()}}>Управление типами</button>}
  <button type="button" onClick={()=>{setMenu(null);canvas.current?.focus({preventScroll:true})}}>Отмена</button>
 </section>}</div>
}
export function GraphCanvas(props:Props){
 const stored=useSavedViewport(props.graph.id,props.viewKind,props.layoutId,props.focus)
 const mounted=useRef(false)
 if(stored.ready)mounted.current=true
 if(!stored.ready&&!mounted.current)return <p className="view-loading">Загрузка положения холста…</p>
 return <ReactFlowProvider key={[props.graph.id,props.viewKind,props.layoutId].join(':')}><Canvas {...props} viewport={stored.viewport} saveViewport={stored.save}/></ReactFlowProvider>
}
