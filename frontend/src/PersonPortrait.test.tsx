import {describe,expect,it,vi} from 'vitest'
import type {ArchiveRecord,FaceRegion,Person} from './types'
import {clearPortraitPreview,cropFace,loadPortraitCrop,portraitFace,portraitHue,portraitInitials,portraitPreviewUrl,portraitWindowSize} from './PersonPortrait'

const person:Person={id:'person-1',given_names:'Анна',family_name:'Тестова',aliases:[],birth:null,death:null,notes:'',fields:[],position:{x:0,y:0}}
const face=(id:string,person_id:string,x=.2,y=.2,width=.2,height=.2):FaceRegion=>({id,person_id,x,y,width,height})
const photo=(id:string,faces:FaceRegion[]):ArchiveRecord=>({id,kind:'photo',title:id,description:'',date:null,people:[],asset_hash:'synthetic',original_name:'synthetic.png',links:[],faces,claim_key:'',claim_status:'unverified'})

describe('person portrait face selection',()=>{
 it('selects one valid direct face when it does not overlap another person',()=>{
  const record=photo('photo-1',[face('face-1',person.id),face('face-2','person-2',.7,.7)])
  expect(portraitFace(person.id,[record])).toEqual({record,face:record.faces[0]})
 })

 it.each([
  ['two face regions in one photo',[photo('photo-1',[face('face-1',person.id),face('face-2',person.id,.6,.6)])]],
  ['faces in different photos',[photo('photo-1',[face('face-1',person.id)]),photo('photo-2',[face('face-2',person.id,.6,.6)])]],
 ])('falls back for %s',(_case,records)=>{
  expect(portraitFace(person.id,records as ArchiveRecord[])).toBeNull()
 })

 it('falls back when another person region overlaps',()=>{
  expect(portraitFace(person.id,[photo('photo-1',[face('face-1',person.id),face('face-2','person-2',.3,.3)])])).toBeNull()
 })

 it.each([
  ['out of bounds',face('bad',person.id,.9,.2,.2,.2)],
  ['empty',face('empty',person.id,.2,.2,0,.2)],
 ])('falls back for an %s region',(_case,bad)=>{
  expect(portraitFace(person.id,[photo('photo-1',[bad])])).toBeNull()
 })

 it('returns no portrait when no direct face exists in active photos',()=>{
  expect(portraitFace(person.id,[photo('photo-1',[face('face-2','person-2')])])).toBeNull()
  expect(portraitFace(person.id,[])).toBeNull()
 })

 it('uses initials and a stable UUID-derived fallback color',()=>{
  expect(portraitInitials(person)).toBe('АТ')
  expect(portraitHue(person.id)).toBe(portraitHue(person.id))
  expect(portraitHue(person.id)).not.toBe(portraitHue('person-2'))
 })
})

describe('person portrait crop loading',()=>{
 const candidate=face('face-1',person.id,.25,.2,.2,.3)
 const args={projectId:'project-1',recordId:'photo-1',face:candidate,revision:7,isCurrent:()=>true}
 const dependencies=(overrides:Partial<{fetchPreview:(src:string)=>Promise<Blob>;createObjectURL:(blob:Blob)=>string;revokeObjectURL:(src:string)=>void;loadImage:(src:string)=>Promise<{naturalWidth:number;naturalHeight:number}>;readRevision:(projectId:string)=>Promise<number>}>= {})=>({
  fetchPreview:vi.fn(async()=>new Blob(['synthetic-image-v1'],{type:'image/png'})),
  createObjectURL:vi.fn(()=>'blob:synthetic-v1'),
  revokeObjectURL:vi.fn(),
  loadImage:vi.fn(async()=>({naturalWidth:800,naturalHeight:600})),
  readRevision:vi.fn(async()=>7),
  ...overrides,
 })

 it('uses the same-origin preview and crops normalized coordinates against natural dimensions',async()=>{
  const deps=dependencies({loadImage:vi.fn(async(src:string)=>{expect(src).toBe('blob:synthetic-v1');return {naturalWidth:800,naturalHeight:600}})})
  const loaded=await loadPortraitCrop(args,deps)
  expect(loaded?.crop).toEqual({x:200,y:120,width:160,height:180})
  expect(loaded).toMatchObject({naturalWidth:800,naturalHeight:600})
  expect(loaded?.src).toBe('blob:synthetic-v1')
  expect(deps.fetchPreview).toHaveBeenCalledTimes(1)
  expect(deps.fetchPreview).toHaveBeenCalledWith('/api/v1/projects/project-1/records/photo-1/preview')
  expect(deps.loadImage).toHaveBeenCalledWith('blob:synthetic-v1')
  expect(deps.revokeObjectURL).not.toHaveBeenCalled()
  expect(portraitPreviewUrl('project-1','photo-1')).toBe('/api/v1/projects/project-1/records/photo-1/preview')
 })

 it('maps square and non-square annotations to exact natural-pixel bounds',()=>{
  const square=face('square',person.id,.25,.25,.25,.5)
  const wide=face('wide',person.id,.25,.25,.5,.25)
  expect(cropFace(square,200,100)).toEqual({x:50,y:25,width:50,height:50})
  expect(cropFace(wide,200,100)).toEqual({x:50,y:25,width:100,height:25})
  expect(portraitWindowSize({x:50,y:25,width:50,height:50})).toEqual({widthPercent:100,heightPercent:100})
  expect(portraitWindowSize({x:50,y:25,width:100,height:25})).toEqual({widthPercent:100,heightPercent:25})
  expect(portraitWindowSize({x:50,y:25,width:25,height:50})).toEqual({widthPercent:50,heightPercent:100})
 })

 it('keeps synthetic blue background outside an exact red annotation crop',()=>{
  const width=12,height=8
  const pixels=Array.from({length:height},()=>Array.from({length:width},()=> 'blue'))
  for(let y=2;y<5;y++)for(let x=3;x<9;x++)pixels[y][x]='red'
  const annotated=face('synthetic-red-region',person.id,.25,.25,.5,.375)
  const crop=cropFace(annotated,width,height)!
  expect(crop).toEqual({x:3,y:2,width:6,height:3})
  const sampled=pixels.slice(crop.y,crop.y+crop.height).flatMap(row=>row.slice(crop.x,crop.x+crop.width))
  expect(sampled.every(pixel=>pixel==='red')).toBe(true)
  expect(pixels[1][3]).toBe('blue')
  expect(pixels[2][2]).toBe('blue')
 })

 it('falls back when the preview request fails, including a missing/404 image',async()=>{
  const deps=dependencies({fetchPreview:async()=>{throw new Error('HTTP 404')}})
  await expect(loadPortraitCrop(args,deps)).rejects.toThrow('404')
 })

 it('clears only the matching rendered preview when its image request fails',()=>{
  const current={identity:'project-1:7:person-1:photo-1:face-1',url:'/preview'}
  expect(clearPortraitPreview(current,current.identity)).toBeNull()
  expect(clearPortraitPreview(current,'other-archive')).toBe(current)
 })

 it('falls back when the archive revision changed while the image was loading',async()=>{
  const deps=dependencies({readRevision:async()=>8})
  const loaded=await loadPortraitCrop(args,deps)
  expect(loaded).toBeNull()
  expect(deps.revokeObjectURL).toHaveBeenCalledWith('blob:synthetic-v1')
 })

 it('does not display old preview bytes when the asset revision changes between decode and render',async()=>{
  const oldAsset=new Blob(['synthetic-old-image-bytes'],{type:'image/png'})
  const deps=dependencies({fetchPreview:async()=>oldAsset,readRevision:async()=>8})
  const loaded=await loadPortraitCrop(args,deps)
  expect(deps.createObjectURL).toHaveBeenCalledWith(oldAsset)
  expect(deps.loadImage).toHaveBeenCalledWith('blob:synthetic-v1')
  expect(loaded).toBeNull()
  expect(deps.revokeObjectURL).toHaveBeenCalledWith('blob:synthetic-v1')
 })

 it('does not present an image after the selected archive or revision identity changes during loading',async()=>{
  let current=true
  let resolveImage!:(value:{naturalWidth:number;naturalHeight:number})=>void
  let signalImageStarted!:()=>void
  const imageStarted=new Promise<void>(resolve=>{signalImageStarted=resolve})
  const image=new Promise<{naturalWidth:number;naturalHeight:number}>(resolve=>{resolveImage=resolve})
  const deps=dependencies({loadImage:()=>{signalImageStarted();return image}})
  const pending=loadPortraitCrop({...args,isCurrent:()=>current},deps)
  await imageStarted
  current=false
  resolveImage({naturalWidth:800,naturalHeight:600})
  expect(await pending).toBeNull()
  expect(deps.readRevision).not.toHaveBeenCalled()
  expect(deps.revokeObjectURL).toHaveBeenCalledWith('blob:synthetic-v1')
 })

 it('rechecks the current identity after the latest revision request resolves',async()=>{
  let current=true
  let resolveRevision!:(value:number)=>void
  const revision=new Promise<number>(resolve=>{resolveRevision=resolve})
  const deps=dependencies({readRevision:()=>revision})
  const pending=loadPortraitCrop({...args,isCurrent:()=>current},deps)
  await Promise.resolve()
  current=false
  resolveRevision(7)
  expect(await pending).toBeNull()
  expect(deps.revokeObjectURL).toHaveBeenCalledWith('blob:synthetic-v1')
 })
})
