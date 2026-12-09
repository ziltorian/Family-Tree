import {useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {commitAndRead} from './commandRecovery'
import {reconcileGraph} from './graphReconcile'
import {CanvasMenu,CanvasMenuContext} from './CanvasMenu'
import type {CanvasAction,MenuRequest} from './CanvasMenu'
import {api,ApiError} from './api'
import type {Theme} from './api'
import type {Graph,Mutation,PersonInput,Project,Relationship,Position,ArchiveRecordInput,ArchiveRecord,CustomLink,CustomValue,QuickNodeKind,DateValue} from './types'
import {dateLabel,personName,nameSearch,lifeLabel} from './types'
import {SettingsPanel} from './SettingsPanel'
import {HelpTip} from './HelpTip'
import {FamilyGroupSuggestions} from './FamilyGroupSuggestions'
import {groupColors} from './groups'
import {WorkspaceNav,ViewIcon,viewNames} from './WorkspaceNav'
import type {ViewKind} from './WorkspaceNav'
import {relatedRecordIds} from './relatedRecords'
import {GraphCanvas} from './GraphCanvas'
import {ObjectInspector} from './ObjectInspector'
import {MergePeople} from './MergePeople'
import {removeGraphEdge} from './graphActions'
import {KnowledgeView} from './KnowledgeView'
import {WikiEditor,WikiText} from './WikiText'
import {MuseumView} from './MuseumView'
import {PersonForm,DateEditor} from './PersonForm'
import {TransferPanel} from './TransferPanel'
import {Records,kinds} from './Records'
import {graphProjection} from './graphFilter'
import {ExportPanel} from './ExportPanel'
import {Timeline} from './Timeline'
import {generationLayout,autoGraphLayout} from './layout'
import {LayoutPreview} from './LayoutPreview'
import {UnionChildForm} from './UnionChildForm'
import {TypeManager} from './TypeManager'
import {CustomLinkForm} from './CustomLinkForm'
import {CustomFields} from './CustomFields'
import {LayoutPanel} from './LayoutPanel'
import {ResearchInbox} from './ResearchInbox'
import {Research} from './ResearchPanel'
import {PersonPortrait} from './PersonPortrait'
import {AvatarColorPicker,PersonAvatar,avatarStyle} from './PersonAppearance'
import type {AvatarColor} from './types'
import {placeFields,placeFieldRole} from './personPlaces'

type RelDraft={from_id:string;to_id:string;kind:Relationship['kind'];subtype:Relationship['subtype'];note:string}
type SaveRecovery={message:string;label:string;resume:()=>void}
const errorText=(err:unknown)=>err instanceof Error?err.message:'Неизвестная ошибка'

export default function App(){
  const [projects,setProjects]=useState<Project[]>([])
  const [graph,setGraphState]=useState<Graph|null>(null)
  const setGraph=useCallback((next:Graph)=>setGraphState(prev=>reconcileGraph(prev,next)),[])
  const [selected,setSelected]=useState<string|null>(null)
  const [selectedRecord,setSelectedRecord]=useState<string|null>(null)
  const [merging,setMerging]=useState(false)
  const [focus,setFocus]=useState<string|null>(null)
  const [search,setSearch]=useState('')
  const [status,setStatus]=useState('Загрузка…')
  const [error,setError]=useState('')
  const [saveRecovery,setSaveRecovery]=useState<SaveRecovery|null>(null)
  const [busy,setBusy]=useState(false)
  const lock=useRef(false)
  const [editing,setEditing]=useState<'new'|'edit'|null>(null)
  const [previewPositions,setPreviewPositions]=useState<Position[]|null>(null)
  const [creation,setCreation]=useState<{x:number;y:number;source?:string;kind?:Relationship['kind']}|null>(null)
  const [eventDraft,setEventDraft]=useState<{title:string;kind:Exclude<QuickNodeKind,'person'>;x:number;y:number;source?:string;typeId?:string;values:Record<string,CustomValue>;date:DateValue|null;description:string}|null>(null)
  const [showRecords,setShowRecords]=useState(true)
  const [semanticZoom,setSemanticZoom]=useState(false)
  const [recordKind,setRecordKind]=useState('all')
  const [recordLimit,setRecordLimit]=useState(500)
  const [focusDepth,setFocusDepth]=useState(Infinity)
  const [branchFollow,setBranchFollow]=useState(false)
  const [manageTypes,setManageTypes]=useState(false)
  const [customDraft,setCustomDraft]=useState<{from:string;to:string;initial?:CustomLink;ordinary?:boolean}|null>(null)
  const [unionDraft,setUnionDraft]=useState<Relationship|null>(null)
  const [unionChild,setUnionChild]=useState('')
  const [rel,setRel]=useState<RelDraft|null>(null)
  const [newName,setNewName]=useState('')
  const [view,setView]=useState<ViewKind>('graph')
  const [sidebarOpen,setSidebarOpen]=useState(true)
  const [inspectorOpen,setInspectorOpen]=useState(false)
  const [toolsOpen,setToolsOpen]=useState(false)
  const [menu,setMenu]=useState<MenuRequest|null>(null)
  const [panelsSwapped,setPanelsSwapped]=useState(false)
  const [knowledgeCenter,setKnowledgeCenter]=useState<string|null>(null)
  const [recordFocus,setRecordFocus]=useState<string|null>(null)
  const [recordPersonFocus,setRecordPersonFocus]=useState(false)
  const [relationshipId,setRelationshipId]=useState<string|null>(null)
  const [activeLayout,setActiveLayout]=useState<string|null>(null)
  const [recordDraft,setRecordDraft]=useState(false)
  const [knowledgeDraft,setKnowledgeDraft]=useState(false)
  const [museumDraft,setMuseumDraft]=useState(false)
  const [recordWorking,setRecordWorking]=useState(false)
  const [transferWorking,setTransferWorking]=useState(false)
  const [researchWorking,setResearchWorking]=useState(false)
  const [theme,setTheme]=useState<Theme>('system')
  const editorOpen=!!editing||!!rel||manageTypes||merging||!!customDraft||!!unionDraft||!!eventDraft||!!previewPositions||recordDraft||knowledgeDraft||museumDraft
  const blocked=busy||recordWorking||transferWorking||researchWorking||editorOpen
  useEffect(()=>{if(blocked)setMenu(null)},[blocked])
  useEffect(()=>{if(editing||rel||manageTypes||merging||customDraft||unionDraft||eventDraft)setInspectorOpen(true)},[editing,rel,manageTypes,merging,customDraft,unionDraft,eventDraft])
  function navigateView(v:ViewKind){if(blocked)return;if(v==='knowledge')setKnowledgeCenter(selected?'p:'+selected:selectedRecord?'r:'+selectedRecord:null);if(v==='records'){setRecordFocus(null);setRecordPersonFocus(false)}setView(v);setSidebarOpen(false);setToolsOpen(false);setInspectorOpen(false)}
  useEffect(()=>{void api.preferences().then(v=>setTheme(v.theme)).catch(()=>{})},[])
  useEffect(()=>{document.documentElement.dataset.theme=theme},[theme])
  useEffect(()=>{
    if(!blocked)return
    const prevent=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=''}
    window.addEventListener('beforeunload',prevent)
    return ()=>window.removeEventListener('beforeunload',prevent)
  },[blocked])
  const layoutGraph=useMemo(()=>{
    if(!graph)return graph
    const current=graph.layouts.find(l=>l.id===activeLayout)
    if(!current)return graph
    const positions=new Map(current.positions.map(p=>[p.id,{x:p.x,y:p.y}]))
    const recordPositions=new Map(current.record_positions.map(p=>[p.id,{x:p.x,y:p.y}]))
    return {...graph,people:graph.people.map(p=>({...p,position:positions.get(p.id)||p.position})),records:graph.records.map(r=>({...r,position:recordPositions.get(r.id)||r.position}))}
  },[graph,activeLayout])
  const treeGraph=useMemo(()=>{
    if(!graph||view!=='tree')return layoutGraph
    const positions=new Map(generationLayout(graph.people,graph.relationships).map(p=>[p.id,{x:p.x,y:p.y}]))
    return {...graph,people:graph.people.map(p=>({...p,position:positions.get(p.id)||p.position}))}
  },[graph,view,layoutGraph])
  const previewGraph=useMemo(()=>{if(!layoutGraph||!previewPositions)return layoutGraph;const pos=new Map(previewPositions.map(p=>[p.id,p]));const xy=(id:string)=>{const p=pos.get(id);return p?{x:p.x,y:p.y}:undefined};return {...layoutGraph,people:layoutGraph.people.map(p=>({...p,position:xy(p.id)||p.position})),records:layoutGraph.records.map(r=>({...r,position:xy('r:'+r.id)||r.position}))}},[layoutGraph,previewPositions])
  const projection=useMemo(()=>layoutGraph?graphProjection(layoutGraph,focus,focusDepth,showRecords,recordKind,recordLimit):null,[layoutGraph,focus,focusDepth,showRecords,recordKind,recordLimit])
  const layoutCount=projection?projection.graph.people.length+projection.graph.records.length:0
  const person=graph?.people.find(p=>p.id===selected)
  const inspectedRecord=graph?.records.find(r=>r.id===selectedRecord)
  const personPlaces=useMemo(()=>{
    if(!graph||!person)return []
    const entries:{role:number;title:string;linkId?:string}[]=person.fields.flatMap(f=>{
      const role=placeFieldRole(f.label)
      return role>=0&&f.value.trim()?[{role,title:f.value}]:[]
    })
    const places=new Map(graph.records.filter(r=>r.kind==='place').map(r=>[r.id,r.title]))
    for(const link of graph.custom_links||[]){
      const id=link.from_kind==='person'&&link.from_id===person.id&&link.to_kind==='record'?link.to_id:
        link.to_kind==='person'&&link.to_id===person.id&&link.from_kind==='record'?link.from_id:null
      const role=placeFieldRole(link.details?.role||'')
      const title=id?places.get(id):undefined
      if(title&&role>=0)entries.push({role,title,linkId:link.id})
    }
    return entries
  },[graph,person])
  const matches=graph?.people.filter(p=>[...nameSearch(p),p.notes,...p.fields.flatMap(f=>[f.label,f.value]),dateLabel(p.birth),dateLabel(p.death)].join(' ').normalize('NFKC').toLocaleLowerCase().includes(search.normalize('NFKC').toLocaleLowerCase()))||[]
  async function refreshProjects(){
    const result=await api.projects()
    setProjects(result.projects)
    if(result.unavailable)setError('Некоторые архивы не удалось открыть: '+result.unavailable)
    return result.projects
  }
  useEffect(()=>{void refreshProjects().then(()=>setStatus('Выберите семейный архив')).catch(e=>{setError(errorText(e));setStatus('Нет соединения')})},[])
  async function guarded(action:()=>Promise<void>){
    if(lock.current)return false
    lock.current=true;setBusy(true);setError('')
    try{await action();return true}
    catch(e){setError(errorText(e));setStatus('Операция не подтверждена');return false}
    finally{lock.current=false;setBusy(false)}
  }
  async function load(id:string){
    // Close the old archive panels before the asynchronous load, not after a user reopens one.
    setSidebarOpen(false);setInspectorOpen(false);setToolsOpen(false)
    const data=await api.graph(id)
    setGraph(data);setActiveLayout(null);setRecordKind('all');setRecordLimit(500);setFocusDepth(Infinity);setBranchFollow(false);setSemanticZoom(false);setRecordFocus(null);setRecordPersonFocus(false);setKnowledgeCenter(null);setRelationshipId(null);setSelected(null);setSelectedRecord(null);setMerging(false);setFocus(null);setSearch('');setEditing(null);setCreation(null);setEventDraft(null);setManageTypes(false);setCustomDraft(null);setPreviewPositions(null);setUnionDraft(null);setRel(null);setStatus('Архив открыт · версия '+data.revision)
  }
  function openProject(id:string){
    if(blocked)return
    void guarded(()=>load(id))
  }
  const mutate=useCallback(async(payload:Mutation)=>{
    if(!graph||lock.current)return false
    const id=graph.id
    const cmd={...payload,command_id:crypto.randomUUID(),expected_revision:graph.revision}
    return guarded(async()=>{
      setStatus('Сохранение…')
      let next:Graph
      try{
        next=await commitAndRead({send:api.command,read:api.graph},id,cmd,(phase,error)=>new Promise<void>(resume=>{
          setSaveRecovery({
            message:(phase==='commit'?'Ответ о сохранении пока недоступен. Повторная проверка продолжит ту же операцию.':'Изменение сохранено. Обновите отображение архива.')+' '+errorText(error),
            label:phase==='commit'?'Проверить сохранение':'Обновить отображение',
            resume:()=>{setSaveRecovery(null);setStatus('Проверка сохранения…');resume()}
          })
          setStatus('Ожидание восстановления соединения')
        }))
      }catch(e){
        // Never silently refresh a stale draft and then write it over newer data.
        if(e instanceof ApiError&&e.code==='revision_conflict'){
          throw new Error('Архив изменился в другом окне или агентом. Ваш черновик не записан. Скопируйте нужный текст, отмените форму, обновите архив через инструменты и повторите изменения в актуальной карточке. '+errorText(e))
        }
        throw e
      }finally{setSaveRecovery(null)}
      setGraph(next)
      setActiveLayout(value=>value&&next.layouts.some(l=>l.id===value)?value:null)
      setSelected(value=>value&&next.people.some(p=>p.id===value)?value:null)
      setSelectedRecord(value=>value&&next.records.some(r=>r.id===value)?value:null)
      setFocus(value=>value&&next.people.some(p=>p.id===value)?value:null)
      setStatus('Сохранено локально · версия '+next.revision+' · Изменения сохранены')
    })
  },[graph,setGraph])
  const mutateRef=useRef(mutate)
  useLayoutEffect(()=>{mutateRef.current=mutate},[mutate])
  const setAvatarColor=useCallback((id:string,color:AvatarColor|null)=>mutateRef.current({op:'set_person_avatar_color',id,color}),[])
  async function moveLayout(positions:Position[]){
    const current=graph?.layouts.find(l=>l.id===activeLayout)
    if(!current)return mutate({op:'move_people',positions})
    const values=new Map(current.positions.map(p=>[p.id,p]))
    positions.forEach(p=>values.set(p.id,p))
    return mutate({op:'update_layout',id:current.id,layout:{name:current.name,positions:[...values.values()],record_positions:current.record_positions,focus_id:current.focus_id}})
  }
  async function moveArchive(people:Position[],records:Position[]){
    const current=graph?.layouts.find(l=>l.id===activeLayout)
    if(!current)return mutate({op:'move_graph',people,records})
    const p=new Map(current.positions.map(x=>[x.id,x]))
    const r=new Map(current.record_positions.map(x=>[x.id,x]))
    people.forEach(x=>p.set(x.id,x));records.forEach(x=>r.set(x.id,x))
    return mutate({op:'update_layout',id:current.id,layout:{name:current.name,positions:[...p.values()],record_positions:[...r.values()],focus_id:current.focus_id}})
  }
  function recordInput(r:ArchiveRecord):ArchiveRecordInput{
    const {id,...data}=r
    return data
  }
  async function connectArchive(a:string,b:string,ordinary=false){
    if(!graph||(!ordinary&&blocked))return
    if(!ordinary&&!(a.startsWith('p:')&&b.startsWith('p:'))){setCustomDraft({from:a,to:b,ordinary:true});return}
    if(a.startsWith('p:')&&b.startsWith('p:')){startRel(a.slice(2),b.slice(2));return}
    if(a.startsWith('p:')||b.startsWith('p:')){
      const pid=(a.startsWith('p:')?a:b).slice(2)
      const rid=(a.startsWith('r:')?a:b).slice(2)
      const person=graph.people.find(p=>p.id===pid),record=graph.records.find(r=>r.id===rid)
      if(!person||!record||record.people.includes(pid))return
      if(confirm('Связать «'+record.title+'» с человеком «'+personName(person)+'»?'))
        await mutate({op:'update_record',id:rid,record:{...recordInput(record),people:[...record.people,pid]}})
      return
    }
    const record=graph.records.find(r=>r.id===a.slice(2)),target=graph.records.find(r=>r.id===b.slice(2))
    if(!record||!target||record.links.some(l=>l.target_id===target.id&&l.kind==='related'))return
    if(confirm('Связать материалы «'+record.title+'» → «'+target.title+'»? Тип источника или места можно уточнить в карточке.'))
      await mutate({op:'update_record',id:record.id,record:{...recordInput(record),links:[...record.links,{target_id:target.id,kind:'related',note:''}]}})
  }
  function chooseLayout(id:string|null){
    if(blocked)return
    setActiveLayout(id)
    setBranchFollow(false)
    const current=graph?.layouts.find(l=>l.id===id)
    setFocus(current?.focus_id&&graph?.people.some(p=>p.id===current.focus_id)?current.focus_id:null)
    setView('graph')
  }
  function selectPerson(id:string|null,details=true){
    if(blocked)return
    setSelected(id);setSelectedRecord(null);setRel(null);if(id&&details)setInspectorOpen(true)
    if(id&&focus&&branchFollow&&view==='graph')setFocus(id)
  }
  function choose(id:string|null,details=true){
    if(blocked)return
    selectPerson(id,details)
    if(view==='knowledge'&&id&&details)setKnowledgeCenter('p:'+id)
  }
  async function savePerson(data:PersonInput){
    if(!graph)return false
    if(editing==='edit'&&person)return mutate({op:'update_person',id:person.id,person:data})
    const id=crypto.randomUUID(),i=graph.people.length
    const position={id,x:creation?.x??(i%5)*250,y:creation?.y??Math.floor(i/5)*180}
    const ok=await mutate(creation?.source?.startsWith('r:')?{op:'add_person_from_record',id,person:data,position,record_id:creation.source.slice(2)}:creation?.source?{op:'add_connected_person',id,person:data,position,relationship_id:crypto.randomUUID(),relationship:{from_id:creation.source,to_id:id,kind:creation.kind||'parent',subtype:'unspecified',note:''}}:{op:'add_person',id,person:data,position})
    if(ok){setSelected(id);setSelectedRecord(null);setFocus(null);setCreation(null)}
    return ok
  }
  function createOnGraph(kind:QuickNodeKind,x:number,y:number,source?:string,relationKind?:Relationship['kind'],typeId?:string){
    if(blocked)return
    if(kind==='person'){setCreation({x,y,source,kind:relationKind});setEditing('new');setRel(null)}
    else setEventDraft({title:'',kind,x,y,source,typeId,values:{},date:null,description:''})
  }
  function connectFree(a:string,b:string){if(a.startsWith('r:')||b.startsWith('r:'))void connectArchive(a.startsWith('r:')?a:'p:'+a,b.startsWith('r:')?b:'p:'+b);else startRel(a,b)}
  function openUnion(id:string,child?:string){if(blocked||!graph)return;const union=graph.relationships.find(r=>r.id===id&&r.kind==='partner');if(union){setUnionChild(child&&child!==union.from_id&&child!==union.to_id?child:'');setUnionDraft(union)}}
  function startRel(a:string,b=''){
    if(blocked)return
    setRelationshipId(null);setRel({from_id:a,to_id:b,kind:'parent',subtype:'unspecified',note:''})
  }
  function editRel(r:Relationship){
    if(blocked)return
    setRelationshipId(r.id)
    setRel({from_id:r.from_id,to_id:r.to_id,kind:r.kind,subtype:r.subtype,note:r.note})
  }
  function editCustom(id:string){if(blocked||!graph)return;const l=graph.custom_links?.find(x=>x.id===id);if(l)setCustomDraft({from:(l.from_kind==='person'?'p:':'r:')+l.from_id,to:(l.to_kind==='person'?'p:':'r:')+l.to_id,initial:l})}
  function explore(id:string){if(blocked)return;setKnowledgeCenter(id);setView('knowledge')}
  function chooseRecord(id:string,details=true){if(blocked||!graph?.records.some(r=>r.id===id))return;setSelected(null);setSelectedRecord(id);if(details)setInspectorOpen(true)}
  function inspectObject(id:string){if(id.startsWith('p:'))selectPerson(id.slice(2));else if(id.startsWith('r:'))chooseRecord(id.slice(2))}
  function openRecord(id:string){if(blocked)return;setRecordFocus(id);setRecordPersonFocus(false);setView('records');setInspectorOpen(false)}
  async function deleteNode(id:string){if(blocked||!graph||lock.current)return;const record=id.startsWith('r:');const target=record?graph.records.find(r=>r.id===id.slice(2)):graph.people.find(p=>p.id===id);if(!target)return;const name='title' in target?target.title:personName(target);if(confirm('Переместить «'+name+'» в удалённые? Связи будут скрыты до восстановления.'))await mutate({op:record?'delete_record':'delete_person',id:target.id})}
  async function deleteEdge(id:string){if(blocked||!graph||lock.current)return;const command=removeGraphEdge(graph,id);if(!command)return;const warning=id.startsWith('person:')?'Удалить связь с материалом? Связанные отметки лица этого человека также будут сняты.':'Удалить выбранную связь? Карточки сохранятся.';if(confirm(warning))await mutate(command)}
  const graphView=['graph','tree','knowledge'].includes(view)
  const inspectorEditing=!!editing||!!rel||manageTypes||merging||!!customDraft||!!unionDraft||!!eventDraft
  function focusPanel(id:string,selector='button:not(:disabled),input:not(:disabled),select:not(:disabled)'){
    requestAnimationFrame(()=>document.getElementById(id)?.querySelector<HTMLElement>(selector)?.focus({preventScroll:true}))
  }
  function togglePanel(panel:'sidebar'|'tools'|'inspector',keyboard=false){
    const [open,change,id]=panel==='sidebar'?[sidebarOpen,setSidebarOpen,'workspace-sidebar'] as const:
      panel==='tools'?[toolsOpen,setToolsOpen,'workspace-tools'] as const:[inspectorOpen,setInspectorOpen,'workspace-inspector'] as const
    if(!open&&window.matchMedia('(max-width: 540px)').matches){
      if(panel!=='sidebar')setSidebarOpen(false)
      if(panel!=='tools')setToolsOpen(false)
      if(panel!=='inspector')setInspectorOpen(false)
    }
    change(!open)
    if(!open&&keyboard)focusPanel(id)
  }
  function newPerson(){if(!blocked){setEditing('new');setRel(null);setSidebarOpen(false)}}
  function previewLayout(){
    if(!graph||blocked)return
    if(!projection||!layoutCount||layoutCount>1000)return
    setToolsOpen(false)
    setPreviewPositions(autoGraphLayout(projection.graph,true,{mode:'generations',horizontal:300,vertical:180,attraction:50}))
  }
  function personActions(id:string):CanvasAction[]{
    return [
      {label:'Открыть карточку',run:()=>choose(id),disabled:blocked},
      {label:'Редактировать человека',run:()=>{choose(id);setEditing('edit')},disabled:blocked},
      {label:'Цвет и фон',run:()=>{choose(id);focusPanel('workspace-inspector','.avatar-color-picker summary')},disabled:blocked},
      {label:'Связать с человеком',run:()=>startRel(id),disabled:blocked||(graph?.people.length||0)<2},
      ...((view==='graph'||view==='tree')?[{label:'Показать родных',run:()=>{choose(id,false);setBranchFollow(false);setFocus(id);setInspectorOpen(false)},disabled:blocked}]:[]),
      {label:'Исследовать сеть знаний',run:()=>explore('p:'+id),disabled:blocked},
      {label:'Объединить карточки',run:()=>{selectPerson(id);setMerging(true)},disabled:blocked||(graph?.people.length||0)<2},
      {label:'Удалить карточку',run:()=>void deleteNode(id),disabled:blocked},
    ]
  }
  function graphActions(id?:string):CanvasAction[]{
    if(id)return personActions(id)
    return [
      ...(view==='graph'?[
        {label:showRecords?'Скрыть материалы':'Показать материалы',run:()=>setShowRecords(v=>!v),disabled:blocked},
        {label:'Авторазмещение',run:previewLayout,disabled:blocked||!layoutCount||layoutCount>1000},
      ]:[]),
      {label:'Показать родных',run:()=>{setBranchFollow(false);setFocus(selected);setInspectorOpen(false)},disabled:blocked||!selected},
      ...(focus?[{label:'Весь граф',run:()=>{setBranchFollow(false);setFocus(null)},disabled:blocked}]:[]),
    ]
  }
  function closeMenu(restore:boolean){
    if(restore)(menu?.origin||document.getElementById('workspace-main'))?.focus({preventScroll:true})
    setMenu(null)
  }
  const commonActions:CanvasAction[]=[
    {label:'Режимы архива и поиск',run:()=>{if(!sidebarOpen)togglePanel('sidebar',true)}},
    {label:'Инструменты представления',run:()=>togglePanel('tools',true),disabled:!graph},
    ...(graph?.can_undo?[{label:'Отменить изменение',run:()=>void mutate({op:'undo'}),disabled:blocked}]:[]),
    ...(graph?.can_redo?[{label:'Повторить изменение',run:()=>void mutate({op:'redo'}),disabled:blocked}]:[]),
  ]
  function openWorkspaceMenu(request:MenuRequest){setMenu({...request,actions:[...request.actions,...commonActions]})}
  return <CanvasMenuContext.Provider value={openWorkspaceMenu}><div className="app canvas-workspace">
    <a className="skip-link" href="#workspace-main">К рабочей области</a>
    {saveRecovery?<div className="error workspace-error" role="alert">{saveRecovery.message} <button type="button" autoFocus onClick={saveRecovery.resume}>{saveRecovery.label}</button></div>:
      error&&<div className="error workspace-error" role="alert">{error} <button onClick={()=>setError('')}>Закрыть</button></div>}
    <div className={'workspace '+(panelsSwapped?'panels-swapped ':'')+(graphView?'visual-workspace':'document-workspace')}>
      <aside className="sidebar floating-window" id="workspace-sidebar" aria-label="Архив и навигация" hidden={!sidebarOpen}>
        <div className="floating-window-heading"><div><small>FamilyTree</small><h2>Семейный архив</h2></div><button type="button" aria-label="Свернуть навигацию" onClick={()=>{setSidebarOpen(false);document.getElementById('workspace-nav-trigger')?.focus()}}>×</button></div>
        <select aria-label="Открыть архив" disabled={blocked} value={graph?.id||''} onChange={e=>{if(e.target.value)openProject(e.target.value)}}>
          <option value="">Выбрать архив</option>{projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <form className="create-project" onSubmit={e=>{e.preventDefault();void guarded(async()=>{
          if(blocked)return
          const p=await api.create(newName.trim());setNewName('');await refreshProjects();await load(p.id)
        })}}>
          <input aria-label="Название нового архива" value={newName} onChange={e=>setNewName(e.target.value)} maxLength={200} placeholder="Новый архив"/>
          <button aria-label="Создать архив" disabled={blocked||!newName.trim()}>+</button>
        </form>
        {graph&&<WorkspaceNav view={view} busy={blocked} onView={navigateView}/>}
        <SettingsPanel theme={theme} onTheme={next=>{setTheme(next);void api.saveTheme(next).catch(()=>setError('Не удалось сохранить настройку темы'))}} swapped={panelsSwapped} onSwap={()=>setPanelsSwapped(v=>!v)}/>
        <details className="workspace-settings" open={!graph||undefined}><summary>Управление архивом</summary><TransferPanel key={graph?.id||'none'} project={graph} busy={busy||editorOpen||recordWorking||researchWorking} onWorking={setTransferWorking} onOpen={async id=>{await guarded(async()=>{await refreshProjects();await load(id)})}}/>
        {graph&&<>
          <button className="type-manager-entry" disabled={blocked} onClick={()=>setManageTypes(true)}>Типы карточек и связей</button>
          <LayoutPanel key={graph.id} graph={graph} display={layoutGraph||graph} active={activeLayout} focus={focus} busy={blocked} onChoose={chooseLayout} mutate={mutate}/>
        </>}</details>
        {graph&&<>
          <div className="section-heading"><h2>Люди <small>{graph.people.length}</small></h2><button className="primary" disabled={blocked} onClick={()=>{setEditing('new');setRel(null)}}>+ Человек</button></div>
          <input aria-label="Поиск людей" placeholder="Поиск по имени…" value={search} onChange={e=>setSearch(e.target.value)}/>
          <div className="people-list">{matches.map(p=><div className="person-list-row" key={p.id}><button disabled={blocked} className={'person-select '+(p.id===selected?'active':'')} onClick={()=>choose(p.id)}><PersonAvatar person={p}/><span><strong>{personName(p)}</strong><small>{dateLabel(p.birth)}</small></span></button><AvatarColorPicker person={p} busy={blocked} onChange={color=>setAvatarColor(p.id,color)}/></div>)}
            {!matches.length&&<p className="muted">Нет людей по этому запросу.</p>}
          </div>
          {!!graph.deleted_people.length&&<details><summary>Удалённые ({graph.deleted_people.length})</summary>{graph.deleted_people.map(p=><div className="trash" key={p.id}>{personName(p)}<button disabled={blocked} onClick={()=>void mutate({op:'restore_person',id:p.id})}>Вернуть</button></div>)}</details>}
        </>}
      </aside>
      <main className="main-area" id="workspace-main" tabIndex={-1} inert={!!saveRecovery}>
        {graph?<><h1 className={graphView?'visually-hidden':'document-heading'}>{viewNames[view]}</h1>
        <section className="workspace-tools floating-window" id="workspace-tools" aria-label="Инструменты представления" hidden={!toolsOpen}>
          <div className="floating-window-heading"><h2>Инструменты</h2><button type="button" aria-label="Свернуть инструменты" onClick={()=>{setToolsOpen(false);document.getElementById('workspace-tools-trigger')?.focus()}}>×</button></div>
          {(view==='graph'||view==='tree')&&<>
          {view==='graph'&&<><label className="inline-check"><input type="checkbox" checked={semanticZoom} disabled={blocked} onChange={e=>setSemanticZoom(e.target.checked)}/> Семантический масштаб</label><HelpTip label="Семантический масштаб" text="При отдалении объединяет карточки в обзорные группы. При приближении раскрывает отдельные карточки. Не меняет данные и координаты."/><label className="inline-check"><input type="checkbox" checked={showRecords} disabled={blocked} onChange={e=>setShowRecords(e.target.checked)}/> Материалы на холсте</label><label>Тип материалов<select aria-label="Тип материалов графа" disabled={blocked||!showRecords} value={recordKind} onChange={e=>{setRecordKind(e.target.value);setRecordLimit(100)}}><option value="all">Все материалы</option>{Object.entries(kinds).map(([k,v])=><option key={k} value={k}>{v}</option>)}{(graph.types||[]).filter(t=>t.category==='node').map(t=><option key={t.id} value={'type:'+t.id}>{t.name}</option>)}</select></label><label>Глубина родства<select aria-label="Глубина родства" disabled={blocked} value={Number.isFinite(focusDepth)?String(focusDepth):'all'} onChange={e=>setFocusDepth(e.target.value==='all'?Infinity:Number(e.target.value))}><option value="all">Без ограничения</option>{[1,2,3,4,5,10].map(n=><option key={n} value={n}>{n}</option>)}</select></label><label className="inline-check"><input type="checkbox" checked={!!focus&&branchFollow} disabled={blocked||(!selected&&!focus)} onChange={e=>{setBranchFollow(e.target.checked);setFocus(e.target.checked?(selected||focus):null)}}/> Семейная ветвь</label><HelpTip label="Семейная ветвь" text="Показывает родственников выбранного человека; при выборе другого человека переключает ветвь без изменения камеры или архива."/>{showRecords&&<small>Материалы: {projection?.graph.records.length||0} из {projection?.total||0}</small>}{showRecords&&projection&&projection.total>recordLimit&&recordLimit<1000&&<button disabled={blocked} onClick={()=>setRecordLimit(n=>Math.min(1000,n+100))}>Показать ещё</button>}</>}
          <button disabled={!selected||blocked} onClick={()=>{setBranchFollow(false);setFocus(selected);setToolsOpen(false);setInspectorOpen(false)}}>Показать родных</button>
          {focus&&<button disabled={blocked} onClick={()=>{setBranchFollow(false);setFocus(null);setToolsOpen(false)}}>Весь граф</button>}
          {view==='graph'&&<button disabled={blocked||!layoutCount||layoutCount>1000} onClick={previewLayout}>Авторазмещение</button>}<HelpTip label="Авторазмещение" text="Показывает предварительную раскладку видимых карточек. Применение сохраняет позиции, отмена оставляет прежние."/>
          {view==='graph'&&<details className="graph-groups"><summary>Тематические группы</summary><p className="muted">Цветные метки на карточках показывают сохранённые группы.</p>{(graph.saved_views||[]).flatMap(g=>g.kind==='group'?[<div className="group-legend" key={g.id}><span style={{color:groupColors[g.color]}}>●</span> {g.name} · {g.members.length}</div>]:[])}<FamilyGroupSuggestions key={graph.id} graph={graph} busy={blocked} mutate={mutate}/></details>}
          <ExportPanel key={graph.id+':'+view+':'+(focus||'all')} graph={treeGraph||graph} focus={focus} busy={blocked}/></>}
          <div className="actions">
            <button disabled={blocked||!graph.can_undo} onClick={()=>void mutate({op:'undo'})}>↶ Отменить</button>
            <button disabled={blocked||!graph.can_redo} onClick={()=>void mutate({op:'redo'})}>↷ Повторить</button><HelpTip label="Отмена и повтор" text="Отменяет или повторяет сохранённую команду архива. Не заменяет резервную копию и не отменяет настройки компьютера."/>
          </div>
          <button disabled={blocked} onClick={()=>void guarded(async()=>{setGraph(await api.graph(graph.id));setStatus('Сохранено локально · Изменения сохранены')})}>Сохранить изменения</button>
          <button disabled={blocked} onClick={()=>{if(confirm('Переносимый архив содержит личные данные и оригиналы файлов. Скачать?'))window.location.assign('/api/v1/projects/'+graph.id+'/portable')}}>Резервная копия</button>
        </section>
        {previewPositions&&projection&&<LayoutPreview graph={projection.graph} showRecords={true} busy={busy} onPreview={setPreviewPositions} onCancel={()=>setPreviewPositions(null)} onApply={async positions=>{const ok=await moveArchive(positions.filter(p=>!p.id.startsWith('r:')),positions.filter(p=>p.id.startsWith('r:')).map(p=>({...p,id:p.id.slice(2)})));if(ok)setPreviewPositions(null);return ok}}/>}
        {view==='museum'?<MuseumView theme={theme} onDraft={setMuseumDraft} formBusy={busy||transferWorking||recordWorking||researchWorking||(!museumDraft&&editorOpen)} mutate={mutate} key={graph.id} graph={graph} selected={selected} busy={blocked} onExplore={explore} onInspect={inspectObject}/>:view==='knowledge'?<KnowledgeView onDraft={setKnowledgeDraft} formBusy={busy||transferWorking||recordWorking||researchWorking||(!knowledgeDraft&&editorOpen)} mutate={mutate} key={graph.id+':'+(knowledgeCenter||'')} graph={graph} initial={knowledgeCenter||(selected?'p:'+selected:null)} theme={theme} busy={blocked} onPerson={selectPerson} onRecord={chooseRecord}/> :view==='timeline'?<Timeline graph={graph} selected={selected} onPerson={choose} onRecord={chooseRecord}/> :view==='records'?<Records initialRelated={recordPersonFocus} key={graph.id+':'+(recordFocus||'')+':'+recordPersonFocus} graph={graph} recordFocus={recordFocus} selected={selected} busy={busy||transferWorking||researchWorking||(!recordDraft&&editorOpen)} mutate={mutate} onWorking={setRecordWorking} onDraft={setRecordDraft} onExplore={explore} onInspect={inspectObject}/>:view==='inbox'?<ResearchInbox key={graph.id} graph={graph} busy={busy||recordWorking||transferWorking||editorOpen} onWorking={setResearchWorking} onRefresh={async()=>{if(!await guarded(async()=>{setGraph(await api.graph(graph.id));setStatus('Данные обновлены')}))throw new Error('Не удалось перечитать архив')}}/>:view==='research'?<Research key={graph.id} graph={graph} selected={selected} busy={blocked} onPerson={id=>{choose(id);setView('list')}} onRecord={openRecord}/> :view==='tree'?<GraphCanvas viewKind="tree" layoutId={null} theme={theme} key={graph.id+':tree'} graph={treeGraph||graph} selected={selected} focus={focus} busy={true} onSelect={choose} onMove={async()=>false} onConnect={()=>{}} actions={graphActions} onEdge={id=>{const r=graph.relationships.find(x=>x.id===id);if(r)editRel(r)}}/>:view==='graph'?<GraphCanvas viewKind="graph" layoutId={activeLayout} theme={theme} key={graph.id+':'+(activeLayout||'main')} graph={previewGraph||graph} selected={selected} focus={focus} busy={blocked} onSelect={choose} showRecords={showRecords} semanticZoom={semanticZoom&&!previewPositions} recordKind={recordKind} recordLimit={recordLimit} focusDepth={focusDepth} selectedRecord={selectedRecord} onInspectRecord={chooseRecord} onDeleteNode={deleteNode} onDeleteEdge={deleteEdge} onRecord={openRecord} onMove={(people,records=[])=>moveArchive(people,records)} onCreate={createOnGraph} onManageTypes={()=>setManageTypes(true)} onConnect={connectFree} actions={graphActions} onUnion={openUnion} onEdge={id=>{if(id.startsWith('custom:')){editCustom(id.slice(7));return}if(id.startsWith('person:')||id.startsWith('link:')){chooseRecord(id.split(':')[1]);return}const r=graph.relationships.find(x=>x.id===id);if(r)editRel(r)}}/>:
          <div className="list-view">{matches.map(p=><div className="person-list-row" key={p.id}><button disabled={blocked} className="person-select" onClick={()=>choose(p.id)}><PersonAvatar person={p}/><span><strong>{personName(p)}</strong><small>{dateLabel(p.birth)}</small></span></button><AvatarColorPicker person={p} busy={blocked} onChange={color=>setAvatarColor(p.id,color)}/></div>)}</div>}
        {(view==='graph'||view==='tree')&&!graph.people.length&&(view==='tree'||!showRecords||!graph.records.length)&&<div className="empty-graph"><h2>Начните семейную историю</h2><p>Добавьте первого человека, затем свяжите его с родными.</p><button className="primary" disabled={blocked} onClick={()=>setEditing('new')}>Добавить человека</button></div>}
        </>:<section className="welcome"><span className="logo large" aria-hidden="true"><ViewIcon view="knowledge"/></span><h1>Семейная история начинается здесь</h1><p>Создайте архив или откройте существующий. Все данные остаются на компьютере.</p></section>}
      </main>
      {graph&&<aside className="inspector floating-window" id="workspace-inspector" aria-label="Подробности" hidden={!inspectorOpen} inert={!!saveRecovery}>
        <div className="floating-window-heading"><h2>{editing==='new'?'Новый человек':editing==='edit'?'Редактирование':rel?'Родственная связь':merging?'Объединение людей':person?'Карточка человека':inspectedRecord?'Карточка объекта':'Семейный архив'}</h2><button type="button" aria-label="Свернуть подробности" onClick={()=>{setInspectorOpen(false);document.getElementById('workspace-inspector-trigger')?.focus()}}>×</button></div>
        {merging&&person?<MergePeople key={person.id} graph={graph} target={person} busy={busy} mutate={mutate} onClose={()=>setMerging(false)}/>:manageTypes?<TypeManager graph={graph} busy={busy} mutate={mutate} onClose={()=>setManageTypes(false)}/>:customDraft?<CustomLinkForm graph={graph} initialFrom={customDraft.from} initialTo={customDraft.to} initial={customDraft.initial} busy={busy} mutate={mutate} onClose={()=>setCustomDraft(null)} onOrdinary={customDraft.ordinary?()=>{const {from,to}=customDraft;setCustomDraft(null);void connectArchive(from,to,true)}:undefined}/>:editing?<PersonForm graph={graph} key={editing==='edit'?person?.id:'new'} initial={editing==='edit'?person:undefined} busy={busy} onSave={savePerson} onCancel={()=>{setEditing(null);setCreation(null)}}/>:eventDraft?<form className="person-form" onSubmit={async e=>{e.preventDefault();if(busy)return;if(await mutate({op:'add_record',id:crypto.randomUUID(),record:{kind:eventDraft.kind,position:{x:eventDraft.x,y:eventDraft.y},custom_type_id:eventDraft.typeId||null,custom_values:eventDraft.values,title:eventDraft.title,description:eventDraft.description,date:eventDraft.date,people:eventDraft.source&&!eventDraft.source.startsWith('r:')?[eventDraft.source]:[],asset_hash:null,original_name:'',links:eventDraft.source?.startsWith('r:')?[{target_id:eventDraft.source.slice(2),kind:'related',note:''}]:[],faces:[],claim_key:'',claim_status:'unverified'}})){setEventDraft(null);setInspectorOpen(false);setShowRecords(true);setRecordKind('all');setFocus(null);setView('graph')}}}><fieldset className="form-lock" disabled={busy}><h3>{eventDraft.typeId?'Новая карточка':'Новое событие'}</h3><label>Название<input required maxLength={300} value={eventDraft.title} onChange={e=>setEventDraft({...eventDraft,title:e.target.value})}/></label>{(graph.types||[]).filter(t=>t.category==='node'&&t.id===eventDraft.typeId).map(t=>t.category==='node'?<CustomFields key={t.id} fields={t.fields} values={eventDraft.values} disabled={busy} onChange={values=>setEventDraft({...eventDraft,values})}/>:null)}<DateEditor label="Дата события / материала" value={eventDraft.date} onChange={date=>setEventDraft({...eventDraft,date})}/><WikiEditor graph={graph} label="Описание" value={eventDraft.description} disabled={busy} onChange={description=>setEventDraft({...eventDraft,description})}/><p className="muted">Карточка появится на свободном графе.</p><div className="actions"><button className="primary" disabled={busy||!eventDraft.title.trim()}>Сохранить</button><button type="button" disabled={busy} onClick={()=>setEventDraft(null)}>Отмена</button></div></fieldset></form>:unionDraft?<UnionChildForm graph={graph} union={unionDraft} initialChild={unionChild} busy={busy} onSave={mutate} onCancel={()=>setUnionDraft(null)}/>:rel?
        <form className="person-form" onSubmit={async e=>{e.preventDefault();if(busy)return;if(await mutate({op:relationshipId?'update_relationship':'add_relationship',id:relationshipId||crypto.randomUUID(),relationship:rel}))setRel(null)}}><fieldset className="form-lock" disabled={busy}>
          <label>{rel.kind==='parent'?'Родитель':'Первый человек'}<select required value={rel.from_id} onChange={e=>setRel({...rel,from_id:e.target.value})}>{graph.people.map(p=><option key={p.id} value={p.id}>{personName(p)}</option>)}</select></label>
          <label>Тип связи<select value={rel.kind} onChange={e=>setRel({...rel,kind:e.target.value as RelDraft['kind'],subtype:'unspecified'})}><option value="parent">Родитель — ребёнок</option><option value="partner">Партнёры / супруги</option></select></label>
          {!relationshipId&&<button type="button" disabled={busy} onClick={()=>{setCustomDraft({from:'p:'+rel.from_id,to:rel.to_id?'p:'+rel.to_id:''});setRel(null)}}>Пользовательский тип / + Новый тип связи</button>}
          <label>{rel.kind==='parent'?'Ребёнок':'Второй человек'}<select required value={rel.to_id} onChange={e=>setRel({...rel,to_id:e.target.value})}><option value="">Выберите человека</option>{graph.people.filter(p=>p.id!==rel.from_id).map(p=><option key={p.id} value={p.id}>{personName(p)}</option>)}</select></label>
          <label>Уточнение<select value={rel.subtype} onChange={e=>setRel({...rel,subtype:e.target.value as RelDraft['subtype']})}><option value="unspecified">Не указано</option>{rel.kind==='parent'?<><option value="biological">Биологическое</option><option value="adoptive">Усыновление</option></>:<><option value="married">Брак</option><option value="partner">Партнёрство</option></>}</select></label>
          {relationshipId&&rel.kind==='partner'&&graph.relationships.some(r=>r.id===relationshipId&&r.kind==='partner')&&<button type="button" disabled={busy} onClick={()=>{const union=graph.relationships.find(r=>r.id===relationshipId);if(union&&confirm('Перейти к добавлению ребёнка? Несохранённые изменения союза будут отменены.')){setUnionChild('');setUnionDraft(union);setRel(null)}}}>Добавить ребёнка к союзу</button>}
          <label>Примечание<textarea value={rel.note} onChange={e=>setRel({...rel,note:e.target.value})}/></label>
          <div className="actions"><button className="primary" disabled={busy||!rel.to_id||rel.from_id===rel.to_id}>{relationshipId?'Сохранить связь':'Создать связь'}</button><button type="button" disabled={busy} onClick={()=>setRel(null)}>Отмена</button></div>
        </fieldset></form>:person?<ObjectInspector key={'p:'+person.id} graph={graph} id={'p:'+person.id} busy={blocked} onInspect={inspectObject} onExplore={explore} onDeleteEdge={deleteEdge} header={
          <div className="profile" style={avatarStyle(person)}><PersonPortrait projectId={graph.id} revision={graph.revision} person={person} records={graph.records}/><h3>{personName(person)}</h3><p>{[dateLabel(person.birth),dateLabel(person.death)].filter(Boolean).join(' / ')}</p><AvatarColorPicker person={person} busy={blocked} onChange={color=>setAvatarColor(person.id,color)}/></div>}>
          <div className="actions"><button disabled={blocked} onClick={()=>setEditing('edit')}>Редактировать</button><button disabled={blocked||graph.people.length<2} onClick={()=>setMerging(true)}>Объединить карточки</button><button disabled={blocked||graph.people.length<2} onClick={()=>startRel(person.id)}>+ Связь</button></div>
          <p>{lifeLabel(person)}</p>{person.birth_family_name&&<p>Фамилия при рождении: {person.birth_family_name}</p>}
          {!!person.name_history?.length&&<details><summary>История ФИО ({person.name_history.length})</summary>{person.name_history.map((n,i)=><p key={i}>{[n.given_names,n.patronymic,n.family_name].filter(Boolean).join(' ')} · {dateLabel(n.start)||'?'} — {dateLabel(n.end)||'?'}</p>)}</details>}
          {person.aliases.length>0&&<p>Другие имена: {person.aliases.join(', ')}</p>}
          <button disabled={blocked} onClick={()=>explore('p:'+person.id)}>Исследовать сеть знаний</button>
          {person.notes&&<p className="notes"><WikiText graph={graph} value={person.notes} disabled={blocked} onExplore={explore}/></p>}
          {!!personPlaces.length&&<section className="profile-places"><h3>Места жизни</h3><dl>{placeFields.map((label,role)=>{
            const entries=personPlaces.filter(entry=>entry.role===role)
            return entries.length?<div key={label}><dt>{label}</dt>{entries.map((entry,i)=><dd key={i}>{entry.linkId?<button type="button" disabled={blocked} onClick={()=>editCustom(entry.linkId!)}>{entry.title}</button>:entry.title}</dd>)}</div>:null
          })}</dl></section>}
          {person.fields.filter(f=>placeFieldRole(f.label)===-1).map((f,i)=><div className="field" key={i}><b>{f.label}</b><p>{f.value}</p></div>)}
          <h3>Материалы</h3><button disabled={blocked} onClick={()=>{setRecordFocus(null);setRecordPersonFocus(true);setView('records')}}>Открыть архив ({relatedRecordIds(graph,new Set([person.id])).size})</button>
          <h3>Связи</h3>{(graph.custom_links||[]).filter(l=>(l.from_kind==='person'&&l.from_id===person.id)||(l.to_kind==='person'&&l.to_id===person.id)).map(l=>{const recordId=l.from_kind==='person'&&l.from_id===person.id&&l.to_kind==='record'?l.to_id:l.to_kind==='person'&&l.to_id===person.id&&l.from_kind==='record'?l.from_id:null;const linkedRecord=recordId?graph.records.find(r=>r.id===recordId):undefined;const placeDetail=linkedRecord?.kind==='place'?`${l.details?.role?l.details.role+' · ':''}${linkedRecord.title}`:null;return <div className="relation" key={l.id}><button disabled={blocked} onClick={()=>editCustom(l.id)}>{graph.types?.find(t=>t.id===l.type_id)?.name||'Произвольная связь'}{placeDetail?' · '+placeDetail:''} · изменить</button></div>})}{graph.relationships.filter(r=>r.from_id===person.id||r.to_id===person.id).map(r=>{
            const other=graph.people.find(p=>p.id===(r.from_id===person.id?r.to_id:r.from_id))
            const label=r.kind==='partner'?'Партнёр':r.from_id===person.id?'Ребёнок':'Родитель'
            return <div className="relation" key={r.id}><button onClick={()=>choose(other?.id||null)}>{label}: {other?personName(other):'?'}</button><button disabled={blocked} aria-label="Редактировать связь" onClick={()=>editRel(r)}>✎</button><button disabled={blocked} aria-label="Удалить связь" onClick={()=>{if(confirm('Удалить связь?'))void mutate({op:'delete_relationship',id:r.id})}}>×</button></div>
          })}
          <button className="danger" disabled={blocked} onClick={async()=>{if(confirm('Переместить человека в удалённые? Связи будут скрыты до восстановления.')&&await mutate({op:'delete_person',id:person.id})){setSelected(null);if(focus===person.id)setFocus(null)}}}>Удалить человека</button>
        </ObjectInspector>:inspectedRecord?<ObjectInspector key={'r:'+inspectedRecord.id} graph={graph} id={'r:'+inspectedRecord.id} busy={blocked} onInspect={inspectObject} onExplore={explore} onDeleteEdge={deleteEdge} header={<div className="profile"><h3>{inspectedRecord.title}</h3><p>{dateLabel(inspectedRecord.date)}</p></div>}><p className="notes"><WikiText graph={graph} value={inspectedRecord.description} disabled={blocked} onExplore={explore}/></p><div className="actions"><button disabled={blocked} onClick={()=>openRecord(inspectedRecord.id)}>Открыть материал</button><button className="danger" disabled={blocked} onClick={()=>void deleteNode('r:'+inspectedRecord.id)}>Удалить запись</button></div></ObjectInspector>:<p className="muted">Выберите объект на графе или в списке, чтобы увидеть подробности.</p>}
      </aside>}
      <button type="button" className="workspace-nav-trigger" id="workspace-nav-trigger" aria-label="Панель навигации" aria-expanded={sidebarOpen} aria-controls="workspace-sidebar" onClick={e=>togglePanel('sidebar',e.detail===0)}>
        <ViewIcon view={graph?view:'knowledge'}/><span><small>{graph?.name||'FamilyTree'}</small><strong>{graph?viewNames[view]:'Мои архивы'}</strong></span><span aria-hidden="true">⌃</span>
      </button>
      {graph&&<div className="workspace-actions">
        <button type="button" onClick={newPerson} disabled={blocked} aria-label="Добавить человека" title="Добавить человека">＋</button>
        <button type="button" id="workspace-tools-trigger" aria-label="Инструменты представления" title="Инструменты представления" aria-expanded={toolsOpen} aria-controls="workspace-tools" onClick={e=>togglePanel('tools',e.detail===0)}>⋯</button>
        <button type="button" id="workspace-inspector-trigger" aria-label="Панель подробностей" title={inspectorEditing?'Продолжить черновик':'Панель подробностей'} aria-expanded={inspectorOpen} aria-controls="workspace-inspector" onClick={e=>togglePanel('inspector',e.detail===0)}><ViewIcon view="list"/></button>
      </div>}
      <span className={'status workspace-status '+(error||editorOpen||busy||!graph?'status-pending':'status-ready')} role="status" title={status}>{editorOpen?'Есть несохранённая форма · ':''}{status}</span>
    </div>
    {menu&&<CanvasMenu request={menu} close={closeMenu}/>}
  </div></CanvasMenuContext.Provider>
}
