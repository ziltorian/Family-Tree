import {useEffect,useMemo,useRef,useState} from 'react'
import type {CSSProperties} from 'react'
import type {ArchiveRecord,FaceRegion,Person} from './types'
import {personName} from './types'
import {api} from './api'
import {avatarStyle} from './PersonAppearance'
export {portraitHue,portraitInitials} from './avatarUtils'
import {portraitHue,portraitInitials} from './avatarUtils'

export type PortraitFace={record:ArchiveRecord;face:FaceRegion}
export type CropRect={x:number;y:number;width:number;height:number}
export type LoadedImage={naturalWidth:number;naturalHeight:number}
export type LoadedCrop=LoadedImage & {crop:CropRect;src:string}
export function clearPortraitPreview<T extends {identity:string}>(current:T|null,identity:string):T|null{
 return current?.identity===identity?null:current
}

function validRegion(face:FaceRegion):boolean{
 return [face.x,face.y,face.width,face.height].every(Number.isFinite)&&face.x>=0&&face.y>=0&&face.width>0&&face.height>0&&face.x+face.width<=1&&face.y+face.height<=1
}
function overlaps(a:FaceRegion,b:FaceRegion):boolean{
 return Math.max(a.x,b.x)<Math.min(a.x+a.width,b.x+b.width)&&Math.max(a.y,b.y)<Math.min(a.y+a.height,b.y+b.height)
}

/** Select one unambiguous direct photo face. `records` must contain active records only. */
export function portraitFace(personId:string,records:ArchiveRecord[]):PortraitFace|null{
 const matches=records.filter(record=>record.kind==='photo').flatMap(record=>(record.faces||[]).filter(face=>face.person_id===personId).map(face=>({record,face})))
 if(matches.length!==1)return null
 const match=matches[0]
 if(!validRegion(match.face))return null
 const otherFaces=match.record.faces.filter(face=>face.person_id!==personId)
 if(otherFaces.some(face=>!validRegion(face)||overlaps(match.face,face)))return null
 return match
}

export function portraitPreviewUrl(projectId:string,recordId:string):string{
 return `/api/v1/projects/${encodeURIComponent(projectId)}/records/${encodeURIComponent(recordId)}/preview`
}

export function cropFace(face:FaceRegion,naturalWidth:number,naturalHeight:number):CropRect|null{
 if(!validRegion(face)||!Number.isFinite(naturalWidth)||!Number.isFinite(naturalHeight)||naturalWidth<=0||naturalHeight<=0)return null
 return {x:face.x*naturalWidth,y:face.y*naturalHeight,width:face.width*naturalWidth,height:face.height*naturalHeight}
}

export function portraitWindowSize(crop:CropRect):{widthPercent:number;heightPercent:number}{
 const aspect=crop.width/crop.height
 return aspect>=1?{widthPercent:100,heightPercent:100/aspect}:{widthPercent:aspect*100,heightPercent:100}
}

export async function loadPortraitCrop(args:{projectId:string;recordId:string;face:FaceRegion;revision:number;isCurrent:()=>boolean},deps:{fetchPreview:(src:string)=>Promise<Blob>;createObjectURL:(blob:Blob)=>string;revokeObjectURL:(src:string)=>void;loadImage:(src:string)=>Promise<LoadedImage>;readRevision:(projectId:string)=>Promise<number>}):Promise<LoadedCrop|null>{
 if(!args.isCurrent())return null
 const src=portraitPreviewUrl(args.projectId,args.recordId)
 const blob=await deps.fetchPreview(src)
 if(!args.isCurrent())return null
 const objectUrl=deps.createObjectURL(blob)
 let retained=false
 try{
  const image=await deps.loadImage(objectUrl)
  if(!args.isCurrent())return null
  const crop=cropFace(args.face,image.naturalWidth,image.naturalHeight)
  if(!crop)return null
  const latestRevision=await deps.readRevision(args.projectId)
  if(!args.isCurrent()||latestRevision!==args.revision)return null
  retained=true
  return {...image,crop,src:objectUrl}
 }finally{
  if(!retained)deps.revokeObjectURL(objectUrl)
 }
}

function loadImage(src:string):Promise<LoadedImage>{
 return new Promise((resolve,reject)=>{
  const image=new Image()
  image.onload=()=>resolve({naturalWidth:image.naturalWidth,naturalHeight:image.naturalHeight})
  image.onerror=()=>reject(new Error('Не удалось загрузить фото для портрета'))
  image.src=src
 })
}
async function fetchPreview(src:string):Promise<Blob>{
 const response=await fetch(src,{cache:'no-store',credentials:'same-origin'})
 if(!response.ok)throw new Error('Не удалось загрузить фото для портрета: HTTP '+response.status)
 return response.blob()
}
export function PersonPortrait({projectId,revision,person,records}:{projectId:string;revision:number;person:Person;records:ArchiveRecord[]}){
 const selected=useMemo(()=>portraitFace(person.id,records),[person.id,records])
 const identity=`${projectId}:${revision}:${person.id}:${selected?.record.id||''}:${selected?.face.id||''}`
 const currentIdentity=useRef(identity)
 currentIdentity.current=identity
 const [preview,setPreview]=useState<{identity:string;image:LoadedCrop}|null>(null)
 useEffect(()=>{
  if(!preview||preview.identity!==identity)return
  return ()=>URL.revokeObjectURL(preview.image.src)
 },[preview,identity])
 useEffect(()=>{
  let cancelled=false
  setPreview(null)
  if(!selected)return ()=>{cancelled=true}
  void loadPortraitCrop({projectId,recordId:selected.record.id,face:selected.face,revision,isCurrent:()=>!cancelled&&currentIdentity.current===identity},{fetchPreview,createObjectURL:blob=>URL.createObjectURL(blob),revokeObjectURL:src=>URL.revokeObjectURL(src),loadImage,readRevision:async id=>(await api.graph(id)).revision})
   .then(image=>{if(!image)return;if(!cancelled&&currentIdentity.current===identity)setPreview({identity,image});else URL.revokeObjectURL(image.src)})
   .catch(()=>{if(!cancelled)setPreview(null)})
  return ()=>{cancelled=true}
 },[identity,projectId,revision,selected])
 const name=personName(person)
 const active=preview?.identity===identity?preview:null
 const fallbackStyle={...avatarStyle(person),'--portrait-hue':`${portraitHue(person.id)}deg`} as CSSProperties
 const windowSize=active?portraitWindowSize(active.image.crop):null
 const imageStyle=active?{
  width:`${active.image.naturalWidth/active.image.crop.width*100}%`,
  height:`${active.image.naturalHeight/active.image.crop.height*100}%`,
  left:`-${active.image.crop.x/active.image.crop.width*100}%`,
  top:`-${active.image.crop.y/active.image.crop.height*100}%`,
 } as CSSProperties:null
 return <div className="person-portrait" role="img" aria-label={`Портрет: ${name}`} style={fallbackStyle}>
  {active&&selected&&imageStyle&&windowSize?<div aria-hidden="true" style={{position:'relative',overflow:'hidden',width:`${windowSize.widthPercent}%`,height:`${windowSize.heightPercent}%`,borderRadius:windowSize.widthPercent===100&&windowSize.heightPercent===100?'50%':'5px'}}><img className="person-portrait-image" src={active.image.src} alt="" style={imageStyle} onError={()=>setPreview(current=>clearPortraitPreview(current,identity))}/></div>:<span aria-hidden="true">{portraitInitials(person)}</span>}
 </div>
}
