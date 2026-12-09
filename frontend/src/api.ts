import type {Command,Graph,Project} from './types'
let session: string | undefined
export class ApiError extends Error {
  constructor(public status:number,public code:string,message:string){super(message)}
}
async function request<T>(path:string,body?:unknown,retrySession=true):Promise<T>{
  if(body!==undefined && !session){
    const value=await request<{token:string}>('/session')
    session=value.token
  }
  const res=await fetch('/api/v1'+path,body===undefined?{cache:'no-store'}:{
    method:'POST',headers:{'Content-Type':'application/json','X-FamilyTree-Session':session!},
    body:JSON.stringify(body)
  })
  const value=await res.json().catch(()=>{if(res.ok)throw Error('Ответ сервера не прочитан');return {}})
  if(!res.ok){
    if(res.status===403){
      session=undefined
      // Session rotation after server restart: retry only an explicit local
      // session rejection, with the same payload and command ID.
      if(retrySession&&body!==undefined&&value.code==='session')return request<T>(path,body,false)
    }
    const message=typeof value.message==='string'?value.message:Array.isArray(value.detail)?
      value.detail.map((d:{msg:string})=>d.msg).join('; '):'Ошибка запроса '+res.status
    throw new ApiError(res.status,value.code||'http_error',message)
  }
  return value as T
}
export type ImportReport={sha256:string;suggested_name:string;source_nodes:number;source_edges:number;people:number;relationships:number;unmapped_nodes:number;unmapped_edges:number;warning_count:number;warnings:string[];original_preserved:boolean}
async function upload<T>(path:string,file:File,retrySession=true):Promise<T>{
  if(!session)session=(await request<{token:string}>('/session')).token
  const res=await fetch('/api/v1'+path,{method:'POST',headers:{'X-FamilyTree-Session':session,'Content-Type':'application/octet-stream'},body:file})
  const value=await res.json().catch(()=>{if(res.ok)throw Error('Ответ сервера не прочитан. Проверьте архив перед повторным импортом.');return {}})
  if(!res.ok){
    if(res.status===403){
      session=undefined
      // Only a definite session rejection is safe to retry for non-idempotent imports.
      if(retrySession&&value.code==='session')return upload<T>(path,file,false)
    }
    throw new ApiError(res.status,value.code||'upload_failed',value.message||'Ошибка импорта')
  }
  return value as T
}
export type GedcomReport={version:string;sha256:string;people:number;relationships:number;warnings:string[];warning_count:number;original_preserved:boolean;limitations:string}
export type ArchiveImportReport={kind:'portable'|'legacy'|'gedcom';sha256:string;suggested_name:string;version?:number|string;people:number;relationships:number;records?:number;deleted_people?:number;deleted_records?:number;assets?:number;asset_bytes?:number;source_nodes?:number;source_edges?:number;warnings:string[];warning_count:number;original_preserved?:boolean;limitations?:string}
export type IndexJob={id:string;project_id:string;cancelled:boolean;total:number;pending:number;done:number;duplicates:number;errors:number}
export type DetectedRegion={x:number;y:number;width:number;height:number}
export type Theme='system'|'light'|'dark'
export type ViewKind='graph'|'tree'|'archive'
export type SavedViewport={x:number;y:number;zoom:number}
function viewportPath(id:string,view:ViewKind,layout:string|null,focus:string|null){
  const params=new URLSearchParams({view})
  if(layout)params.set('layout_id',layout)
  if(focus)params.set('focus_id',focus)
  return '/projects/'+id+'/viewport?'+params
}
export type ResearchProposal={id:string;entity_id:string;author:string;rationale:string;created:string;status:'pending'|'approved'|'rejected';applied_revision:number|null;draft:{op:string;person?:unknown;relationship?:unknown;record?:unknown};evidence:{repository:string;locator:string;url:string|null;accessed:string;level:string;observation:string;sha256?:string|null}[]}
export type ResearchTask={id:string;title:string;scope:string;person_ids:string[];assigned_role:string;created:string;state:string;revision:number;state_note:string}
export type SearchAttempt={id:string;task_id:string;author:string;repository:string;locator_or_query:string;searched_on:string;result:string;note:string;proposal_ids:string[];created:string}
export type MediaSourceStatus={state:'unlinked'|'available'|'not_approved'|'missing'|'changed'|'unavailable';binding:{root:string;relative:string}|null}
export type MediaSourceSearch={root:string;matches:{relative:string;size:number}[];checked:number;candidates:number;bytes_checked:number;complete:boolean;errors:number}
const sourcePath=(id:string,rid:string,action:string)=>'/projects/'+id+'/records/'+rid+'/media-source/'+action
export type MediaUsage={count:number;bytes:number}
export type MediaInventory={revision:number;total:MediaUsage;active:MediaUsage;deleted_only:MediaUsage;history_only:MediaUsage;receipt_only:MediaUsage;candidates:MediaUsage;missing_referenced:number;plan:string}
export const api={
  mediaSourceStatus:(id:string,rid:string)=>request<MediaSourceStatus>(sourcePath(id,rid,'status'),{}),
  searchMediaSource:(id:string,rid:string,root:string)=>request<MediaSourceSearch>(sourcePath(id,rid,'search'),{root}),
  bindMediaSource:(id:string,rid:string,root:string,relative:string)=>request<MediaSourceStatus>(sourcePath(id,rid,'bind'),{root,relative}),
  unbindMediaSource:(id:string,rid:string)=>request<MediaSourceStatus>(sourcePath(id,rid,'unbind'),{}),
  mediaInventory:(id:string)=>request<MediaInventory>('/projects/'+id+'/media-inventory'),
  researchTasks:(id:string,state:string,offset=0)=>request<{total:number;items:ResearchTask[]}>('/projects/'+id+'/research-tasks?'+new URLSearchParams({state,offset:String(offset)})),
  searchAttempts:(id:string,task:string,offset=0)=>request<{total:number;items:SearchAttempt[]}>('/projects/'+id+'/research-tasks/'+task+'/attempts?offset='+offset),
  researchInbox:(id:string,status:string,offset=0)=>request<{total:number;items:ResearchProposal[]}>('/projects/'+id+'/research-inbox?'+new URLSearchParams({status,offset:String(offset)})),
  researchDecision:(id:string,proposal:string,action:'approve'|'reject',revision:number)=>request<ResearchProposal>('/projects/'+id+'/research-inbox/'+proposal+'/decision',{action,expected_revision:revision}),
  preferences:()=>request<{theme:Theme}>('/preferences'),
  saveTheme:(theme:Theme)=>request<{theme:Theme}>('/preferences',{theme}),
  mediaRoots:()=>request<{roots:string[]}>('/preferences/media-roots'),
  changeMediaRoot:(action:'add'|'remove',path:string)=>request<{roots:string[]}>('/preferences/media-roots',{action,path}),
  viewport:(id:string,view:ViewKind,layout:string|null,focus:string|null)=>request<SavedViewport|null>(viewportPath(id,view,layout,focus)),
  saveViewport:(id:string,view:ViewKind,layout:string|null,focus:string|null,v:SavedViewport)=>request<SavedViewport>(viewportPath(id,view,layout,focus),v),
  detectRegions:(project:string,record:string)=>request<{regions:DetectedRegion[];method:string;identity_inference:false}>('/projects/'+project+'/records/'+record+'/detect-regions',{}),
  indexJobs:(id:string)=>request<IndexJob[]>('/projects/'+id+'/index-jobs'),
  cancelIndex:(id:string,job:string)=>request<IndexJob>('/projects/'+id+'/index-jobs/'+job+'/cancel',{}),
  previewArchive:(file:File)=>upload<ArchiveImportReport>('/archive-import/preview',file),
  confirmArchive:(file:File,hash:string,name:string)=>upload<Project>('/archive-import/confirm?'+new URLSearchParams({sha256:hash,name}),file),
  previewGedcom:(file:File)=>upload<GedcomReport>('/gedcom/preview',file),
  importGedcom:(file:File,hash:string,name:string)=>upload<{project:Project;report:GedcomReport}>('/gedcom/import?'+new URLSearchParams({sha256:hash,name}),file),
  gedcomReport:(id:string)=>request<{people:number;relationships:number;omitted_records:number;omitted_deleted:number;omitted_custom_fields:number;omitted_name_metadata?:number;omitted_custom_types?:number;omitted_custom_links?:number;limitations:string}>('/projects/'+id+'/gedcom/report'),
  importPortable:(file:File)=>upload<Project>('/portable/import',file),
  stageAsset:(id:string,file:File)=>upload<{hash:string;mime:string;size:number}>('/projects/'+id+'/assets',file),
  previewLegacy:(file:File)=>upload<ImportReport>('/import/preview',file),
  importLegacy:(file:File,hash:string,name:string)=>upload<{project:Project;report:ImportReport}>('/import/confirm?'+new URLSearchParams({sha256:hash,name}),file),
  backups:(id:string)=>request<{filename:string;size:number}[]>('/projects/'+id+'/backups'),
  restore:(id:string,filename:string,name:string)=>request<Project>('/projects/'+id+'/restore',{filename,name}),
  projects:()=>request<{projects:Project[];unavailable:number}>('/projects'),
  create:(name:string)=>request<Project>('/projects',{name}),
  graph:(id:string)=>request<Graph>('/projects/'+id+'/graph'),
  mergePreview:(id:string,command:Command&{op:'merge_person'})=>request<{rows:Record<string,number>;folded_edges:number;warnings:string[]}>('/projects/'+id+'/merge-preview',command),
  command:(id:string,command:Command)=>request<{revision:number;command_id:string}>('/projects/'+id+'/commands',command),
  backup:(id:string)=>request<{filename:string;revision:number}>('/projects/'+id+'/backup',{})
}
