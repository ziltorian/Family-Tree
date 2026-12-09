import type {Graph} from './types'
import {personName,dateLabel} from './types'
import {focusedIds} from './layout'

// Render committed layout, independent from screen DPI and DOM overlays.
export function renderGraph(graph:Graph,focus:string|null,hideNames:boolean):HTMLCanvasElement{
  const visible=focus?focusedIds(focus,graph.relationships):new Set(graph.people.map(p=>p.id))
  const people=graph.people.filter(p=>visible.has(p.id))
  if(!people.length)throw new Error('Нет людей для экспорта')
  const w=205,h=78,pad=42
  const minX=Math.min(...people.map(p=>p.position.x)),minY=Math.min(...people.map(p=>p.position.y))
  const width=Math.max(...people.map(p=>p.position.x))+w-minX+pad*2
  const height=Math.max(...people.map(p=>p.position.y))+h-minY+pad*2
  const scale=Math.min(2,8192/width,8192/height,Math.sqrt(24_000_000/(width*height)))
  if(scale<0.05)throw new Error('Слишком большая область. Выберите меньшую ветвь.')
  const canvas=document.createElement('canvas')
  canvas.width=Math.ceil(width*scale);canvas.height=Math.ceil(height*scale)
  const ctx=canvas.getContext('2d')
  if(!ctx)throw new Error('Canvas недоступен')
  ctx.scale(scale,scale)
  ctx.fillStyle='#f0f2ed';ctx.fillRect(0,0,width,height)
  ctx.translate(pad-minX,pad-minY)
  const map=new Map(people.map(p=>[p.id,p]))
  for(const r of graph.relationships){
    const a=map.get(r.from_id),b=map.get(r.to_id)
    if(!a||!b)continue
    const x1=a.position.x+w/2,y1=a.position.y+h,x2=b.position.x+w/2,y2=b.position.y
    ctx.beginPath();ctx.moveTo(x1,y1);ctx.bezierCurveTo(x1,(y1+y2)/2,x2,(y1+y2)/2,x2,y2)
    ctx.strokeStyle=r.kind==='partner'?'#b9829a':'#769b92';ctx.lineWidth=2
    ctx.setLineDash(r.kind==='partner'?[6,4]:[]);ctx.stroke()
  }
  ctx.setLineDash([])
  for(const [i,p] of people.entries()){
    const {x,y}=p.position
    ctx.beginPath();ctx.roundRect(x,y,w,h,10);ctx.fillStyle='#ffffff';ctx.fill();ctx.strokeStyle='#bdc9bf';ctx.lineWidth=1;ctx.stroke()
    ctx.fillStyle='#24332d';ctx.font='bold 14px system-ui'
    ctx.save();ctx.beginPath();ctx.rect(x+9,y+6,w-18,h-12);ctx.clip()
    ctx.fillText(hideNames?'Человек '+(i+1):personName(p),x+10,y+30,w-20)
    ctx.font='12px system-ui';ctx.fillStyle='#68736c'
    if(!hideNames)ctx.fillText([dateLabel(p.birth),dateLabel(p.death)].filter(Boolean).join(' — '),x+10,y+53,w-20)
    ctx.restore()
  }
  return canvas
}
export async function exportGraph(graph:Graph,focus:string|null,hideNames:boolean){
  const canvas=renderGraph(graph,focus,hideNames)
  const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('Не удалось создать PNG')),'image/png'))
  const url=URL.createObjectURL(blob),link=document.createElement('a')
  link.href=url;link.download='familytree.png';link.click()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
}

export async function printGraph(graph:Graph,focus:string|null,hideNames:boolean){
  const canvas=renderGraph(graph,focus,hideNames)
  const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('Не удалось подготовить печать')),'image/png'))
  const url=URL.createObjectURL(blob)
  const frame=document.createElement('iframe')
  frame.title='FamilyTree — печать'
  frame.style.position='fixed';frame.style.width='1px';frame.style.height='1px';frame.style.left='-10000px'
  document.body.append(frame)
  const cleanup=()=>{URL.revokeObjectURL(url);frame.remove()}
  try{
    const doc=frame.contentDocument
    const win=frame.contentWindow
    if(!doc||!win)throw new Error('Окно печати недоступно')
    doc.title='FamilyTree'
    const style=doc.createElement('style')
    style.textContent='@page{size:landscape;margin:12mm}body{font:14px system-ui;color:#24332d;margin:0}h1{font-size:18px;margin:0 0 8px}img{display:block;width:100%;height:auto;max-height:170mm;object-fit:contain;object-position:top left}p{font-size:10px;color:#68736c}'
    doc.head.append(style)
    const title=doc.createElement('h1');title.textContent=hideNames?'Семейное дерево':graph.name
    const img=doc.createElement('img');img.alt='Генеалогический граф'
    const caption=doc.createElement('p');caption.textContent=hideNames?'Имена и даты скрыты. Структура родства сохранена.':'FamilyTree · Локальный семейный архив'
    doc.body.append(title,img,caption)
    await new Promise<void>((resolve,reject)=>{img.onload=()=>resolve();img.onerror=()=>reject(new Error('Не удалось загрузить изображение'));img.src=url})
    win.addEventListener('afterprint',cleanup,{once:true})
    win.focus()
    win.print()
    // Fallback for webviews that omit afterprint; keep the frame during the print dialog.
    setTimeout(cleanup,120000)
  }catch(e){cleanup();throw e}
}
