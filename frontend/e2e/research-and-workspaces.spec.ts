import {expect,test} from '@playwright/test'
import {showNavigation,showTools,switchView} from './workspace'
import type {Page} from '@playwright/test'
import type {Graph,Project,Mutation} from '../src/types'

async function session(page:Page):Promise<string>{
 const response=await page.request.get('/api/v1/session')
 return (await response.json()).token
}
async function graph(page:Page,id:string):Promise<Graph>{
 const response=await page.request.get('/api/v1/projects/'+id+'/graph')
 expect(response.ok()).toBeTruthy()
 return response.json()
}
async function create(page:Page):Promise<Project>{
 const response=await page.request.post('/api/v1/projects',{headers:{'x-familytree-session':await session(page)},data:{name:'E2E workspace '+Date.now()}})
 expect(response.status()).toBe(201)
 return response.json()
}
async function command(page:Page,id:string,mutation:Mutation){
 const current=await graph(page,id)
 const response=await page.request.post('/api/v1/projects/'+id+'/commands',{headers:{'x-familytree-session':await session(page)},
 data:{...mutation,command_id:crypto.randomUUID(),expected_revision:current.revision}})
 expect(response.ok(),await response.text()).toBeTruthy()
}
async function open(page:Page,project:Project){
 await page.goto('/')
 await page.getByLabel('Открыть архив').selectOption(project.id)
 await expect(page.locator('.workspace-nav-trigger small')).toHaveText(project.name)
}
async function demo(page:Page):Promise<Project>{
 const response=await page.request.get('/api/v1/projects')
 const data=await response.json() as {projects:Project[]}
 const p=data.projects.find(p=>p.name==='ДЕМО — вымышленная семья')
 expect(p).toBeDefined()
 return p!
}

for(const lostResponses of [1,2])test('retries a lost command response with one receipt after '+lostResponses+' lost replies',async({page})=>{
 const p=await create(page)
 await open(page,p)
 const posted:string[]=[]
 await page.route('**/projects/'+p.id+'/commands',async route=>{
  posted.push(route.request().postDataJSON().command_id)
  const response=await route.fetch()
  expect(response.ok(),await response.text()).toBeTruthy()
  if(posted.length<=lostResponses)await route.abort()
  else await route.fulfill({response})
 })
 await page.locator('.workspace-actions').getByRole('button',{name:'Добавить человека'}).click()
 const form=page.locator('.inspector .person-form')
 await form.getByLabel('Имя',{exact:true}).fill('Квитанция')
 await form.getByRole('button',{name:'Сохранить',exact:true}).click()
 if(lostResponses===2){
  const retry=page.getByRole('button',{name:'Проверить сохранение'})
  await expect(retry).toBeFocused()
  await expect(form.locator('button[type=submit]')).toBeDisabled()
  await retry.press('Enter')
 }
 await expect(page.getByRole('status')).toContainText('Изменения сохранены')
 await expect(form).toBeHidden()
 expect(posted).toEqual(Array.from({length:lostResponses+1},()=>posted[0]))
 const saved=await graph(page,p.id)
 expect(saved.people.map(p=>p.given_names)).toEqual(['Квитанция'])
 expect(saved.revision).toBe(1)
})

test('a confirmed save whose graph cannot reload resumes by refreshing instead of writing again',async({page})=>{
 const p=await create(page)
 await open(page,p)
 let commands=0,offline=false
 await page.route('**/projects/'+p.id+'/commands',async route=>{
  commands++
  const response=await route.fetch()
  expect(response.ok(),await response.text()).toBeTruthy()
  offline=true
  await route.fulfill({response})
 })
 await page.route('**/projects/'+p.id+'/graph',route=>offline?route.abort():route.continue())
 await page.locator('.workspace-actions').getByRole('button',{name:'Добавить человека'}).click()
 const form=page.locator('.inspector .person-form')
 await form.getByLabel('Имя',{exact:true}).fill('После восстановления')
 await form.getByRole('button',{name:'Сохранить',exact:true}).click()
 const retry=page.getByRole('button',{name:'Обновить отображение'})
 await expect(page.getByRole('alert')).toContainText('Изменение сохранено')
 await expect(form.locator('button[type=submit]')).toBeDisabled()
 offline=false
 await retry.click()
 await expect(form).toBeHidden()
 await expect(page.getByRole('status')).toContainText('Изменения сохранены')
 expect(commands).toBe(1)
 expect((await graph(page,p.id)).people.map(p=>p.given_names)).toEqual(['После восстановления'])
})

test('stale edits cannot silently overwrite another session',async({page})=>{
 const p=await create(page),id=crypto.randomUUID()
 const original={given_names:'До редактирования',family_name:'',aliases:[],birth:null,death:null,notes:'',fields:[]}
 await command(page,p.id,{op:'add_person',id,person:original})
 await open(page,p)
 await page.getByRole('button',{name:'Fit View'}).click()
 await page.locator('.react-flow__node').filter({hasText:original.given_names}).dblclick()
 await page.getByRole('button',{name:'Редактировать',exact:true}).click()
 const form=page.locator('.inspector .person-form')
 await form.getByLabel('Имя',{exact:true}).fill('Мой черновик')
 await command(page,p.id,{op:'update_person',id,person:{...original,given_names:'Правка другого сеанса'}})
 const save=form.getByRole('button',{name:'Сохранить',exact:true})
 let release!:()=>void
 const gate=new Promise<void>(resolve=>{release=resolve})
 await page.route('**/projects/'+p.id+'/commands',async route=>{await gate;await route.continue()})
 try{
  await save.click()
  await expect(form.getByLabel('Имя',{exact:true})).toBeDisabled()
  await expect(form.getByRole('button',{name:'Отмена',exact:true})).toBeDisabled()
 }finally{release()}
 await expect(page.getByRole('alert')).toContainText('Архив изменился в другом окне')
 await page.unroute('**/projects/'+p.id+'/commands')
 await save.click()
 await expect(page.getByRole('alert')).toContainText('Архив изменился в другом окне')
 await expect(form.getByLabel('Имя',{exact:true})).toHaveValue('Мой черновик')
 expect((await graph(page,p.id)).people[0].given_names).toBe('Правка другого сеанса')
 await form.getByRole('button',{name:'Отмена',exact:true}).click()
 await expect(form).toBeHidden()
})

test('research and AI findings navigation opens their panels',async({page})=>{
 const p=await demo(page);await open(page,p)
 await switchView(page,'Исследование')
 await expect(page.getByRole('heading',{name:'Исследование семьи'})).toBeVisible()
 await expect(page.locator('.list-view')).toHaveCount(0)
 await switchView(page,'ИИ-находки')
 await expect(page.getByRole('heading',{name:'Находки исследовательских агентов'})).toBeVisible()
 await expect(page.locator('.list-view')).toHaveCount(0)
})

test('selecting a person from timeline keeps timeline active and enables person filter',async({page})=>{
 const p=await create(page)
 const first=crypto.randomUUID(),second=crypto.randomUUID()
 const exactDate=(date:string)=>({precision:'exact' as const,original_text:date,start:date,end:null})
 await command(page,p.id,{op:'add_person',id:first,person:{given_names:'Timeline',family_name:'First',aliases:[],birth:exactDate('1901-01-01'),death:null,notes:'',fields:[]}})
 await command(page,p.id,{op:'add_person',id:second,person:{given_names:'Timeline',family_name:'Second',aliases:[],birth:exactDate('1920-01-01'),death:null,notes:'',fields:[]}})
 await open(page,p)
 await switchView(page,'Хронология')
 await page.locator('.timeline-item').getByText('Timeline First').click()
 await expect(page.locator('.workspace-nav-trigger strong')).toHaveText('Хронология')
 const personFilter=page.getByRole('checkbox',{name:'Выбранный человек'})
 await expect(personFilter).toBeEnabled()
 await personFilter.check()
 await expect(page.locator('.timeline-item')).toHaveCount(1)
 await expect(page.locator('.timeline-item')).toContainText('Timeline First')
})

test('branch focus preserves the current graph viewport in both directions',async({page})=>{
 const p=await create(page);const ids=Array.from({length:4},()=>crypto.randomUUID())
 for(const [i,id] of ids.entries())await command(page,p.id,{op:'add_person',id,person:{given_names:'Viewport '+i,family_name:'Synthetic',aliases:[],birth:null,death:null,notes:'',fields:[]}})
 for(const [from,to] of [[ids[0],ids[1]],[ids[2],ids[3]]])await command(page,p.id,{op:'add_relationship',id:crypto.randomUUID(),relationship:{from_id:from,to_id:to,kind:'parent',subtype:'biological',note:''}})
 await open(page,p)
 await switchView(page,'Свободный граф')
 const canvas=page.locator('.graph-canvas')
 const bounds=await canvas.boundingBox();expect(bounds).not.toBeNull()
 const initiallyFit=async()=>{
  const box=await canvas.boundingBox();if(!box)return false
  const nodes=await page.locator('.react-flow__node').evaluateAll(els=>els.map(el=>{const r=el.getBoundingClientRect();return {left:r.left,top:r.top,right:r.right,bottom:r.bottom}}))
  return nodes.length===4&&nodes.every(n=>n.left>=box.x-1&&n.top>=box.y-1&&n.right<=box.x+box.width+1&&n.bottom<=box.y+box.height+1)
 }
 await expect.poll(initiallyFit).toBeTruthy()
 await page.mouse.move(bounds!.x+bounds!.width*.8,bounds!.y+bounds!.height*.8)
 await page.mouse.wheel(0,-450)
 const pane=page.locator('.react-flow__pane')
 const paneBounds=await pane.boundingBox();expect(paneBounds).not.toBeNull()
 await page.mouse.move(paneBounds!.x+20,paneBounds!.y+20);await page.mouse.down();await page.mouse.move(paneBounds!.x+85,paneBounds!.y+55,{steps:5});await page.mouse.up()
 const viewport=page.locator('.react-flow__viewport')
 const readTransform=async()=>await viewport.evaluate(el=>getComputedStyle(el).transform)
 await expect.poll(readTransform).not.toBe('matrix(1, 0, 0, 1, 0, 0)')
 const before=await readTransform()
 await expect(page.locator('.react-flow__node')).toHaveCount(4)
 await showNavigation(page)
 await page.locator('.people-list').getByRole('button',{name:'Viewport 0 Synthetic'}).click()
 await showTools(page)
 await page.getByRole('button',{name:'Показать родных'}).click()
 await expect(page.locator('.react-flow__node')).toHaveCount(2)
 await expect.poll(readTransform).toBe(before)
 await showTools(page)
 await page.getByRole('button',{name:'Весь граф'}).click()
 await expect(page.locator('.react-flow__node')).toHaveCount(4)
 await expect.poll(readTransform).toBe(before)
})

test('research calculations are read-only and respect biological filter',async({page})=>{
 const p=await demo(page);const before=await graph(page,p.id)
 await open(page,p)
 await switchView(page,'Исследование')
 await expect(page.getByRole('heading',{name:'Исследование семьи'})).toBeVisible()
 await expect(page.locator('.research-stats')).toContainText('7')
 await page.getByRole('button',{name:'Родство',exact:true}).click()
 const a=before.people.find(x=>x.given_names==='Павел')!
 const b=before.people.find(x=>x.given_names==='Ольга'&&x.birth)!
 await page.getByLabel('Первый человек').selectOption(a.id)
 await page.getByLabel('Второй человек').selectOption(b.id)
 await expect(page.getByText('4 переходов',{exact:true})).toBeVisible()
 await expect(page.getByText(/Кузены: степень 1/)).toHaveCount(2)
 await page.getByLabel('Тип родительских связей').selectOption('biological')
 await expect(page.getByText('Связь в записанном графе не найдена.')).toBeVisible()
 await page.getByRole('button',{name:'Что проверить',exact:true}).click()
 await expect(page.getByRole('heading',{name:'Совпадающее имя и фамилия'})).toBeVisible()
 await expect(page.getByRole('heading',{name:'Фото без активной привязки'})).toBeVisible()
 await page.getByRole('button',{name:'Семейные даты',exact:true}).click()
 expect(await graph(page,p.id)).toEqual(before)
})

test('kinship path excludes partners by default and includes them when enabled',async({page})=>{
 const p=await create(page);const first=crypto.randomUUID(),second=crypto.randomUUID()
 const person={given_names:'Synthetic',family_name:'Partner',aliases:[],birth:null,death:null,notes:'',fields:[]}
 await command(page,p.id,{op:'add_person',id:first,person})
 await command(page,p.id,{op:'add_person',id:second,person:{...person,given_names:'Other'}})
 await command(page,p.id,{op:'add_relationship',id:crypto.randomUUID(),relationship:{from_id:first,to_id:second,kind:'partner',subtype:'partner',note:''}})
 await open(page,p)
 await switchView(page,'Исследование')
 await page.getByRole('button',{name:'Родство',exact:true}).click()
 await page.getByLabel('Первый человек').selectOption(first)
 await page.getByLabel('Второй человек').selectOption(second)
 const includePartners=page.getByRole('checkbox',{name:'Включить партнёров в кратчайший путь'})
 await expect(includePartners).not.toBeChecked()
 await expect(page.getByText('Связь в записанном графе не найдена.')).toBeVisible()
 await includePartners.check()
 await expect(page.getByText('1 переходов',{exact:true})).toBeVisible()
})

test('named workspace drag does not alter the main coordinates',async({page})=>{
 const p=await create(page)
 const id=crypto.randomUUID()
 await command(page,p.id,{op:'add_person',id,person:{given_names:'Workspace',family_name:'Test',aliases:[],birth:null,death:null,notes:'',fields:[]},position:{id,x:100,y:120}})
 await open(page,p)
 await showNavigation(page)
 await page.getByText('Управление архивом',{exact:true}).click()
 await page.getByText('Рабочие пространства (0)',{exact:true}).click()
 await page.getByLabel('Название раскладки').fill('Test branch')
 await page.getByRole('button',{name:'Сохранить как новую'}).click()
 await expect(page.getByLabel('Рабочее пространство')).not.toHaveValue('')
 const before=await graph(page,p.id)
 const layout=before.layouts[0]
 const node=page.locator('.react-flow__node').first()
 await expect(node).toBeVisible()
 const bounds=await node.boundingBox()
 expect(bounds).not.toBeNull()
 await page.mouse.move(bounds!.x+bounds!.width/2,bounds!.y+bounds!.height/2)
 await page.mouse.down()
 await page.mouse.move(bounds!.x+bounds!.width/2+65,bounds!.y+bounds!.height/2+45,{steps:10})
 await page.mouse.up()
 await expect.poll(async()=> (await graph(page,p.id)).layouts[0].positions[0].x).not.toBe(layout.positions[0].x)
 const after=await graph(page,p.id)
 expect(after.people[0].position).toEqual({x:100,y:120})
 await page.getByLabel('Рабочее пространство').selectOption('')
 await expect(page.getByLabel('Рабочее пространство')).toHaveValue('')
 await switchView(page,'Дерево поколений')
 expect((await graph(page,p.id)).people[0].position).toEqual(before.people[0].position)
 await open(page,p)
 await showNavigation(page)
 await page.getByText('Управление архивом',{exact:true}).click()
 await page.getByText('Рабочие пространства (1)',{exact:true}).click()
 await page.getByLabel('Рабочее пространство').selectOption(layout.id)
 expect((await graph(page,p.id)).layouts[0].positions).toEqual(after.layouts[0].positions)
})

test('person draft guard, cancel, delete and restore',async({page})=>{
 const p=await create(page);const id=crypto.randomUUID()
 await command(page,p.id,{op:'add_person',id,person:{given_names:'Draft',family_name:'Example',aliases:[],birth:null,death:null,notes:'',fields:[]}})
 await open(page,p)
 await showNavigation(page)
 await page.locator('.people-list').getByRole('button',{name:/Draft Example/}).click()
 await page.locator('.inspector').getByRole('button',{name:'Редактировать',exact:true}).click()
 await page.getByLabel('Имя',{exact:true}).fill('Unsaved')
 await showNavigation(page)
 await expect(page.getByLabel('Открыть архив')).toBeDisabled()
 await expect(page.getByRole('button',{name:'Материалы',exact:true})).toBeDisabled()
 await page.getByRole('button',{name:'Отмена',exact:true}).click()
 expect((await graph(page,p.id)).people[0].given_names).toBe('Draft')
 await showNavigation(page)
 await expect(page.getByLabel('Открыть архив')).toBeEnabled()
 page.once('dialog',d=>d.accept())
 await page.getByRole('button',{name:'Удалить человека',exact:true}).click()
 await expect.poll(async()=> (await graph(page,p.id)).people.length).toBe(0)
 await page.getByText('Удалённые (1)',{exact:true}).click()
 await page.getByRole('button',{name:'Вернуть',exact:true}).click()
 await expect.poll(async()=> (await graph(page,p.id)).people.length).toBe(1)
})

test('approximate historical-calendar date keeps its wording and optional Gregorian sort boundary',async({page})=>{
 const p=await create(page);await open(page,p)
 await page.locator('.workspace-actions').getByRole('button',{name:'Добавить человека',exact:true}).click()
 const birth=page.locator('.person-form fieldset:not(.form-lock)').filter({has:page.getByText('Рождение',{exact:true})})
 await birth.getByRole('combobox',{name:/^Точность/}).selectOption('about')
 const original=birth.getByLabel('Исходная запись')
 await expect(original).toHaveAttribute('required','')
 await expect(birth.getByText(/Исходная запись сохраняет календарную формулировку/)).toBeVisible()
 await page.getByLabel('Имя',{exact:true}).fill('Календарный')
 await page.getByLabel('Фамилия',{exact:true}).fill('Тест')
 await page.getByRole('button',{name:'Сохранить',exact:true}).click()
 await expect(page.getByRole('heading',{name:'Новый человек'})).toBeVisible()
 expect((await graph(page,p.id)).people).toHaveLength(0)
 await original.fill('около 3 марта 753 года от основания Рима')
 await birth.getByLabel('Формат календарного ориентира').selectOption('day')
 await birth.getByLabel('Граница для сортировки (необязательно)').fill('2026-03-03')
 await page.getByRole('button',{name:'Сохранить',exact:true}).click()
 await expect.poll(async()=> (await graph(page,p.id)).people.length).toBe(1)
 const saved=(await graph(page,p.id)).people[0]
 expect(saved.birth).toEqual({precision:'about',original_text:'около 3 марта 753 года от основания Рима',start:'2026-03-03',end:null})
 await showNavigation(page)
 await page.locator('.people-list').getByRole('button',{name:'Календарный Тест'}).click()
 await page.locator('.inspector').getByRole('button',{name:'Редактировать',exact:true}).click()
 const reopenedBirth=page.locator('.person-form fieldset:not(.form-lock)').filter({has:page.getByText('Рождение',{exact:true})})
 await expect(reopenedBirth.getByLabel('Исходная запись')).toHaveValue('около 3 марта 753 года от основания Рима')
 await expect(reopenedBirth.getByLabel('Граница для сортировки (необязательно)')).toHaveValue('2026-03-03')
 await reopenedBirth.getByLabel('Исходная запись').fill('')
 await expect(reopenedBirth.getByLabel('Исходная запись')).not.toHaveAttribute('required','')
 const death=page.getByRole('group',{name:'Смерть',exact:true})
 await death.getByRole('combobox',{name:/^Точность/}).selectOption('year')
 await death.getByLabel('Год',{exact:true}).fill('2090')
 await page.getByRole('button',{name:'Сохранить',exact:true}).click()
 await expect.poll(async()=>(await graph(page,p.id)).people[0].birth?.original_text).toBe('')
 expect((await graph(page,p.id)).people[0].death).toMatchObject({precision:'year',original_text:'',start:'2090-01-01',end:'2090-12-31'})
 await expect(page.locator('.profile')).toContainText('≈ 2026-03-03')
 await expect(page.locator('.profile')).toContainText('2090')
})

test('theme survives reload without changing archive revision',async({page})=>{
 const p=await create(page);await open(page,p)
 const before=await graph(page,p.id)
 await showNavigation(page)
 await page.getByLabel('Тема интерфейса').selectOption('dark')
 await expect.poll(async()=> (await (await page.request.get('/api/v1/preferences')).json()).theme).toBe('dark')
 await open(page,p)
 await showNavigation(page)
 await expect(page.getByLabel('Тема интерфейса')).toHaveValue('dark')
 await expect(page.locator('html')).toHaveAttribute('data-theme','dark')
 expect((await graph(page,p.id)).revision).toBe(before.revision)
 await showNavigation(page)
 await page.getByLabel('Тема интерфейса').selectOption('system')
 await expect.poll(async()=> (await (await page.request.get('/api/v1/preferences')).json()).theme).toBe('system')
})

test('human approval of AI finding and persisted negative search journal',async({page})=>{
 const p=await demo(page);await open(page,p)
 const before=await graph(page,p.id)
 await switchView(page,'ИИ-находки')
 await page.getByRole('button',{name:'Журнал',exact:true}).click()
 await expect(page.getByRole('heading',{name:'Синтетический поиск'})).toBeVisible()
 await page.getByRole('button',{name:'Показать поиски'}).click()
 await expect(page.getByText('Демо-архив · Без результата')).toBeVisible()
 await page.getByRole('button',{name:'Находки',exact:true}).click()
 const pending=page.locator('.research-proposal').filter({hasText:'1903 год'})
 await expect(pending).toBeVisible()
 expect((await graph(page,p.id)).records).toEqual(before.records)
 page.once('dialog',d=>d.accept())
 await pending.getByRole('button',{name:'Принять в архив'}).click()
 await expect.poll(async()=> (await graph(page,p.id)).records.length).toBe(before.records.length+1)
 await showTools(page)
 await expect(page.getByRole('button',{name:'↶ Отменить',exact:true})).toBeEnabled()
 await page.getByLabel('Статус предложений').selectOption('approved')
 await expect(page.locator('.research-proposal').filter({hasText:'1903 год'})).toBeVisible()
 const approved=await graph(page,p.id)
 expect(approved.records.find(r=>r.title==='1903 год')?.claim_status).toBe('unverified')
 await showTools(page)
 await page.getByRole('button',{name:'↶ Отменить',exact:true}).click()
 await expect.poll(async()=> (await graph(page,p.id)).records.length).toBe(before.records.length)
})

test('year-only and approximate year survive save and reopen without invented day',async({page})=>{
 const p=await create(page);await open(page,p)
 await page.locator('.workspace-actions').getByRole('button',{name:'Добавить человека',exact:true}).click()
 await page.getByLabel('Имя',{exact:true}).fill('Дата')
 const birth=page.locator('.person-form fieldset:not(.form-lock)').filter({has:page.getByText('Рождение',{exact:true})})
 const death=page.locator('.person-form fieldset:not(.form-lock)').filter({has:page.getByText('Смерть',{exact:true})})
 await birth.getByRole('combobox',{name:/^Точность/}).selectOption('year')
 await birth.getByLabel('Год',{exact:true}).fill('1970')
 await death.getByRole('combobox',{name:/^Точность/}).selectOption('about')
 await death.getByLabel('Год (ориентир)',{exact:true}).fill('2020')
 await death.getByLabel('Исходная запись').fill('Бабушка говорила, что около 2020 года')
 await page.getByRole('button',{name:'Сохранить',exact:true}).click()
 await expect.poll(async()=> (await graph(page,p.id)).people.length).toBe(1)
 const person=(await graph(page,p.id)).people[0]
 expect(person.birth).toEqual({precision:'year',original_text:'',start:'1970-01-01',end:'1970-12-31'})
 expect(person.death).toEqual({precision:'about',original_text:'Бабушка говорила, что около 2020 года',start:'2020-01-01',end:'2020-12-31'})
 await open(page,p)
 await showNavigation(page)
 await page.locator('.people-list .person-select').filter({hasText:'Дата'}).click()
 await page.locator('.inspector').getByRole('button',{name:'Редактировать',exact:true}).click()
 await expect(birth.getByLabel('Год',{exact:true})).toHaveValue('1970')
 await expect(death.getByLabel('Год (ориентир)',{exact:true})).toHaveValue('2020')
})

test('late findings response cannot replace the currently selected status',async({page})=>{
 const p=await create(page)
 let started!:()=>void,release!:()=>void,finished!:()=>void
 const pendingStarted=new Promise<void>(r=>{started=r})
 const pendingGate=new Promise<void>(r=>{release=r})
 const pendingFinished=new Promise<void>(r=>{finished=r})
 await page.route('**/research-inbox?*',async route=>{
  const status=new URL(route.request().url()).searchParams.get('status')
  const item={id:crypto.randomUUID(),entity_id:crypto.randomUUID(),author:'synthetic',rationale:status==='pending'?'STALE PENDING':'CURRENT APPROVED',created:'2026-01-01',status,draft:{op:'add_person'},evidence:[],applied_revision:null}
  if(status==='pending'){started();await pendingGate}
  try{await route.fulfill({json:{items:[item],total:1}})}finally{if(status==='pending')finished()}
 })
 await open(page,p)
 await switchView(page,'ИИ-находки')
 try{
  await pendingStarted
  await page.getByLabel('Статус предложений').selectOption('approved')
  await expect(page.getByText('CURRENT APPROVED',{exact:true})).toBeVisible()
 }finally{release()}
 await pendingFinished
 await expect(page.getByText('CURRENT APPROVED',{exact:true})).toBeVisible()
 await expect(page.getByText('STALE PENDING',{exact:true})).toHaveCount(0)
 await expect(page.getByRole('button',{name:'Принять в архив'})).toHaveCount(0)
})
