import type {Position} from './types'
export type ForceLink={a:string;b:string;kind:'partner'|'parent'|'sibling'|'material'|'custom'}
export type ForceSettings={horizontal:number;vertical:number;attraction:number;center?:number;repulsion?:number;partnerAttraction?:number;kinAttraction?:number;linkDistance?:number}
const clamp=(x:number,lo:number,hi:number)=>Math.min(hi,Math.max(lo,Number.isFinite(x)?x:lo))
/** Independent 2-D force projection; edges never change domain semantics. */
export function forceLayout(ids:string[],links:ForceLink[],settings:ForceSettings):Position[]{
 if(ids.length>250)throw new Error('Органическая раскладка поддерживает до 250 видимых узлов.')
 if(!ids.length)return []
 if(ids.length===1)return [{id:ids[0],x:0,y:0}]
 const hx=clamp(settings.horizontal,230,650),hy=clamp(settings.vertical,130,500)
 const center=clamp(settings.center??35,0,100)/100,repel=clamp(settings.repulsion??45,0,100)/100
 const strength=clamp(settings.attraction,10,150)/50,partner=clamp(settings.partnerAttraction??80,0,100)/100,kin=clamp(settings.kinAttraction??55,0,100)/100
 const spacing=clamp(settings.linkDistance??40,0,100)/100
 const index=new Map(ids.map((id,i)=>[id,i]))
 const springs=links.flatMap(l=>{
  const a=index.get(l.a),b=index.get(l.b)
  if(a===undefined||b===undefined||a===b)return []
  // Close partners, then parent/child, siblings and context; custom relations
  // are not interpreted as genealogical facts.
  const weight=l.kind==='partner'?.045+.30*partner:l.kind==='parent'?.025+.12*kin:l.kind==='sibling'?.012+.045*kin:l.kind==='material'?.055:.035
  const rest=(l.kind==='partner'?.78:l.kind==='parent'?1.28:l.kind==='sibling'?1.2:l.kind==='material'?1.12:1.45)*hx*(.8+.65*spacing)
  return [{a,b,weight:weight*strength,rest,kind:l.kind}]
 })
 // Seed connected neighborhoods without any generation rows or grid.
 const adj=ids.map(()=>[] as {i:number;weight:number}[])
 springs.forEach(s=>{adj[s.a].push({i:s.b,weight:s.weight});adj[s.b].push({i:s.a,weight:s.weight})})
 adj.forEach(row=>row.sort((a,b)=>b.weight-a.weight||a.i-b.i))
 const seen=new Set<number>(),order:number[]=[]
 for(let i=0;i<ids.length;i++){
  if(seen.has(i))continue
  const queue=[i];seen.add(i)
  for(let j=0;j<queue.length;j++){const n=queue[j];order.push(n);for(const v of adj[n])if(!seen.has(v.i)){seen.add(v.i);queue.push(v.i)}}
 }
 const points:Position[]=ids.map(id=>({id,x:0,y:0}))
 const golden=Math.PI*(3-Math.sqrt(5))
 order.forEach((i,k)=>{const radius=hx*.65*Math.sqrt(k+1),a=k*golden;points[i].x=Math.cos(a)*radius;points[i].y=Math.sin(a)*radius})
 const collide=(a:Position,b:Position,padding=2)=>{
  const dx=b.x-a.x,dy=b.y-a.y,ox=hx+padding-Math.abs(dx),oy=hy+padding-Math.abs(dy)
  if(ox<=0||oy<=0)return false
  if(ox<oy){const v=ox/2*(dx>=0?1:-1);a.x-=v;b.x+=v}
  else{const v=oy/2*(dy>=0?1:-1);a.y-=v;b.y+=v}
  return true
 }
 for(let tick=0;tick<160;tick++){
  const f=points.map(p=>({x:-p.x*center*.006,y:-p.y*center*.006}))
  for(let i=0;i<points.length;i++)for(let j=i+1;j<points.length;j++){
   const a=points[i],b=points[j],dx=b.x-a.x||.001,dy=b.y-a.y||.001,d=Math.max(1,Math.hypot(dx,dy))
   const v=Math.min(60,(2+repel*36)*hx*hx/(d*d))
   f[i].x-=dx/d*v;f[i].y-=dy/d*v;f[j].x+=dx/d*v;f[j].y+=dy/d*v
  }
  for(const s of springs){
   const a=points[s.a],b=points[s.b],dx=b.x-a.x,dy=b.y-a.y,d=Math.max(1,Math.hypot(dx,dy))
   const v=clamp((d-s.rest)*s.weight,-70,70)
   f[s.a].x+=dx/d*v;f[s.a].y+=dy/d*v;f[s.b].x-=dx/d*v;f[s.b].y-=dy/d*v
  }
  const cooling=.12+.88*(1-tick/160)
  points.forEach((p,i)=>{p.x+=clamp(f[i].x,-55,55)*cooling;p.y+=clamp(f[i].y,-55,55)*cooling})
  for(let i=0;i<points.length;i++)for(let j=i+1;j<points.length;j++)collide(points[i],points[j])
 }
 // Bounded rectangular separation. If crowded forces leave overlaps, move
 // only the colliding item to a nearby free position; deterministic fallback.
 for(let pass=0;pass<18;pass++){
  let changed=false
  for(let i=0;i<points.length;i++)for(let j=i+1;j<points.length;j++)if(collide(points[i],points[j],3))changed=true
  if(!changed)break
 }
 const placed:Position[]=[]
 const free=(x:number,y:number)=>placed.every(p=>Math.abs(x-p.x)>=hx+2||Math.abs(y-p.y)>=hy+2)
 for(const i of order){
  const p=points[i]
  if(!free(p.x,p.y)){
   const x=p.x,y=p.y
   let found=false
   for(let ring=1;ring<=10&&!found;ring++)for(let step=0;step<24;step++){
    const a=step*Math.PI/12,nx=x+ring*hx*.25*Math.cos(a),ny=y+ring*hy*.25*Math.sin(a)
    if(free(nx,ny)){p.x=nx;p.y=ny;found=true;break}
   }
   if(!found)p.x=placed.reduce((max,q)=>Math.max(max,q.x),x)+hx+3
  }
  placed.push(p)
 }
 const minX=Math.min(...points.map(p=>p.x)),minY=Math.min(...points.map(p=>p.y))
 return points.map(p=>({...p,x:Math.round(p.x-minX),y:Math.round(p.y-minY)}))
}
