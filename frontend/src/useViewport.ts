import {useEffect,useState} from 'react'
import {api} from './api'
import type {SavedViewport,ViewKind} from './api'

// Serialize writes even across canvas unmounts. A return to the same focus
// must read after the last queued pan, not overwrite it with an older value.
const pending=new Map<string,Promise<unknown>>()
const keyOf=(id:string,view:ViewKind,layout:string|null,focus:string|null)=>JSON.stringify([id,view,layout,focus])
export function useSavedViewport(id:string,view:ViewKind,layout:string|null,focus:string|null){
 const key=keyOf(id,view,layout,focus)
 const [value,setValue]=useState<{key:string;viewport:SavedViewport|null}|null>(null)
 useEffect(()=>{
   let live=true
   async function read(){
     await pending.get(key)
     if(!live)return
     let v=await api.viewport(id,view,layout,focus)
     if(!v&&view==='graph'){
       await pending.get(keyOf(id,'archive',layout,focus))
       if(!live)return
       v=await api.viewport(id,'archive',layout,focus)
     }
     if(live)setValue({key,viewport:v})
   }
   void read().catch(()=>{if(live)setValue({key,viewport:null})})
   return ()=>{live=false}
 },[id,view,layout,focus,key])
 function save(v:SavedViewport){
   const next=(pending.get(key)||Promise.resolve()).catch(()=>{}).then(()=>api.saveViewport(id,view,layout,focus,v)).catch(()=>{})
   pending.set(key,next)
   void next.then(()=>{if(pending.get(key)===next)pending.delete(key)})
 }
 return {ready:value?.key===key,viewport:value?.key===key?value.viewport:null,save}
}
