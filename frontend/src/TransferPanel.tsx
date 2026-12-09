import {HelpTip} from './HelpTip'
import {useEffect,useState} from 'react'
import {api} from './api'
import type {ArchiveImportReport,MediaInventory} from './api'
import type {Project} from './types'

type Props={onWorking:(v:boolean)=>void;project:Project|null;busy:boolean;onOpen:(id:string)=>Promise<void>}
export function TransferPanel({project,busy,onOpen,onWorking}:Props){
  const [gedExport,setGedExport]=useState<Awaited<ReturnType<typeof api.gedcomReport>>|null>(null)
  const [hideGedNames,setHideGedNames]=useState(true)
  const [file,setFile]=useState<File|null>(null)
  const [report,setReport]=useState<ArchiveImportReport|null>(null)
  const [name,setName]=useState('')
  const [backups,setBackups]=useState<{filename:string;size:number}[]>([])
  const [backup,setBackup]=useState('')
  const [message,setMessage]=useState('')
  const [working,setWorking]=useState(false)
  const [media,setMedia]=useState<MediaInventory|null>(null)
  useEffect(()=>{onWorking(working)},[working,onWorking])
  useEffect(()=>()=>onWorking(false),[onWorking])
  async function run(fn:()=>Promise<void>){
    if(working||busy)return
    setWorking(true);setMessage('')
    try{await fn()}catch(e){setMessage(e instanceof Error?e.message:'Не удалось выполнить операцию')}
    finally{setWorking(false)}
  }
  const locked=busy||working
  return <details className="transfer"><summary>Импорт и восстановление</summary><HelpTip label="Импорт и резервные копии" text="Выберите файл и проверьте автоматически распознанный формат. Импорт создаёт отдельный архив. Переносимый ZIP включает оригиналы и скрытые данные, но не историю отмены. Для полного восстановления храните отдельную копию данных."/>
    <label>Файл архива<input type="file" disabled={locked} onChange={e=>{setFile(e.target.files?.[0]||null);setReport(null);setName('');setMessage('')}}/></label>
    <p className="muted">FamilyTree ZIP, старый проект JSON/gzip (.fgraph), GEDCOM. Формат определяется по содержимому.</p>
    <button disabled={locked||!file} onClick={()=>void run(async()=>{setReport(null);const result=await api.previewArchive(file!);setReport(result);setName(result.suggested_name)})}>Проверить файл</button>
    {report&&<div className="import-report" aria-label="Предпросмотр импорта">
      <h3>{report.kind==='portable'?'FamilyTree ZIP · версия '+report.version:report.kind==='gedcom'?'GEDCOM '+report.version:'Старый проект'}</h3>
      <p>Людей: {report.people}{report.source_nodes!==undefined?' из '+report.source_nodes:''}; связей: {report.relationships}{report.source_edges!==undefined?' из '+report.source_edges:''}.</p>
      {report.kind==='portable'?<><p>Материалов: {report.records}; оригиналов: {report.assets} · {((report.asset_bytes||0)/1048576).toFixed(2)} МиБ.</p><p>Скрытых людей: {report.deleted_people}; скрытых материалов: {report.deleted_records}. История отмены не переносится.</p></>:<p>Исходный файл сохранится внутри нового архива. Неподдерживаемые сведения не будут отображаться в графе.</p>}
      {report.warning_count>0&&<details><summary>Предупреждения ({report.warning_count})</summary>{report.warnings.map((w,i)=><p key={i}>{w}</p>)}</details>}
      {report.limitations&&<p className="muted">{report.limitations}</p>}
      <label>Имя нового архива<input value={name} onChange={e=>setName(e.target.value)} maxLength={200} disabled={locked}/></label>
      <p>Будет создан отдельный архив. Существующие архивы не изменятся.</p>
      <button disabled={locked||!file||!name.trim()} onClick={()=>void run(async()=>{const result=await api.confirmArchive(file!,report.sha256,name.trim());setReport(null);setFile(null);await onOpen(result.id)})}>Создать новый архив</button>
    </div>}
    {project&&<div className="restore">
      <button disabled={locked} onClick={()=>void run(async()=>setMedia(await api.mediaInventory(project.id)))}>Проверить хранилище медиа</button>
      {media&&<div className="import-report"><h3>Медиафайлы</h3><small>Снимок версии {media.revision}</small>{([["total","Всего"],["active","Активные записи"],["deleted_only","Удалённые записи"],["history_only","История отмены"],["receipt_only","Ранее использованные"],["candidates","Кандидаты на очистку"]] as const).map(([key,label])=><p key={key}>{label}: {media[key].count} · {(media[key].bytes/1048576).toFixed(2)} МиБ</p>)}{media.missing_referenced>0&&<p role="alert">Отсутствуют вложения: {media.missing_referenced}. Не очищайте архив.</p>}<small>Это только диагностика. Кандидаты могут принадлежать черновикам. Очистка доступна отдельно при закрытом приложении, с резервной копией.</small></div>}
      <button disabled={locked} onClick={()=>void run(async()=>setGedExport(await api.gedcomReport(project.id)))}>Экспорт GEDCOM</button>
      {gedExport&&<div className="import-report"><p>Будут экспортированы {gedExport.people} людей и {gedExport.relationships} связей. Не войдут материалы ({gedExport.omitted_records}), пользовательские поля ({gedExport.omitted_custom_fields}), удалённые записи и расположение графа. История ФИО, отдельное отчество и жизненный статус не переносятся без потерь ({gedExport.omitted_name_metadata||0} человек). Пользовательские типы ({gedExport.omitted_custom_types||0}) и связи ({gedExport.omitted_custom_links||0}) не входят в GEDCOM.</p>
      <label><input type="checkbox" checked={hideGedNames} onChange={e=>setHideGedNames(e.target.checked)}/> Скрыть имена, даты и заметки</label>
      <button disabled={locked} onClick={()=>{if(confirm('Экспорт GEDCOM содержит структуру родственных связей. Это не резервная копия. Продолжить?'))window.location.assign('/api/v1/projects/'+project.id+'/gedcom?hide_names='+hideGedNames)}}>Скачать GEDCOM 7</button></div>}
      <button disabled={locked} onClick={()=>{if(confirm('Экспорт включает личные данные, удалённые записи и оригиналы файлов. Передавать только доверенным людям. Продолжить?'))window.location.assign('/api/v1/projects/'+project.id+'/portable')}}>Скачать переносимый архив</button>
      <button disabled={locked} onClick={()=>void run(async()=>{const result=await api.backup(project.id);setMessage('Локальный снимок для восстановления · версия '+result.revision)})}>Создать снимок для восстановления</button>
      <button disabled={locked} onClick={()=>void run(async()=>{const values=await api.backups(project.id);setBackups(values);setBackup(values[0]?.filename||'');if(!values.length)setMessage('Резервных копий пока нет')})}>Найти резервные копии</button>
      {backups.length>0&&<><select aria-label="Резервная копия" disabled={locked} value={backup} onChange={e=>setBackup(e.target.value)}>{backups.map(b=><option key={b.filename} value={b.filename}>{b.filename}</option>)}</select><button disabled={locked||!backup} onClick={()=>void run(async()=>{if(!confirm('Восстановить копию в отдельный архив? Исходный архив не изменится.'))return;const p=await api.restore(project.id,backup,project.name+' — восстановлен');await onOpen(p.id)})}>Восстановить как новый</button></>}
    </div>}
    {message&&<p role="status">{message}</p>}
  </details>
}
