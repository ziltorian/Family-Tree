import type {ArchiveRecordInput,DateValue} from './types'
import {wikiToken} from './wiki'
export type Answer={question:string;answer:string}
export type InterviewDraft={personId:string;personTitle:string;title:string;date:DateValue|null;answers:Answer[];audioId:string;notes:string;consent:boolean}
export const interviewQuestions=[
 'Где вы родились и каким помните свой родной дом?',
 'Что вы знаете о родителях и старших поколениях?',
 'Где вы учились, работали и с кем дружили?',
 'Какие семейные события запомнились особенно?',
 'Какие фотографии, письма или документы могли бы помочь уточнить рассказ?',
 'Что ещё важно сохранить для следующих поколений?'
]
export function interviewRecord(d:InterviewDraft):ArchiveRecordInput{
 if(!d.consent||!d.personId||!d.title.trim())throw Error('Необходимо согласие, рассказчик и название')
 const answered=d.answers.filter(a=>a.question.trim()&&a.answer.trim())
 if(!answered.length&&!d.audioId&&!d.notes.trim())throw Error('Добавьте ответ, запись или заметку')
 const description=['Интервью. Рассказчик: '+wikiToken('p:'+d.personId,d.personTitle),
 'Согласие на сохранение рассказа в локальном семейном архиве отмечено пользователем. Это воспоминание, а не подтверждение каждого факта.',
 ...answered.map(a=>'Вопрос: '+a.question.trim()+'\nОтвет: '+a.answer.trim()),d.notes.trim()?'Уточнения / вопросы для исследования:\n'+d.notes.trim():''].filter(Boolean).join('\n\n')
 if(description.length>100000)throw Error('Текст слишком длинный; разделите интервью на несколько частей')
 return {kind:'story',title:d.title.trim(),description,date:d.date,people:[d.personId],asset_hash:null,original_name:'',links:d.audioId?[{target_id:d.audioId,kind:'source',note:'Оригинальная запись интервью'}]:[],faces:[],claim_key:'',claim_status:'unverified'}
}
