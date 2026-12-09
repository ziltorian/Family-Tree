import {calendarLabel} from './dateSemantics'
export type DateValue = { precision: 'exact'|'month'|'year'|'range'|'about'|'before'|'after'|'unknown'; original_text: string; start: string|null; end: string|null }
export type CustomField = {label:string;kind:'text'|'key_value'|'text_with_title';value:string}
export type LifeStatus='alive'|'deceased'|'unknown'
export type NamePeriod={given_names:string;patronymic:string;family_name:string;reason:'birth'|'marriage'|'legal'|'preferred'|'other';start:DateValue|null;end:DateValue|null}
export type PersonInput = {display_label?:string;patronymic?:string;birth_family_name?:string;name_history?:NamePeriod[];life_status?:LifeStatus;given_names:string;family_name:string;aliases:string[];birth:DateValue|null;death:DateValue|null;notes:string;fields:CustomField[]}
export type AvatarColor='green'|'blue'|'purple'|'orange'|'gray'
export type Person = PersonInput & {id:string;position:{x:number;y:number};avatar_color?:AvatarColor|null}
export type DeletedPerson = PersonInput & {id:string}
export type Relationship = {id:string;from_id:string;to_id:string;kind:'parent'|'partner';subtype:'biological'|'adoptive'|'unspecified'|'married'|'partner';note:string}
export type Project = {id:string;name:string;revision:number}
export type RecordKind='photo'|'document'|'audio'|'video'|'event'|'story'|'place'|'source'|'claim'|'custom'
export type FieldDefinition={id:string;name:string;kind:'text'|'long_text'|'number'|'boolean'|'date'}
export type NodeType={category:'node';name:string;retired:boolean;fields:FieldDefinition[]}
export type EndpointKind='person'|'record'
export type LinkType={category:'link';name:string;retired:boolean;symmetric:boolean;from_kinds:EndpointKind[];to_kinds:EndpointKind[]}
export type TypeDefinition=NodeType|LinkType
export type SavedType=TypeDefinition & {id:string;usage_count:number}
export type CustomValue=string|number|boolean|DateValue|null
export type LinkDetails={start:DateValue|null;end:DateValue|null;role:string;status:'recorded'|'unverified'|'supported'|'disputed';fields:CustomField[];source_ids:string[]}
export type CustomLink={details?:LinkDetails;id:string;type_id:string;from_kind:EndpointKind;from_id:string;to_kind:EndpointKind;to_id:string;note:string}
export type RecordLink={target_id:string;kind:'related'|'source'|'place';note:string}
export type ClaimStatus='unverified'|'supported'|'disputed'|'rejected'
export type FaceRegion={id:string;person_id:string;x:number;y:number;width:number;height:number}
export type QuickNodeKind='person'|'event'|'story'|'place'|'source'|'custom'
export type GeoPoint={latitude:number;longitude:number;precision:'approximate'|'recorded';source:string}
export type ArchiveRecordInput={transcript?:string;geo?:GeoPoint|null;position?:{x:number;y:number}|null;custom_type_id?:string|null;custom_values?:Record<string,CustomValue>;kind:RecordKind;title:string;description:string;date:DateValue|null;people:string[];asset_hash:string|null;original_name:string;links:RecordLink[];faces:FaceRegion[];claim_key:string;claim_status:ClaimStatus}
export type ArchiveRecord=ArchiveRecordInput & {id:string}
export type LayoutInput={name:string;positions:Position[];record_positions:Position[];focus_id:string|null}
export type SavedLayout=LayoutInput & {id:string}
export type LensSettings={categories:string[];relations:string[];query:string;year:number|null;unknown:boolean}
export type SavedLensInput={kind:'lens';name:string;center:string;depth:number;lens:LensSettings}
export type SavedCollectionInput={kind:'collection';name:string;query:string;category:string;after:number|null;before:number|null}
export type SavedGroupInput={kind:'group';name:string;color:'green'|'blue'|'purple'|'orange'|'gray';members:string[]}
export type SavedViewInput=SavedLensInput|SavedCollectionInput|SavedGroupInput
export type SavedView=SavedViewInput & {id:string}
export type Graph = Project & {saved_views?:SavedView[];types?:SavedType[];custom_links?:CustomLink[];people:Person[];relationships:Relationship[];deleted_people:DeletedPerson[];can_undo:boolean;can_redo:boolean;records:ArchiveRecord[];deleted_records:ArchiveRecord[];layouts:SavedLayout[]}
export type Position = {id:string;x:number;y:number}
export type Mutation =
 | {op:'add_person';id:string;person:PersonInput;position?:Position}
 | {op:'add_connected_person';id:string;person:PersonInput;position?:Position;relationship_id:string;relationship:Omit<Relationship,'id'>}
 | {op:'add_person_from_record';id:string;person:PersonInput;position?:Position;record_id:string;face?:FaceRegion}
 | {op:'update_person';id:string;person:PersonInput}
 | {op:'merge_person';id:string;source_id:string;person:PersonInput}
 | {op:'set_person_avatar_color';id:string;color:AvatarColor|null}
 | {op:'delete_person'|'restore_person'|'delete_relationship';id:string}
 | {op:'add_relationship'|'update_relationship';id:string;relationship:Omit<Relationship,'id'>}
 | {op:'add_union_child';union_id:string;child_id:string;parents:{id:string;parent_id:string;subtype:'biological'|'adoptive'|'unspecified'}[]}
 | {op:'move_people';positions:Position[]}
 | {op:'move_graph';people:Position[];records:Position[]}
 | {op:'undo'|'redo'}
 | {op:'add_record'|'update_record';id:string;record:ArchiveRecordInput}
 | {op:'delete_record'|'restore_record';id:string}
 | {op:'import_photos';photos:{id:string;asset_hash:string;original_name:string;title:string}[];person_id:string|null;skip_duplicates:boolean}
 | {op:'add_layout'|'update_layout';id:string;layout:LayoutInput}
 | {op:'delete_layout';id:string}
 | {op:'add_view'|'update_view';id:string;view:SavedViewInput}
 | {op:'delete_view';id:string}
 | {op:'add_type'|'update_type';id:string;definition:TypeDefinition}
 | {op:'delete_type'|'delete_custom_link';id:string}
 | {op:'add_custom_link'|'update_custom_link';id:string;link:Omit<CustomLink,'id'>;new_type?:LinkType}
export type Command = Mutation & {command_id:string;expected_revision:number}
export function emptyPerson():PersonInput {
  return {display_label:'',given_names:'',family_name:'',patronymic:'',birth_family_name:'',name_history:[],life_status:'unknown',aliases:[],birth:null,death:null,notes:'',fields:[]}
}
export const personName=(p:PersonInput)=>[p.given_names,p.patronymic,p.family_name].filter(Boolean).join(' ')||p.display_label?.trim()||'Неизвестный человек'
export function dateLabel(d:DateValue|null){
  if(!d)return ''
  const calendar=calendarLabel(d)||(d.precision==='unknown'?'Неизвестно':'')
  const original=d.original_text.trim()
  // The structured orientation drives calculations; never hide it behind
  // older wording. The original testimony remains visible and searchable.
  return calendar&&original&&calendar!==original?calendar+' · Исходная запись: '+original:calendar||original
}

export const nameSearch=(p:PersonInput)=>[personName(p),p.display_label||'',[p.given_names,p.family_name].join(' '),p.birth_family_name||'',...p.aliases,...(p.name_history||[]).flatMap(n=>[[n.given_names,n.patronymic,n.family_name].filter(Boolean).join(' '),[n.given_names,n.family_name].filter(Boolean).join(' ')])]
export const lifeLabel=(p:PersonInput)=>p.life_status==='alive'?'Живой':p.life_status==='deceased'?'Умер':'Статус неизвестен'

export const recordTypeLabel=(g:Graph,r:ArchiveRecordInput)=>r.kind==='custom'?(g.types||[]).find(t=>t.id===r.custom_type_id)?.name||'Пользовательская карточка':({photo:'Фотография',document:'Документ',audio:'Аудиозапись',video:'Видеозапись',event:'Событие',story:'История',place:'Место',source:'Источник',claim:'Версия факта'})[r.kind]
export const customValueLabel=(v:CustomValue|undefined)=>v==null?'':typeof v==='object'?dateLabel(v):typeof v==='boolean'?(v?'Да':'Нет'):String(v)
