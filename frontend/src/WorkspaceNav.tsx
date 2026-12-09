import type {ReactNode} from 'react'
export type ViewKind='graph'|'tree'|'list'|'records'|'timeline'|'inbox'|'research'|'knowledge'|'museum'
export const viewNames:Record<ViewKind,string>={graph:'Свободный граф',tree:'Дерево поколений',list:'Список',records:'Материалы',timeline:'Хронология',inbox:'ИИ-находки',research:'Исследование',knowledge:'Сеть знаний',museum:'Семейный музей'}
const icons:Record<ViewKind,ReactNode>={
 graph:<><circle cx="5" cy="6" r="2"/><circle cx="19" cy="7" r="2"/><circle cx="12" cy="18" r="3"/><path d="M7 7l3.5 8M17 8l-3.5 7M7 6h10"/></>,
 tree:<><rect x="9" y="3" width="6" height="5" rx="1"/><rect x="2" y="16" width="6" height="5" rx="1"/><rect x="16" y="16" width="6" height="5" rx="1"/><path d="M12 8v4H5v4M12 12h7v4"/></>,
 list:<><path d="M8 5h13M8 12h13M8 19h13"/><circle cx="3" cy="5" r="1"/><circle cx="3" cy="12" r="1"/><circle cx="3" cy="19" r="1"/></>,
 records:<><rect x="3" y="5" width="18" height="15" rx="2"/><path d="M3 9h18m-13 6 3-3 3 3 2-2 4 4"/></>,
 timeline:<><path d="M6 3v18M10 6h10M10 12h7M10 18h10"/><circle cx="6" cy="6" r="2"/><circle cx="6" cy="12" r="2"/><circle cx="6" cy="18" r="2"/></>,
 inbox:<><path d="M3 12l3-8h12l3 8v8H3zM3 12h5l2 4h4l2-4h5"/><path d="M12 6v5m-2-2 2 2 2-2"/></>,
 research:<><circle cx="10" cy="10" r="6"/><path d="M14.5 14.5 21 21M7 10h6M10 7v6"/></>,
 knowledge:<><circle cx="12" cy="12" r="3"/><circle cx="4" cy="4" r="2"/><circle cx="20" cy="4" r="2"/><circle cx="4" cy="20" r="2"/><circle cx="20" cy="20" r="2"/><path d="m6 6 4 4m4 4 4 4m0-12-4 4m-4 4-4 4"/></>,
 museum:<><path d="M3 8 12 3l9 5M4 9h16M6 10v9m6-9v9m6-9v9M3 21h18"/></>
}
export function ViewIcon({view}:{view:ViewKind}){return <svg className="ui-icon" viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{icons[view]}</svg>}
const groups:{label:string;views:ViewKind[]}[]=[{label:'Пространство',views:['graph','knowledge','tree']},{label:'Библиотека',views:['list','records','timeline','museum']},{label:'Исследования',views:['research','inbox']}]
export function WorkspaceNav({view,busy,onView}:{view:ViewKind;busy:boolean;onView:(v:ViewKind)=>void}){
 return <nav className="workspace-nav" aria-label="Режимы архива">{groups.map(g=><section key={g.label}><h3>{g.label}</h3>{g.views.map(v=><button type="button" key={v} disabled={busy} aria-current={view===v?'page':undefined} className={view===v?'active':''} onClick={()=>onView(v)}><ViewIcon view={v}/><span>{viewNames[v]}</span></button>)}</section>)}</nav>
}
