import {useEffect,useState} from 'react'
import {api} from './api'
import type {Theme} from './api'
import {HelpTip} from './HelpTip'

export function SettingsPanel({theme,onTheme,swapped,onSwap}:{theme:Theme;onTheme:(theme:Theme)=>void;swapped:boolean;onSwap:()=>void}){
 const [roots,setRoots]=useState<string[]>([]),[path,setPath]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[loaded,setLoaded]=useState(false)
 useEffect(()=>{let live=true;void api.mediaRoots().then(v=>{if(live){setRoots(v.roots);setLoaded(true)}}).catch(e=>{if(live)setError(e instanceof Error?e.message:'Не удалось прочитать настройки')});return()=>{live=false}},[])
 async function update(action:'add'|'remove',value:string){
  if(busy||!loaded||!value.trim())return
  setBusy(true);setError('')
  try{const result=await api.changeMediaRoot(action,value.trim());setRoots(result.roots);if(action==='add')setPath('')}
  catch(e){setError(e instanceof Error?e.message:'Не удалось сохранить папку')}
  finally{setBusy(false)}
 }
 return <section className="settings-panel" aria-label="Настройки">
  <h3>Настройки</h3>
  <div className="workspace-preferences">
   <label>Тема<select aria-label="Тема интерфейса" value={theme} onChange={e=>onTheme(e.target.value as Theme)}><option value="system">Системная</option><option value="light">Светлая</option><option value="dark">Тёмная</option></select></label>
   <button type="button" aria-label="Поменять панели местами" aria-pressed={swapped} onClick={onSwap}>↔</button>
  </div>
  <details><summary>Папки поиска медиа</summary>
   <div className="help-row"><strong>Локальные папки</strong><HelpTip label="Папки поиска медиа" text="Укажите полный путь к папке с оригиналами на этом компьютере. Настройки не экспортируются. Поиск точной копии доступен в карточках медиа; хранящиеся в архиве оригиналы не удаляются."/></div>
   <p className="muted">Папки для поиска точной копии в карточке материала. Сканирование выполняется только по явному запросу.</p>
   {roots.map(root=><div className="settings-root" key={root}><span>{root}</span><button type="button" disabled={busy} aria-label={'Убрать папку '+root} onClick={()=>void update('remove',root)}>×</button></div>)}
   <label>Путь к папке<input value={path} disabled={busy||!loaded} onChange={e=>setPath(e.target.value)} placeholder="Полный локальный путь"/></label>
   <button type="button" disabled={busy||!loaded||!path.trim()} onClick={()=>void update('add',path)}>Добавить папку</button>
   {error&&<p role="alert">{error}</p>}
  </details>
  <details><summary>О приложении</summary><p><strong>FamilyTree</strong> · Copyright © 2026 Aleksandr Ziltorian</p><p>Бесплатное приложение с открытым исходным кодом. <a href="https://github.com/ziltorian/Family-Tree" target="_blank" rel="noopener noreferrer">Исходный проект</a> · <a href="https://www.gnu.org/licenses/agpl-3.0.html" target="_blank" rel="noopener noreferrer">GNU AGPL v3.0</a></p></details>
 </section>
}
