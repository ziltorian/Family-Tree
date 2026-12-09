import {createContext,useContext,useLayoutEffect,useRef} from 'react'
import type {KeyboardEvent,MouseEvent as ReactMouseEvent} from 'react'

export type CanvasAction={label:string;run:()=>void;disabled?:boolean}
export type MenuRequest={x:number;y:number;title:string;actions:CanvasAction[];origin?:HTMLElement}
export const CanvasMenuContext=createContext<(request:MenuRequest)=>void>(()=>{})
export const useCanvasMenu=()=>useContext(CanvasMenuContext)

export function canvasMenuPoint(event:ReactMouseEvent|MouseEvent) {
 const origin=event.target instanceof Element?event.target.closest<HTMLElement>('.react-flow__node,.react-flow__edge'):null
 return {x:event.clientX,y:event.clientY,origin:origin||undefined}
}

export function canvasKeyboardPoint(event:KeyboardEvent){
 if(event.key!=='ContextMenu'&&!(event.shiftKey&&event.key==='F10'))return null
 event.preventDefault()
 const origin=event.target as HTMLElement
 const box=origin.getBoundingClientRect()
 return {x:box.left+box.width/2,y:box.top+box.height/2,origin}
}

export function CanvasMenu({request,close}:{request:MenuRequest;close:(restore:boolean)=>void}){
 const menu=useRef<HTMLDivElement>(null)
 const closeRef=useRef(close)
 closeRef.current=close
 useLayoutEffect(()=>{
  const element=menu.current!
  function position(){
   element.style.left=Math.max(8,Math.min(request.x,window.innerWidth-element.offsetWidth-8))+'px'
   element.style.top=Math.max(8,Math.min(request.y,window.innerHeight-element.offsetHeight-8))+'px'
  }
  function dismiss(event:Event){if(!element.contains(event.target as Node))closeRef.current(false)}
  position()
  element.querySelector<HTMLElement>('button:not(:disabled)')?.focus({preventScroll:true})
  window.addEventListener('resize',position)
  document.addEventListener('pointerdown',dismiss)
  document.addEventListener('wheel',dismiss,{passive:true})
  return ()=>{window.removeEventListener('resize',position);document.removeEventListener('pointerdown',dismiss);document.removeEventListener('wheel',dismiss)}
 },[request])
 return <div ref={menu} className="canvas-menu" role="menu" aria-label={request.title} onContextMenu={e=>e.preventDefault()} onKeyDown={event=>{
  if(event.key==='Escape'){event.preventDefault();close(true);return}
  if(event.key==='Tab'){close(true);return}
  if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return
  event.preventDefault()
  const buttons=Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
  const i=buttons.indexOf(document.activeElement as HTMLButtonElement)
  const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:(i+(event.key==='ArrowUp'?-1:1)+buttons.length)%buttons.length
  buttons[next]?.focus()
 }}>
  <span className="canvas-menu-title" aria-hidden="true">{request.title}</span>
  {request.actions.map(action=><button type="button" role="menuitem" key={action.label} disabled={action.disabled} onClick={()=>{close(true);action.run()}}>{action.label}</button>)}
 </div>
}
