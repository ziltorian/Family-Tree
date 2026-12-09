import {HelpTip} from './HelpTip'
import {useEffect,useRef,useState} from 'react'
import type {Graph,Position} from './types'
import {autoGraphLayout} from './layout'
import type {LayoutOptions} from './layout'
export function LayoutPreview({graph,showRecords,busy,onApply,onCancel,onPreview}:{graph:Graph;showRecords:boolean;busy:boolean;onApply:(positions:Position[])=>Promise<boolean>;onCancel:()=>void;onPreview:(positions:Position[])=>void}){
 const [options,setOptions]=useState<LayoutOptions>({mode:'generations',horizontal:300,vertical:180,attraction:50})
 const [expanded,setExpanded]=useState(true)
 const [positions,setPositions]=useState(()=>autoGraphLayout(graph,showRecords,options))
 const [pending,setPending]=useState(false)
 const timer=useRef<ReturnType<typeof setTimeout>|null>(null)
 useEffect(()=>()=>{if(timer.current!==null)clearTimeout(timer.current)},[])
 function change(patch:Partial<LayoutOptions>){
  const next={...options,...patch};setOptions(next);if(timer.current!==null)clearTimeout(timer.current)
  if(next.mode==='generations'){const result=autoGraphLayout(graph,showRecords,next);setPositions(result);onPreview(result);setPending(false);timer.current=null;return}
  setPending(true);timer.current=setTimeout(()=>{const result=autoGraphLayout(graph,showRecords,next);setPositions(result);onPreview(result);setPending(false);timer.current=null},90)
 }
 return <section className="layout-preview">
 <div className="floating-window-heading"><h2>Авторазмещение</h2><HelpTip label="Алгоритмы раскладки" text="Поколения выстраивают родственные уровни; органический режим сближает связанные карточки. Примените только подходящий предпросмотр."/><button type="button" aria-expanded={expanded} aria-controls="layout-settings" aria-label={expanded?'Свернуть авторазмещение':'Развернуть авторазмещение'} onClick={()=>setExpanded(v=>!v)}>{expanded?'−':'+'}</button></div>
 <div className="layout-settings" id="layout-settings" hidden={!expanded}><p className="muted">Предпросмотр не записывается. Применение изменит только активную раскладку; доступен Undo.</p>
 <label>Алгоритм<select disabled={busy} value={options.mode} onChange={e=>change({mode:e.target.value as LayoutOptions['mode']})}><option value="generations">По поколениям</option><option value="organic" disabled={graph.people.length+(showRecords?graph.records.length:0)>250}>Органический (до 250)</option></select></label>
 <label>{options.mode==='organic'?'Горизонтальный интервал':'Расстояние по горизонтали'}: {options.horizontal}<input type="range" min="230" max="650" step="10" value={options.horizontal} disabled={busy} onChange={e=>change({horizontal:Number(e.target.value)})}/></label>
 <label>{options.mode==='organic'?'Вертикальный интервал':'Расстояние по вертикали'}: {options.vertical}<input type="range" min="130" max="500" step="10" value={options.vertical} disabled={busy} onChange={e=>change({vertical:Number(e.target.value)})}/></label>
 {options.mode==='organic'&&<><label>Притяжение связей: {options.attraction}<input type="range" min="10" max="150" value={options.attraction} disabled={busy} onChange={e=>change({attraction:Number(e.target.value)})}/></label>{([
  ['center','Притяжение к центру',35],['repulsion','Отталкивание карточек',45],['partnerAttraction','Притяжение партнёров',80],['kinAttraction','Притяжение родственников',55],['linkDistance','Длина связей',40]
 ] as const).map(([key,label,initial])=><label key={key}>{label}: {options[key]??initial}<input aria-label={label} type="range" min="0" max="100" value={options[key]??initial} disabled={busy} onChange={e=>change({[key]:Number(e.target.value)})}/></label>)}<button type="button" disabled={busy} onClick={()=>change({horizontal:300,vertical:180,attraction:50,center:35,repulsion:45,partnerAttraction:80,kinAttraction:55,linkDistance:40})}>Сбросить силы</button></>}
 <div className="actions"><button className="primary" disabled={busy||pending} onClick={()=>void onApply(positions)}>{pending?'Расчёт…':'Применить'}</button><button disabled={busy} onClick={onCancel}>Отмена</button></div></div></section>
}
