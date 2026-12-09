import {useState} from 'react'
import type {GeoPoint} from './types'
export function GeoEditor({value,onChange,disabled}:{value:GeoPoint|null;onChange:(v:GeoPoint|null)=>void;disabled:boolean}){
 const [lat,setLat]=useState(value?String(value.latitude):'')
 const [lon,setLon]=useState(value?String(value.longitude):'')
 const [precision,setPrecision]=useState<GeoPoint['precision']>(value?.precision||'approximate')
 const [source,setSource]=useState(value?.source||'')
 const valid=lat.trim()!==''&&lon.trim()!==''&&Number.isFinite(Number(lat))&&Number.isFinite(Number(lon))&&Math.abs(Number(lat))<=90&&Math.abs(Number(lon))<=180
 function update(a:string,b:string,p:GeoPoint['precision'],src:string){
  const ok=a.trim()!==''&&b.trim()!==''&&Number.isFinite(Number(a))&&Number.isFinite(Number(b))&&Math.abs(Number(a))<=90&&Math.abs(Number(b))<=180
  if(ok)onChange({latitude:Number(a),longitude:Number(b),precision:p,source:src})
  else onChange(null)
 }
 return <fieldset disabled={disabled}><legend>Географические координаты (необязательно)</legend><p className="muted">Введите только известные координаты. Никаких автоматических запросов к картам. Для живых людей избегайте точных домашних адресов.</p>
 <label>Широта<input type="number" step="any" min="-90" max="90" value={lat} required={!!lon.trim()} onChange={e=>{setLat(e.target.value);update(e.target.value,lon,precision,source)}}/></label>
 <label>Долгота<input type="number" step="any" min="-180" max="180" value={lon} required={!!lat.trim()} onChange={e=>{setLon(e.target.value);update(lat,e.target.value,precision,source)}}/></label>
 <label>Точность<select value={precision} onChange={e=>{const p=e.target.value as GeoPoint['precision'];setPrecision(p);update(lat,lon,p,source)}}><option value="approximate">Приблизительно</option><option value="recorded">Записанные координаты</option></select></label>
 <label>Откуда известны координаты<textarea maxLength={2000} value={source} onChange={e=>{setSource(e.target.value);update(lat,lon,precision,e.target.value)}}/></label>
 {(lat||lon)&&!valid&&<p role="alert">Укажите обе координаты в допустимых пределах.</p>}
 <button type="button" onClick={()=>{setLat('');setLon('');setSource('');onChange(null)}}>Убрать координаты</button></fieldset>
}
