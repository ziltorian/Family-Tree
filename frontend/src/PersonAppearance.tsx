import type {CSSProperties} from 'react'
import type {AvatarColor,Person} from './types'
import {personName} from './types'
import {portraitHue,portraitInitials} from './avatarUtils'

const colors:{id:AvatarColor;label:string;background:string;foreground:string}[]=[
 {id:'green',label:'Зелёный',background:'#dcece4',foreground:'#285f50'},
 {id:'blue',label:'Синий',background:'#dceaf3',foreground:'#245775'},
 {id:'purple',label:'Фиолетовый',background:'#e9e0f2',foreground:'#60447a'},
 {id:'orange',label:'Оранжевый',background:'#f6e5d5',foreground:'#75491d'},
 {id:'gray',label:'Серый',background:'#e5e8e8',foreground:'#485358'},
]
export type AvatarStyle=CSSProperties & {'--avatar-bg':string;'--avatar-fg':string}
export function avatarStyle(person:Person):AvatarStyle{
 const color=colors.find(item=>item.id===person.avatar_color)
 return color?{'--avatar-bg':color.background,'--avatar-fg':color.foreground} as AvatarStyle:{'--avatar-bg':`hsl(${portraitHue(person.id)} 34% 42%)`,'--avatar-fg':'#fff'} as AvatarStyle
}
export function PersonAvatar({person,className=''}:{person:Person;className?:string}){
 return <span className={'person-avatar '+className} style={avatarStyle(person)} aria-hidden="true">{portraitInitials(person)}</span>
}
export function AvatarColorPicker({person,busy=false,onChange}:{person:Person;busy?:boolean;onChange:(color:AvatarColor|null)=>Promise<boolean>|boolean}){
 const selected=colors.find(color=>color.id===person.avatar_color)
 return <details className="avatar-color-picker nodrag nopan" style={avatarStyle(person)}>
  <summary aria-label={`Цвет аватара ${personName(person)}: ${selected?.label||'автоматический'}`} title="Цвет аватара">Цвет аватара</summary>
  <div className="avatar-color-options" role="group" aria-label="Выберите цвет аватара">
   {colors.map(color=><button key={color.id} type="button" disabled={busy||person.avatar_color===color.id} aria-label={color.label} aria-pressed={person.avatar_color===color.id} onClick={async e=>{const details=e.currentTarget.closest('details');if(await onChange(color.id))details?.removeAttribute('open')}}><span style={{background:color.background,color:color.foreground}} aria-hidden="true">А</span>{color.label}</button>)}
   <button type="button" disabled={busy||person.avatar_color===null} aria-label="Сбросить цвет аватара" aria-pressed={person.avatar_color===null} onClick={async e=>{const details=e.currentTarget.closest('details');if(await onChange(null))details?.removeAttribute('open')}}><span aria-hidden="true">↺</span>Автоматический</button>
  </div>
 </details>
}
