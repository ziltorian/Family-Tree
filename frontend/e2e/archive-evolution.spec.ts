import {expect,test} from '@playwright/test'
import {showNavigation,showTools,switchView} from './workspace'
import type {Graph,Mutation} from '../src/types'
test('object inspector, time machine, manual merge and undo preserve archive',async({page})=>{
 await page.setViewportSize({width:1440,height:900})
 const token=(await (await page.request.get('/api/v1/session')).json()).token
 const headers={'x-familytree-session':token}
 const project=await (await page.request.post('/api/v1/projects',{headers,data:{name:'Evolution '+crypto.randomUUID()}})).json()
 const url='/api/v1/projects/'+project.id
 const state=async():Promise<Graph>=>(await page.request.get(url+'/graph')).json()
 const command=async(m:Mutation)=>{const g=await state();const res=await page.request.post(url+'/commands',{headers,data:{...m,command_id:crypto.randomUUID(),expected_revision:g.revision}});expect(res.ok(),await res.text()).toBe(true)}
 const a=crypto.randomUUID(),b=crypto.randomUUID(),record=crypto.randomUUID()
 const person=(name:string,year:number)=>({given_names:name,family_name:'Test',aliases:[],birth:{precision:'year' as const,original_text:String(year),start:null,end:null},death:null,notes:'',fields:[]})
 await command({op:'add_person',id:a,person:person('Older',1950),position:{id:a,x:0,y:0}})
 await command({op:'add_person',id:b,person:person('Duplicate',1950),position:{id:b,x:300,y:0}})
 await command({op:'add_record',id:record,record:{kind:'story',title:'Memory',description:'[[p:'+b+'|Duplicate]]',date:{precision:'year',original_text:'1980',start:null,end:null},people:[a,b],asset_hash:null,original_name:'',links:[],faces:[],claim_key:'',claim_status:'unverified',position:{x:150,y:250}}})
 await page.goto('/');await page.getByLabel('Открыть архив').selectOption(project.id)
 await expect(page.locator('.workspace-nav-trigger small')).toHaveText(project.name)
 await showNavigation(page)
 await page.locator('.people-list .person-select').filter({hasText:'Older'}).click()
 const inspector=page.locator('.object-inspector')
 await inspector.getByRole('button',{name:'Материалы',exact:true}).click()
 await inspector.getByRole('button',{name:/Memory/}).click()
 await expect(inspector.locator('.profile h3')).toHaveText('Memory')
 await expect(page.getByRole('heading',{name:'Свободный граф',exact:true})).toBeVisible()
 await switchView(page,'Семейный музей')
 await page.getByRole('button',{name:'Машина времени',exact:true}).click()
 await page.getByLabel('Исторический год').fill('1970')
 await expect(page.locator('.time-machine-canvas .react-flow__node[data-id="r:'+record+'"]')).toHaveCount(0)
 await page.getByLabel('Исторический год').fill('1980')
 await expect(page.locator('.time-machine-canvas .react-flow__node[data-id="r:'+record+'"]')).toHaveCount(1)
 await switchView(page,'Свободный граф')
 await showNavigation(page)
 await page.locator('.people-list .person-select').filter({hasText:'Older'}).click()
 await inspector.getByRole('button',{name:'Объединить карточки'}).click()
 await page.getByRole('combobox',{name:'Дубликат',exact:true}).selectOption(b)
 await page.getByRole('button',{name:'Предпросмотр объединения'}).click()
 const before=await state()
 await expect(page.getByRole('button',{name:'Объединить',exact:true})).toBeEnabled()
 page.once('dialog',d=>d.accept())
 await page.getByRole('button',{name:'Объединить',exact:true}).click()
 await expect.poll(async()=>(await state()).people.length).toBe(1)
 expect((await state()).records[0].people).toEqual([a])
 await showTools(page)
 await page.getByRole('button',{name:'↶ Отменить'}).click()
 await expect.poll(async()=>(await state()).people.length).toBe(2)
 expect((await state()).records).toEqual(before.records)
})

test('stale person draft cannot overwrite a newer external update',async({page})=>{
 const token=(await (await page.request.get('/api/v1/session')).json()).token
 const headers={'x-familytree-session':token}
 const project=await (await page.request.post('/api/v1/projects',{headers,data:{name:'Conflict '+crypto.randomUUID()}})).json()
 const url='/api/v1/projects/'+project.id,id=crypto.randomUUID()
 const state=async():Promise<Graph>=>(await page.request.get(url+'/graph')).json()
 const command=async(m:Mutation)=>{const g=await state();const response=await page.request.post(url+'/commands',{headers,data:{...m,command_id:crypto.randomUUID(),expected_revision:g.revision}});expect(response.ok(),await response.text()).toBe(true)}
 const initial={given_names:'Original',family_name:'Test',aliases:[],birth:null,death:null,notes:'',fields:[]}
 await command({op:'add_person',id,person:initial})
 await page.goto('/');await page.getByLabel('Открыть архив').selectOption(project.id)
 await showNavigation(page)
 await page.locator('.people-list .person-select').filter({hasText:'Original'}).click()
 await page.getByRole('button',{name:'Редактировать',exact:true}).click()
 const form=page.locator('form.person-form')
 await form.getByLabel('Имя',{exact:true}).fill('Stale draft')
 await command({op:'update_person',id,person:{...initial,notes:'New external evidence'}})
 const external=await state()
 let release!:()=>void
 const gate=new Promise<void>(resolve=>{release=resolve})
 await page.route('**/commands',async route=>{await gate;await route.continue()})
 try{
  await form.getByRole('button',{name:'Сохранить',exact:true}).click()
  await expect(form.getByLabel('Имя',{exact:true})).toBeDisabled()
  await expect(form.getByRole('button',{name:'Отмена',exact:true})).toBeDisabled()
 }finally{release()}
 await expect(page.getByRole('alert').filter({hasText:'Архив изменился в другом окне'})).toBeVisible()
 await page.unroute('**/commands')
 await expect(form.getByLabel('Имя',{exact:true})).toHaveValue('Stale draft')
 await form.getByRole('button',{name:'Сохранить',exact:true}).click()
 await expect(page.getByRole('alert').filter({hasText:'Архив изменился в другом окне'})).toBeVisible()
 expect(await state()).toEqual(external)
 await form.getByRole('button',{name:'Отмена',exact:true}).click()
 await showTools(page)
 await page.getByRole('button',{name:'Сохранить изменения',exact:true}).click()
 await expect(page.getByRole('status')).toContainText('Изменения сохранены')
 await page.getByRole('button',{name:'Свернуть инструменты'}).click()
 await page.getByRole('button',{name:'Редактировать',exact:true}).click()
 await expect(form.getByRole('textbox',{name:'Заметки',exact:true})).toHaveValue('New external evidence')
})
