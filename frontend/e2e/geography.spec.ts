import {expect,test} from '@playwright/test'
import {showKnowledgeFilters,showNavigation,switchView} from './workspace'
import type {DateValue,Graph,Mutation,Project} from '../src/types'
import type {Page} from '@playwright/test'

async function token(page:Page):Promise<string>{return (await (await page.request.get('/api/v1/session')).json()).token}
async function state(page:Page,id:string):Promise<Graph>{const response=await page.request.get('/api/v1/projects/'+id+'/graph');expect(response.ok()).toBeTruthy();return response.json()}
async function command(page:Page,id:string,mutation:Mutation){
 const graph=await state(page,id)
 const response=await page.request.post('/api/v1/projects/'+id+'/commands',{headers:{'x-familytree-session':await token(page)},data:{...mutation,command_id:crypto.randomUUID(),expected_revision:graph.revision}})
 expect(response.ok(),await response.text()).toBeTruthy()
}

test('geography filters, keyboard point selection and record navigation stay read-only',async({page},testInfo)=>{
 const response=await page.request.post('/api/v1/projects',{headers:{'x-familytree-session':await token(page)},data:{name:'Synthetic geography '+crypto.randomUUID()}})
 expect(response.status()).toBe(201)
 const project:Project=await response.json(),alpha=crypto.randomUUID(),beta=crypto.randomUUID()
 await command(page,project.id,{op:'add_person',id:alpha,person:{given_names:'Гео Альфа',family_name:'Синтетический',aliases:[],birth:null,death:null,notes:'',fields:[]}})
 await command(page,project.id,{op:'add_person',id:beta,person:{given_names:'Гео Бета',family_name:'Синтетический',aliases:[],birth:null,death:null,notes:'',fields:[]}})

 async function addPlace(title:string,latitude:number,longitude:number){
  const id=crypto.randomUUID()
  await command(page,project.id,{op:'add_record',id,record:{kind:'place',title,description:'',date:null,people:[],asset_hash:null,original_name:'',links:[],faces:[],claim_key:'',claim_status:'unverified',geo:{latitude,longitude,precision:'recorded',source:'synthetic fixture'}}})
  return id
 }
 async function addVisit(title:string,personId:string,placeId:string,date:DateValue|null){
  const id=crypto.randomUUID()
  await command(page,project.id,{op:'add_record',id,record:{kind:'event',title,description:'',date,people:[personId],asset_hash:null,original_name:'',links:[{target_id:placeId,kind:'place',note:''}],faces:[],claim_key:'',claim_status:'unverified'}})
  return id
 }
 const sunrise=await addPlace('Синтетический мыс Рассвет',12,24)
 const lake=await addPlace('Синтетическое озеро Север',-18,47)
 const unknown=await addPlace('Синтетическая долина Туман',4,-33)
 await addVisit('Событие у мыса',alpha,sunrise,{precision:'year',original_text:'1890',start:'1890-01-01',end:'1890-12-31'})
 const betaVisit=await addVisit('Событие у озера',beta,lake,{precision:'year',original_text:'1920',start:'1920-01-01',end:'1920-12-31'})
 await addVisit('Событие без даты',alpha,unknown,null)
 const before=await state(page,project.id)

 await page.goto('/')
 await showNavigation(page)
 await page.getByLabel('Тема интерфейса').selectOption('light')
 await page.getByLabel('Открыть архив').selectOption(project.id)
 await expect(page.locator('.workspace-nav-trigger small')).toHaveText(project.name)
 await showNavigation(page)
 await page.locator('.people-list .person-select').filter({hasText:'Гео Альфа'}).click()
 await switchView(page,'Семейный музей')
 const museum=page.locator('.museum')
 await museum.getByRole('button',{name:'География',exact:true}).click()
 const geography=page.locator('.geo-view')
 const personFilter=geography.getByLabel('Человек')
 await expect(personFilter).toHaveValue(alpha)
 await geography.getByLabel('Записи не позднее года').fill('1900')
 const visitCards=geography.locator('.geo-visits .record-card')
 await expect(visitCards).toHaveCount(2)
 const visitList=geography.locator('.geo-visits')
 await expect(visitList).toContainText('Синтетический мыс Рассвет')
 await expect(visitList).toContainText('Синтетическая долина Туман')
 await expect(visitList).not.toContainText('Синтетическое озеро Север')
 await geography.getByLabel('Включить неопределённые даты').uncheck()
 await expect(visitCards).toHaveCount(1)
 await expect(visitCards).not.toContainText('Синтетическая долина Туман')
 await geography.getByLabel('Включить неопределённые даты').check()
 await geography.getByLabel('Записи не позднее года').fill('')

 await showNavigation(page)
 await page.locator('.people-list .person-select').filter({hasText:'Гео Бета'}).click()
 await showNavigation(page)
 await expect(page.locator('.people-list .person-select.active')).toContainText('Гео Бета')
 await page.getByRole('button',{name:'Свернуть навигацию'}).click()
 await page.getByRole('button',{name:'Свернуть подробности'}).click()
 await expect(personFilter).toHaveValue(beta)
 await expect(visitCards).toHaveCount(1)
 await expect(visitList).toContainText('Синтетическое озеро Север')
 const point=geography.getByRole('button',{name:'Синтетическое озеро Север',exact:true})
 await point.focus()
 await page.keyboard.press('Enter')
 const selectedPlace=geography.locator(':scope > article.record-card')
 await expect(selectedPlace).toContainText('Синтетическое озеро Север')
 await page.screenshot({path:testInfo.outputPath('geography-synthetic-selected-point.png')})
 await geography.getByRole('button',{name:'Открыть событие',exact:true}).click()
 await expect(page.locator('.workspace-nav-trigger strong')).toHaveText('Сеть знаний')
 await showKnowledgeFilters(page)
 await expect(page.getByLabel('Центр сети')).toHaveValue('r:'+betaVisit)
 expect(await state(page,project.id)).toEqual(before)
})
