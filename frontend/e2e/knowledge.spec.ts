import {expect,test} from '@playwright/test'
import {showKnowledgeFilters,switchView} from './workspace'
import type {Page} from '@playwright/test'
import type {Graph,Project,Mutation} from '../src/types'
async function session(page:Page){return (await (await page.request.get('/api/v1/session')).json()).token as string}
async function graph(page:Page,id:string):Promise<Graph>{const r=await page.request.get('/api/v1/projects/'+id+'/graph');expect(r.ok()).toBeTruthy();return r.json()}
async function command(page:Page,id:string,mutation:Mutation){
 const before=await graph(page,id)
 const r=await page.request.post('/api/v1/projects/'+id+'/commands',{headers:{'x-familytree-session':await session(page)},data:{...mutation,command_id:crypto.randomUUID(),expected_revision:before.revision}})
 expect(r.ok(),await r.text()).toBeTruthy()
}
test('opening the person inspector preserves the knowledge lens and route',async({page})=>{
 const p:Project=await (await page.request.post('/api/v1/projects',{headers:{'x-familytree-session':await session(page)},data:{name:'Синтетическая сеть с инспектором'}})).json()
 const [parent,person,child]=Array.from({length:3},()=>crypto.randomUUID())
 for(const [id,given_names] of [[parent,'Родитель'],[person,'Центр'],[child,'Потомок']])await command(page,p.id,{op:'add_person',id,person:{given_names,family_name:'Синтетический',aliases:[],birth:null,death:null,notes:'',fields:[]}})
 for(const [from_id,to_id] of [[person,parent],[parent,child]])await command(page,p.id,{op:'add_relationship',id:crypto.randomUUID(),relationship:{from_id,to_id,kind:'parent',subtype:'biological',note:''}})
 const before=await graph(page,p.id)
 await page.goto('/')
 await page.getByLabel('Открыть архив').selectOption(p.id)
 await switchView(page,'Сеть знаний')
 await showKnowledgeFilters(page)
 await page.getByLabel('Центр сети').selectOption('p:'+person)
 const depth=page.getByRole('slider',{name:/Глубина связей/})
 await depth.press('End')
 await page.getByLabel('Найти путь до').selectOption('p:'+child)
 const route=page.locator('.kg-route')
 await expect(route).toContainText('Потомок')
 await page.getByRole('button',{name:'Открыть запись',exact:true}).click()
 await expect(page.locator('.inspector .profile')).toContainText('Центр Синтетический')
 await expect(depth).toBeVisible()
 await expect(depth).toHaveValue('4')
 await expect(route).toContainText('Потомок')
 await page.getByRole('button',{name:'Свернуть фильтры сети'}).click()
 await page.getByRole('button',{name:'Свернуть подробности'}).click()
 const edge=page.locator('.react-flow__edge').last()
 const point=await edge.locator('.react-flow__edge-path').evaluate(el=>{
  const path=el as SVGPathElement
  const {x,y}=path.getPointAtLength(path.getTotalLength()/2).matrixTransform(path.getScreenCTM()!)
  return {x,y}
 })
 await page.mouse.click(point.x,point.y,{button:'right'})
 const menu=page.getByRole('menu',{name:'Родитель → ребёнок'})
 await expect(menu.getByRole('menuitem',{name:'К карточке «Потомок Синтетический»'})).toBeVisible()
 await page.keyboard.press('Escape')
 await expect(edge).toBeFocused()
 await page.keyboard.press('Shift+F10')
 await menu.getByRole('menuitem',{name:'К карточке «Потомок Синтетический»'}).click()
 await showKnowledgeFilters(page)
 await expect(page.getByLabel('Центр сети')).toHaveValue('p:'+child)
 expect(await graph(page,p.id)).toEqual(before)
})

test('knowledge network and museum remain read-only and resolve stable wiki links',async({page})=>{
 const created=await page.request.post('/api/v1/projects',{headers:{'x-familytree-session':await session(page)},data:{name:'KG synthetic '+Date.now()}})
 expect(created.status()).toBe(201)
 const p:Project=await created.json(),person=crypto.randomUUID(),record=crypto.randomUUID()
 await command(page,p.id,{op:'add_person',id:person,person:{given_names:'Дедушка',family_name:'Тестовый',aliases:[],birth:null,death:null,notes:'',fields:[]}})
 await command(page,p.id,{op:'add_record',id:record,record:{kind:'story',title:'Синтетическое воспоминание',description:'О [[p:'+person+'|старое имя]]',date:null,people:[],asset_hash:null,original_name:'',links:[],faces:[],claim_key:'',claim_status:'unverified'}})
 const before=await graph(page,p.id)
 await page.goto('/')
 await page.getByLabel('Открыть архив').selectOption(p.id)
 await expect(page.locator('.workspace-nav-trigger small')).toHaveText(p.name)
 await switchView(page,'Сеть знаний')
 await showKnowledgeFilters(page)
 await page.getByLabel('Центр сети').selectOption('p:'+person)
 await showKnowledgeFilters(page)
 await page.getByLabel('Найти путь до').selectOption('r:'+record)
 await expect(page.locator('.kg-route')).toContainText('Синтетическое воспоминание')
 await expect(page.locator('.kg-route')).toContainText('Упоминание в тексте')
 await page.locator('.kg-route').getByRole('button',{name:'Синтетическое воспоминание'}).click()
 await page.locator('.kg-view').getByRole('button',{name:'История',exact:true}).click()
 await expect(page.locator('.kg-view .wiki-link').first()).toHaveText('Дедушка Тестовый')
 await switchView(page,'Семейный музей')
 await expect(page.locator('.museum > h2',{hasText:'Семейный музей'})).toBeVisible()
 await page.getByRole('button',{name:'Линии жизни',exact:true}).click()
 await expect(page.getByRole('heading',{name:'Сравнение поколений'})).toBeVisible()
 await page.getByRole('button',{name:'Умные коллекции',exact:true}).click()
 await expect(page.getByRole('heading',{name:'Коллекция по запросу'})).toBeVisible()
 expect(await graph(page,p.id)).toEqual(before)
})

test('knowledge timeline groups mixed record dates and stays read-only',async({page})=>{
 const created=await page.request.post('/api/v1/projects',{headers:{'x-familytree-session':await session(page)},data:{name:'Timeline synthetic '+Date.now()}})
 expect(created.status()).toBe(201)
 const p:Project=await created.json(),person=crypto.randomUUID()
 await command(page,p.id,{op:'add_person',id:person,person:{given_names:'Линия времени',family_name:'Тест',aliases:[],birth:null,death:null,notes:'',fields:[]}})
 const dated=[
  {kind:'event' as const,title:'Событие марта',date:{precision:'month' as const,original_text:'1904-03',start:null,end:null}},
  {kind:'story' as const,title:'История А',date:{precision:'year' as const,original_text:'1904',start:null,end:null}},
  {kind:'story' as const,title:'История Б',date:{precision:'year' as const,original_text:'1904',start:null,end:null}},
  {kind:'event' as const,title:'Около события',date:{precision:'about' as const,original_text:'около 1904',start:'1904-01-01',end:'1904-12-31'}},
  {kind:'story' as const,title:'Без даты',date:null},
 ]
 for(const item of dated){const id=crypto.randomUUID();await command(page,p.id,{op:'add_record',id,record:{...item,description:'',people:[person],asset_hash:null,original_name:'',links:[],faces:[],claim_key:'',claim_status:'unverified'}})}
 const before=await graph(page,p.id)
 await page.goto('/')
 await page.getByLabel('Открыть архив').selectOption(p.id)
 await switchView(page,'Сеть знаний')
 await showKnowledgeFilters(page)
 await page.getByLabel('Центр сети').selectOption('p:'+person)
 await page.locator('.kg-view').getByRole('button',{name:'Даты',exact:true}).click()
 const content=page.locator('.kg-content')
 await expect(content.getByRole('heading',{name:'1904',exact:true})).toBeVisible()
 await expect(content.getByRole('heading',{name:'Даты с неопределённостью'})).toBeVisible()
 await expect(content.getByRole('heading',{name:'Без даты',exact:true}).first()).toBeVisible()
 const known=content.locator('section').first()
 await expect(known.locator('h3')).toHaveText(['1904','История А','История Б','Событие марта'])
 const uncertain=content.locator('.kg-related.kg-uncertain')
 await expect(uncertain).toContainText('Дата с неопределённостью')
 await expect(uncertain).toContainText('Около события')
 await expect(content).toContainText('Без даты')
 expect(await graph(page,p.id)).toEqual(before)
})
