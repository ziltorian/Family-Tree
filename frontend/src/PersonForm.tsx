import {HelpTip} from './HelpTip'
import {useState} from 'react'
import type {DateValue,PersonInput,NamePeriod,LifeStatus,Graph} from './types'
import {emptyPerson} from './types'
import {WikiEditor} from './WikiText'
import {calendarAnchor,calendarBounds,calendarLabel,calendarUnit,dateYearBounds} from './dateSemantics'
import type {CalendarUnit} from './dateSemantics'
import {placeFields,placeFieldRole} from './personPlaces'

function PartialCalendar({value,onChange}:{value:DateValue;onChange:(v:DateValue)=>void}){
 const flexible=['about','before','after'].includes(value.precision)
 const [unit,setUnit]=useState<CalendarUnit>(()=>calendarUnit(value))
 const selected=flexible?unit:value.precision==='month'?'month':'year'
 const anchor=calendarAnchor(value)
 const raw=anchor?(selected==='year'?String(Number(anchor.slice(0,4))):selected==='month'?anchor.slice(0,7):anchor):''
 // A legacy standalone numeric original is an implicit anchor. Permit
 // clearing the control temporarily while typing, but don't save an empty
 // calendar field as though the old numeric testimony had disappeared.
 const [clearedLegacy,setClearedLegacy]=useState(false)
 const legacyFallback=!value.start&&!value.end&&!!anchor
 const displayed=clearedLegacy&&legacyFallback?'':raw
 function changeUnit(next:CalendarUnit){
  setUnit(next)
  setClearedLegacy(false)
  // Never manufacture a month/day when increasing resolution.
  const converted=next==='year'&&anchor?calendarBounds(anchor.slice(0,4),'year'):next==='month'&&anchor&&selected==='day'?calendarBounds(anchor.slice(0,7),'month'):{start:null,end:null}
  onChange({...value,...converted})
 }
 function change(raw:string){setClearedLegacy(raw==='');onChange({...value,...calendarBounds(raw,selected)})}
 return <>
 {flexible&&<label>Формат календарного ориентира<select value={selected} onChange={e=>changeUnit(e.target.value as CalendarUnit)}><option value="year">Только год</option><option value="month">Год и месяц</option><option value="day">День, месяц и год</option></select></label>}
 {selected==='year'?<label>{flexible?'Год (ориентир)':'Год'}<input type="number" min={1} max={9999} step={1} inputMode="numeric" value={displayed} required={legacyFallback} onChange={e=>change(e.target.value)} placeholder="1970"/></label>:selected==='month'?<label>Год и месяц<input type="month" min="0001-01" max="9999-12" value={displayed} required={legacyFallback} onChange={e=>change(e.target.value)}/></label>:<label>Граница для сортировки (необязательно)<input type="date" min="0001-01-01" max="9999-12-31" value={displayed} required={legacyFallback} onChange={e=>change(e.target.value)}/></label>}
 </>
}
export function DateEditor({label,value,onChange}:{label:string;value:DateValue|null;onChange:(v:DateValue|null)=>void}){
 const precision=value?.precision||''
 const set=(patch:Partial<DateValue>)=>onChange({...value!,...patch})
 const partial=['year','month','about','before','after'].includes(precision)
 const summary=calendarLabel(value)
 return <fieldset><legend>{label}</legend><HelpTip label={label+": точность даты"} text="Выберите точность. Для года или месяца не требуется выдумывать день. Исходную формулировку можно сохранить отдельно."/>
 <label>Точность<select value={precision} onChange={e=>{
   const p=e.target.value as DateValue['precision']|''
   if(!p){onChange(null);return}
   let bounds:Pick<DateValue,'start'|'end'>={start:null,end:null}
   if(value&&p!=='unknown'&&value.precision!=='unknown'){
     const anchor=calendarAnchor(value),unit=calendarUnit(value)
     if(anchor&&value.precision!=='range'){
       if(p==='year')bounds=calendarBounds(anchor.slice(0,4),'year')
       else if(p==='month'&&unit!=='year')bounds=calendarBounds(anchor.slice(0,7),'month')
       else if(p==='exact'&&unit==='day')bounds=calendarBounds(anchor,'day')
       else if(['about','before','after'].includes(p))bounds=calendarBounds(unit==='year'?anchor.slice(0,4):unit==='month'?anchor.slice(0,7):anchor,unit)
     }
   }
   onChange({precision:p,original_text:value?.original_text||'',...bounds})
 }}>
 <option value="">Не указана</option><option value="exact">Точная</option><option value="year">Год</option><option value="month">Месяц</option><option value="about">Приблизительно</option><option value="range">Диапазон</option><option value="before">До</option><option value="after">После</option><option value="unknown">Неизвестна</option>
 </select></label>
 {value&&partial&&<PartialCalendar key={precision} value={value} onChange={onChange}/>}
 {value&&<label>Исходная запись<input maxLength={300} value={value.original_text} required={partial&&!calendarAnchor(value)} pattern={partial&&!calendarAnchor(value)?'.*\\S.*':undefined} onChange={e=>set({original_text:e.target.value})} placeholder="Например, бабушка говорила, что около 1970 года"/></label>}
 {value&&<p className="muted">Исходная запись сохраняет календарную формулировку. Числовой ориентир — по григорианскому календарю. Не требуется выдумывать день или месяц. {precision==='about'?'Приблизительная дата не считается точной.':''}</p>}
 {value&&(precision==='exact'||precision==='range')&&<label>{precision==='range'?'Начало':'Дата'}<input type="date" min="0001-01-01" max="9999-12-31" required value={value.start||''} onChange={e=>set({start:e.target.value||null})}/></label>}
 {value&&precision==='range'&&<label>Конец<input type="date" min={value.start||'0001-01-01'} max="9999-12-31" required value={value.end||''} onChange={e=>set({end:e.target.value||null})}/></label>}
 {value&&summary&&<small className="muted">Календарный ориентир: {summary}</small>}
 {value&&partial&&!summary&&<small className="muted">Без числового ориентира запись останется текстовой, если это не отдельный год или месяц в старом формате.</small>}
 </fieldset>
}
export function PersonForm({initial,onSave,onCancel,busy,graph}:{graph?:Graph;initial?:PersonInput;onSave:(p:PersonInput)=>Promise<boolean>;onCancel:()=>void;busy:boolean}){
  const [data,setData]=useState<PersonInput>(()=>initial?{
    display_label:initial.display_label||'',given_names:initial.given_names,family_name:initial.family_name,patronymic:initial.patronymic||'',birth_family_name:initial.birth_family_name||'',name_history:structuredClone(initial.name_history||[]),life_status:initial.life_status||'unknown',aliases:[...initial.aliases],
    birth:initial.birth,death:initial.death,notes:initial.notes,fields:initial.fields.map(f=>({...f}))
  }:emptyPerson())
  const [aliases,setAliases]=useState(data.aliases.join('; '))
  const set=<K extends keyof PersonInput>(k:K,v:PersonInput[K])=>setData(d=>({...d,[k]:v}))
  const history=data.name_history||[]
 const [birthEarliest]=dateYearBounds(data.birth),[,deathLatest]=dateYearBounds(data.death)
 const reversedLife=birthEarliest!==null&&deathLatest!==null&&deathLatest<birthEarliest||data.birth?.precision==='exact'&&data.death?.precision==='exact'&&!!data.birth.start&&!!data.death.start&&data.death.start<data.birth.start
  const fieldIndexes=new Map<number,number>()
  data.fields.forEach((f,i)=>{const role=placeFieldRole(f.label);if(role!==-1&&!fieldIndexes.has(role))fieldIndexes.set(role,i)})
  function editPlace(role:number,text:string){
    const index=fieldIndexes.get(role)
    set('fields',index===undefined?[...data.fields,{label:placeFields[role],kind:'text',value:text}]:data.fields.map((f,i)=>i===index?{...f,value:text}:f))
  }
  function editHistory(i:number,patch:Partial<NamePeriod>){set('name_history',history.map((n,j)=>i===j?{...n,...patch}:n))}
  return <form className="person-form" onSubmit={async e=>{
    e.preventDefault()
    if(busy)return
    if(await onSave({...data,fields:data.fields.filter((f,i)=>!Array.from(fieldIndexes.values()).includes(i)||f.value.trim()),aliases:aliases.split(';').map(a=>a.trim()).filter(Boolean)}))onCancel()
  }}><fieldset className="form-lock" disabled={busy}>
    <label>Временная метка (если имя неизвестно)<input maxLength={300} value={data.display_label||''} placeholder="Например, неизвестный гость свадьбы" onChange={e=>set('display_label',e.target.value)}/></label>
    <label>Имя<input autoFocus value={data.given_names} maxLength={300} onChange={e=>set('given_names',e.target.value)}/></label>
    <label>Отчество<input value={data.patronymic||''} maxLength={300} onChange={e=>set('patronymic',e.target.value)}/></label>
    <label>Фамилия<input value={data.family_name} maxLength={300} onChange={e=>set('family_name',e.target.value)}/></label>
    <label>Фамилия при рождении / девичья<input value={data.birth_family_name||''} maxLength={300} onChange={e=>set('birth_family_name',e.target.value)}/></label>
    <details><summary>История ФИО ({history.length})</summary><p className="muted">Текущие ФИО указаны выше. Добавьте прежние варианты и периоды вручную.</p>
    {history.map((n,i)=><fieldset key={i}><legend>Вариант {i+1}</legend>
      <label>Имя (вариант)<input value={n.given_names} maxLength={300} onChange={e=>editHistory(i,{given_names:e.target.value})}/></label>
      <label>Отчество (вариант)<input value={n.patronymic} maxLength={300} onChange={e=>editHistory(i,{patronymic:e.target.value})}/></label>
      <label>Фамилия (вариант)<input value={n.family_name} maxLength={300} onChange={e=>editHistory(i,{family_name:e.target.value})}/></label>
      <label>Причина<select value={n.reason} onChange={e=>editHistory(i,{reason:e.target.value as NamePeriod['reason']})}><option value="birth">При рождении</option><option value="marriage">Брак</option><option value="legal">Юридическое изменение</option><option value="preferred">Предпочитаемое имя</option><option value="other">Другая / неизвестна</option></select></label>
      <DateEditor label="Действует с" value={n.start} onChange={start=>editHistory(i,{start})}/><DateEditor label="Действует до" value={n.end} onChange={end=>editHistory(i,{end})}/>
      <button type="button" onClick={()=>set('name_history',history.filter((_,j)=>i!==j))}>Убрать вариант</button>
    </fieldset>)}
    <button type="button" disabled={history.length>=100} onClick={()=>set('name_history',[...history,{given_names:data.given_names,patronymic:data.patronymic||'',family_name:data.family_name,reason:'other',start:null,end:null}])}>+ Вариант ФИО</button></details>
    <label>Другие имена (через ;)<input value={aliases} onChange={e=>setAliases(e.target.value)}/></label>
    <DateEditor label="Рождение" value={data.birth} onChange={v=>set('birth',v)}/>
    <label>Жизненный статус<select value={data.life_status||'unknown'} onChange={e=>set('life_status',e.target.value as LifeStatus)}><option value="unknown">Неизвестно</option><option value="alive">Живой</option><option value="deceased">Умер</option></select></label>
    {data.life_status==='alive'&&data.death&&<p role="alert">Указана дата смерти. Удалите её или измените статус.</p>}
    {(data.life_status!=='alive'||data.death)&&<DateEditor label="Смерть" value={data.death} onChange={v=>set('death',v)}/>}
    {reversedLife&&<p role="alert">Проверьте даты: смерть раньше рождения. Если источники противоречат друг другу, сохраните исходные свидетельства и уточните даты.</p>}
    {data.life_status==='alive'&&!data.death&&<p className="muted">Живой · дата смерти не требуется</p>}
    <fieldset><legend>Места жизни</legend>
      {placeFields.map((label,i)=><label key={label}>{label}<input value={data.fields[fieldIndexes.get(i)??-1]?.value||''} maxLength={20000} onChange={e=>editPlace(i,e.target.value)}/></label>)}
    </fieldset>
    {graph?<WikiEditor graph={graph} label="Заметки" value={data.notes} disabled={busy} onChange={v=>set('notes',v)}/>:<label>Заметки<textarea rows={4} value={data.notes} maxLength={100000} onChange={e=>set('notes',e.target.value)}/></label>}
    <h3>Дополнительные поля</h3>
    {data.fields.map((f,i)=>Array.from(fieldIndexes.values()).includes(i)?null:<fieldset key={i}>
      <label>Название<input required maxLength={200} value={f.label} onChange={e=>set('fields',data.fields.map((x,j)=>j===i?{...x,label:e.target.value}:x))}/></label>
      <label>Значение<textarea rows={2} value={f.value} onChange={e=>set('fields',data.fields.map((x,j)=>j===i?{...x,value:e.target.value}:x))}/></label>
      <button type="button" onClick={()=>set('fields',data.fields.filter((_,j)=>i!==j))}>Убрать поле</button>
    </fieldset>)}
    <button type="button" disabled={data.fields.length>=200} onClick={()=>set('fields',[...data.fields,{label:'',kind:'text',value:''}])}>+ Поле</button>
    <div className="actions"><button className="primary" disabled={busy} type="submit">Сохранить</button><button disabled={busy} type="button" onClick={onCancel}>Отмена</button></div>
  </fieldset></form>
}
