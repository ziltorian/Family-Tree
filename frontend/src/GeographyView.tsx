import {useEffect,useMemo,useState} from 'react'
import type {Graph} from './types'
import {personName,dateLabel} from './types'
import {placeVisits,visitsAtYear,geoPosition} from './geography'
export function GeographyView({graph,selected,busy,onExplore}:{graph:Graph;selected:string|null;busy:boolean;onExplore:(id:string)=>void}){
 const [person,setPerson]=useState(selected||'')
 const [year,setYear]=useState('')
 const [unknown,setUnknown]=useState(true)
 const [focus,setFocus]=useState('')
 useEffect(()=>{setPerson(selected||'');setFocus('')},[selected])
 const visits=useMemo(()=>placeVisits(graph,person||null),[graph,person])
 const validYear=!year||(/^\d{1,4}$/.test(year)&&Number(year)>=1&&Number(year)<=9999)
 const shown=visitsAtYear(visits,year&&validYear?Number(year):null,unknown)
 const places=[...new Map(shown.map(v=>[v.place.id,v.place])).values()]
 const points=places.filter(p=>p.geo)
 const [zoom,setZoom]=useState(false)
 const coordinates=points.map(p=>geoPosition(p.geo!.latitude,p.geo!.longitude))
 const xs=coordinates.map(p=>p.x),ys=coordinates.map(p=>p.y)
 const minX=xs.length?Math.max(0,Math.min(...xs)-15):0,maxX=xs.length?Math.min(720,Math.max(...xs)+15):720
 const minY=ys.length?Math.max(0,Math.min(...ys)-15):0,maxY=ys.length?Math.min(360,Math.max(...ys)+15):360
 const box=zoom&&points.length?[minX,minY,Math.max(30,maxX-minX),Math.max(30,maxY-minY)].join(' '):'0 0 720 360'
 const current=points.find(p=>p.id===focus)
 return <section className="geo-view"><h3>География семьи</h3><p className="muted">Локальная координатная схема без картографической подложки. Точки — записанные места; связи с материалом не доказывают присутствие человека. Координаты не передаются внешним сервисам.</p><div className="kg-filter-grid"><label>Человек<select value={person} onChange={e=>{setPerson(e.target.value);setFocus('')}}><option value="">Вся семья</option>{graph.people.map(p=><option key={p.id} value={p.id}>{personName(p)}</option>)}</select></label><label>Записи не позднее года<input type="number" min="1" max="9999" value={year} onChange={e=>setYear(e.target.value)}/></label><label className="inline-check"><input type="checkbox" checked={unknown} onChange={e=>setUnknown(e.target.checked)}/>Включить неопределённые даты</label></div>{!validYear&&<p role="alert">Введите год от 1 до 9999.</p>}
 <button onClick={()=>setZoom(v=>!v)} disabled={!points.length}>{zoom?'Весь мир':'Приблизить места'}</button>
 <svg className="geo-grid" viewBox={box} role="img" aria-label="Координатная схема семейных мест">
 <rect width="720" height="360" fill="var(--paper)" stroke="var(--line)"/>
 {Array.from({length:13},(_,i)=><path key={'x'+i} d={'M'+i*60+' 0 V360'} stroke="var(--line)" strokeWidth=".7"/>)}
 {Array.from({length:7},(_,i)=><path key={'y'+i} d={'M0 '+i*60+' H720'} stroke="var(--line)" strokeWidth=".7"/>)}
 <path d="M360 0 V360 M0 180 H720" stroke="var(--muted)" strokeWidth="1" fill="none"/>
 {points.map(p=>{const {x,y}=geoPosition(p.geo!.latitude,p.geo!.longitude);return <g key={p.id} role="button" tabIndex={0} aria-label={p.title} onClick={()=>setFocus(p.id)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setFocus(p.id)}}}><circle cx={x} cy={y} r={zoom?Math.max(1,(maxX-minX)/120):4.5} fill={focus===p.id?'#d98c30':'#529786'} stroke={p.geo!.precision==='approximate'?'#b87e42':'#fff'} strokeWidth="1"><title>{p.title}</title></circle></g>})}
 </svg>
 <small>{points.length} мест с координатами · {places.length-points.length} без координат · {shown.length} связей/записей</small>
 {current&&<article className="record-card"><h3>{current.title}</h3><p>{current.geo?.latitude}, {current.geo?.longitude} · {current.geo?.precision==='approximate'?'приблизительно':'записано'}</p><p>{current.geo?.source}</p><button disabled={busy} onClick={()=>onExplore('r:'+current.id)}>Сеть знаний места</button></article>}
 <div className="geo-visits">{places.map(p=><article className="record-card" key={p.id}><h3>{p.title}</h3><small>{p.geo?'Координаты записаны':'Координаты отсутствуют'}</small>{shown.filter(v=>v.place.id===p.id).map(v=><p key={v.id}>{dateLabel(v.date)||'Дата неизвестна'} · {v.label}{v.record&&<button disabled={busy} onClick={()=>onExplore('r:'+v.record!.id)}>Открыть событие</button>}</p>)}<button disabled={busy} onClick={()=>onExplore('r:'+p.id)}>Исследовать место</button>{p.geo&&<button onClick={()=>setFocus(p.id)}>Показать точку</button>}</article>)}</div>
 {!places.length&&<p>Добавьте карточку места и свяжите её с человеком или событием.</p>}</section>
}
