import {useEffect,useId,useLayoutEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'

/** Contextual help is read-only and separate from the associated action. */
export function HelpTip({label,text}:{label:string;text:string}){
 const id=useId(),anchor=useRef<HTMLButtonElement>(null),bubble=useRef<HTMLDivElement>(null)
 const [hover,setHover]=useState(false),[pinned,setPinned]=useState(false),[focused,setFocused]=useState(false),[dismissed,setDismissed]=useState(false)
 const [position,setPosition]=useState({left:8,top:8})
 const open=!dismissed&&(hover||focused||pinned)
 function close(){setPinned(false);setHover(false);setFocused(false);setDismissed(true)}
 useLayoutEffect(()=>{
  if(!open)return
  function place(){
   const a=anchor.current?.getBoundingClientRect(),b=bubble.current?.getBoundingClientRect()
   if(!a||!b)return
   if(!anchor.current?.getClientRects().length){close();return}
   const left=Math.max(8,Math.min(a.left,window.innerWidth-b.width-8))
   const top=Math.max(8,Math.min(a.bottom+6+b.height<=window.innerHeight-8?a.bottom+6:a.top-b.height-6,window.innerHeight-b.height-8))
   setPosition({left,top})
  }
  place();window.addEventListener('resize',place);window.addEventListener('scroll',place,true)
  return()=>{window.removeEventListener('resize',place);window.removeEventListener('scroll',place,true)}
 },[open])
 useEffect(()=>{
  if(!open)return
  function key(e:KeyboardEvent){if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close()}}
  function outside(e:PointerEvent){if(e.target instanceof Node&&!anchor.current?.contains(e.target)&&!bubble.current?.contains(e.target))close()}
  window.addEventListener('keydown',key,true);window.addEventListener('pointerdown',outside,true)
  return()=>{window.removeEventListener('keydown',key,true);window.removeEventListener('pointerdown',outside,true)}
 },[open])
 return <><button ref={anchor} type="button" className="help-tip-trigger" aria-label={'Подсказка: '+label} aria-expanded={open} aria-describedby={open?id:undefined}
 onPointerEnter={e=>{if(e.pointerType==='mouse'){setDismissed(false);setHover(true)}}} onPointerLeave={()=>setHover(false)}
 onFocus={()=>{setDismissed(false);setFocused(true)}} onBlur={()=>setFocused(false)}
 onClick={e=>{e.stopPropagation();if(pinned)close();else{setDismissed(false);setPinned(true)}}}>і</button>
 {open&&createPortal(<div id={id} ref={bubble} role="tooltip" className="help-tip-popup" style={position}><strong>{label}</strong><p>{text}</p></div>,document.body)}</>
}
