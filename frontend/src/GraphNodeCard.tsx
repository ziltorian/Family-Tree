import {memo,useState} from 'react'
import {Handle,Position} from '@xyflow/react'
import type {CSSProperties,ReactNode} from 'react'
import {avatarStyle,PersonAvatar} from './PersonAppearance'
import {cropFace,portraitFace,portraitPreviewUrl,portraitWindowSize} from './PersonPortrait'
import type {PortraitFace} from './PersonPortrait'
import type {ArchiveRecord,Person} from './types'
import {dateLabel} from './types'
import type {GroupMark} from './groups'

export function graphPortraits(records:ArchiveRecord[]){
 const photosByPerson=new Map<string,ArchiveRecord[]>()
 for(const photo of records){
  if(photo.kind!=='photo')continue
  for(const id of new Set(photo.faces?.map(face=>face.person_id))){
   if(!id)continue
   const photos=photosByPerson.get(id)||[]
   photos.push(photo)
   photosByPerson.set(id,photos)
  }
 }
 return new Map([...photosByPerson].map(([id,photos])=>[id,portraitFace(id,photos)]))
}

function GraphAvatar({person,portrait,project,revision}:{person:Person;portrait?:PortraitFace|null;project:string;revision:number}){
 const [windowSize,setWindowSize]=useState<ReturnType<typeof portraitWindowSize>|null>(null)
 if(!portrait)return <PersonAvatar person={person}/>
 const {face,record}=portrait
 return <span className="node-avatar" aria-hidden="true"><PersonAvatar person={person}/>
  <span className="node-avatar-crop" style={{width:(windowSize?.widthPercent||100)+'%',height:(windowSize?.heightPercent||100)+'%',visibility:windowSize?'visible':'hidden'}}>
   <img loading="lazy" alt="" src={portraitPreviewUrl(project,record.id)+'?asset='+(record.asset_hash||revision)} style={{width:100/face.width+'%',height:100/face.height+'%',left:-100*face.x/face.width+'%',top:-100*face.y/face.height+'%'}} onLoad={e=>{
    const crop=cropFace(face,e.currentTarget.naturalWidth,e.currentTarget.naturalHeight)
    if(crop)setWindowSize(portraitWindowSize(crop))
   }} onError={()=>setWindowSize(null)}/>
  </span>
 </span>
}

export const GraphNodeCard=memo(function GraphNodeCard({title,category,detail,person,record,portrait,project,revision,selected,connectable,className='',style,children,groupMarks}:{
 title:string;category:string;detail?:string;person?:Person;record?:ArchiveRecord;portrait?:PortraitFace|null;project:string;revision:number;
 selected?:boolean;connectable?:boolean;className?:string;style?:CSSProperties;children?:ReactNode;groupMarks?:GroupMark[]
}){
 const dates=person?[dateLabel(person.birth),dateLabel(person.death)].filter(Boolean).join(' — '):dateLabel(record?.date||null)
 return <article title={title} style={{...(person?avatarStyle(person):undefined),...style}} className={'graph-node-card '+(person?'node-person':'node-material')+' '+(selected?'node-selected ':'')+className}>
  <Handle id="in" type="target" position={Position.Top} isConnectable={connectable}/>
  <Handle id="out" type="source" position={Position.Bottom} isConnectable={connectable}/>
  <Handle id="in-west" className="routing-handle lane-west" type="target" position={Position.Top} isConnectable={false}/>
  <Handle id="in-east" className="routing-handle lane-east" type="target" position={Position.Top} isConnectable={false}/>
  {[Position.Left,Position.Right].map(side=><span key={side}><Handle id={'in-'+side} className="routing-handle" type="target" position={side} isConnectable={false}/><Handle id={'out-'+side} className="routing-handle" type="source" position={side} isConnectable={false}/></span>)}
  <div className="node-art">
   {person?<GraphAvatar key={portrait?[portrait.face.id,portrait.face.x,portrait.face.y,portrait.face.width,portrait.face.height,portrait.record.asset_hash||revision].join(':'):person.id} person={person} portrait={portrait} project={project} revision={revision}/>:record?.kind==='photo'?<img loading="lazy" alt="" src={portraitPreviewUrl(project,record.id)+'?asset='+(record.asset_hash||revision)}/>:<span aria-hidden="true">{(category||title).slice(0,1)}</span>}
  </div>
  <div className="node-copy"><div className="node-category-row"><small className="node-category">{category}</small>{!!groupMarks?.length&&<span className="node-group-marks" aria-label={"Группы: "+groupMarks.map(g=>g.name).join(", ")} title={groupMarks.map(g=>g.name).join(", ")}>{groupMarks.slice(0,3).map(g=><i key={g.id} style={{background:g.color}}/>)}{groupMarks.length>3&&<small>+{groupMarks.length-3}</small>}</span>}</div><strong>{title}</strong>{(detail||dates)&&<small className="node-meta">{detail||dates}</small>}{children}</div>
 </article>
})
