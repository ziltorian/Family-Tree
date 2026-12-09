import {describe,it,expect} from 'vitest'
import {interviewRecord} from './interview'
import type {InterviewDraft} from './interview'
const d:InterviewDraft={personId:'12345678-1234-4234-8234-123456789abc',personTitle:'Example',title:'Interview',date:null,answers:[{question:'Where?',answer:'Factory'}],audioId:'a',notes:'Check dates',consent:true}
describe('interview',()=>{it('requires consent and preserves answers as a story, not facts',()=>{
 expect(()=>interviewRecord({...d,consent:false})).toThrow()
 const r=interviewRecord(d)
 expect(r.kind).toBe('story');expect(r.people).toEqual([d.personId]);expect(r.claim_status).toBe('unverified')
 expect(r.links).toEqual([{target_id:'a',kind:'source',note:'Оригинальная запись интервью'}])
 expect(r.description).toContain('Ответ: Factory')
})})
