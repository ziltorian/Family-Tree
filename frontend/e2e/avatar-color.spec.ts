import {expect,test} from '@playwright/test'
import {showNavigation,switchView} from './workspace'
import type {Locator,Page} from '@playwright/test'
import type {Graph,Mutation,Project} from '../src/types'

async function state(page:Page,id:string):Promise<Graph>{const r=await page.request.get('/api/v1/projects/'+id+'/graph');expect(r.ok()).toBeTruthy();return r.json()}
async function token(page:Page):Promise<string>{return (await (await page.request.get('/api/v1/session')).json()).token}
async function create(page:Page):Promise<Project>{const r=await page.request.post('/api/v1/projects',{headers:{'x-familytree-session':await token(page)},data:{name:'Avatar colors '+crypto.randomUUID()}});expect(r.status()).toBe(201);return r.json()}
async function command(page:Page,id:string,m:Mutation){const graph=await state(page,id);const r=await page.request.post('/api/v1/projects/'+id+'/commands',{headers:{'x-familytree-session':await token(page)},data:{...m,command_id:crypto.randomUUID(),expected_revision:graph.revision}});expect(r.ok(),await r.text()).toBeTruthy()}
async function expectTarget44(locator:Locator){const box=await locator.boundingBox();expect(box?.width).toBeGreaterThanOrEqual(44);expect(box?.height).toBeGreaterThanOrEqual(44)}
async function tabIntoPicker(page:Page,summary:Locator){
 await summary.scrollIntoViewIfNeeded()
 for(let i=0;i<80&&!(await summary.evaluate(el=>el===document.activeElement));i++)await page.keyboard.press('Tab')
 await expect(summary).toBeFocused()
}
async function selectColorByKeyboard(page:Page,projectId:string,picker:Locator,label:string,color:string){
 const summary=picker.locator('summary');await expectTarget44(summary);await tabIntoPicker(page,summary);await page.keyboard.press('Enter')
 const button=picker.getByRole('button',{name:label,exact:true});await expectTarget44(button)
 for(let i=0;i<6&&!(await button.evaluate(el=>el===document.activeElement));i++)await page.keyboard.press('Tab')
 await expect(button).toBeFocused();await page.keyboard.press('Space')
 await expect.poll(async()=>(await state(page,projectId)).people[0].avatar_color).toBe(color)
 await expect(picker).not.toHaveAttribute('open','')
 await expect(page.locator('.workspace-status')).toHaveClass(/status-ready/)
}
async function resetColorByKeyboard(page:Page,projectId:string,picker:Locator){
 const summary=picker.locator('summary');await expectTarget44(summary);await tabIntoPicker(page,summary);await page.keyboard.press('Enter')
 const button=picker.getByRole('button',{name:'Сбросить цвет аватара'});await expectTarget44(button)
 for(let i=0;i<6&&!(await button.evaluate(el=>el===document.activeElement));i++)await page.keyboard.press('Tab')
 await expect(button).toBeFocused();await page.keyboard.press('Enter')
 await expect.poll(async()=>(await state(page,projectId)).people[0].avatar_color).toBeNull()
 await expect(picker).not.toHaveAttribute('open','')
 await expect(page.locator('.workspace-status')).toHaveClass(/status-ready/)
}

test('saved avatar colors persist across graph, tree, list and profile with keyboard and recoverable errors',async({page},testInfo)=>{
 const project=await create(page),personId=crypto.randomUUID(),recordId=crypto.randomUUID()
 await page.setViewportSize({width:1280,height:720})
 await command(page,project.id,{op:'add_person',id:personId,person:{given_names:'Синтетическая',family_name:'Тестовая',aliases:[],birth:null,death:null,notes:'',fields:[]},position:{id:personId,x:0,y:0}})
 const png=await page.evaluate(()=>{const canvas=document.createElement('canvas');canvas.width=80;canvas.height=80;const context=canvas.getContext('2d')!;context.fillStyle='rgb(40,120,80)';context.fillRect(0,0,80,80);return canvas.toDataURL('image/png').split(',')[1]})
 const uploaded=await page.request.post('/api/v1/projects/'+project.id+'/assets',{headers:{'x-familytree-session':await token(page),'content-type':'application/octet-stream'},data:Buffer.from(png,'base64')});expect(uploaded.ok(),await uploaded.text()).toBeTruthy()
 const asset=await uploaded.json()
 await command(page,project.id,{op:'add_record',id:recordId,record:{kind:'photo',title:'Синтетическое фото',description:'',date:null,people:[personId],asset_hash:asset.hash,original_name:'synthetic.png',links:[],faces:[{id:crypto.randomUUID(),person_id:personId,x:.1,y:.1,width:.8,height:.8}],claim_key:'',claim_status:'unverified',position:{x:280,y:0}}})
 await page.goto('/');await page.getByLabel('Открыть архив').selectOption(project.id)
 await expect(page.locator('.workspace-nav-trigger small')).toHaveText(project.name)
 const graphCard=page.locator('.graph-node-card.node-person')
 await expect(graphCard.locator('.node-avatar-crop')).toHaveCSS('visibility','visible')
 await graphCard.click({button:'right'})
 await page.getByRole('menuitem',{name:'Цвет и фон'}).click()
 const profilePicker=page.locator('.profile .avatar-color-picker')
 await expect(profilePicker.locator('summary')).toBeFocused()
 await selectColorByKeyboard(page,project.id,profilePicker,'Фиолетовый','purple')
 await expect(graphCard.locator('.person-avatar')).toHaveCSS('background-color','rgb(233, 224, 242)')
 await expect(page.locator('.inspector .person-portrait img')).toHaveCount(1)
 await page.getByRole('button',{name:'Свернуть подробности'}).click()
 await showNavigation(page)
 await page.getByLabel('Тема интерфейса').selectOption('dark')
 await expect(page.locator('html')).toHaveAttribute('data-theme','dark')
 for(const view of ['Дерево поколений','Свободный граф','Сеть знаний']){
  await switchView(page,view)
  await expect(graphCard.locator('.person-avatar')).toHaveCSS('background-color','rgb(233, 224, 242)')
  await expect(graphCard.locator('.node-avatar-crop')).toHaveCSS('visibility','visible')
 }
 await switchView(page,'Список')
 await page.locator('.list-view .person-select').click()
 await expect(page.locator('.person-portrait')).toHaveCSS('background-color','rgb(233, 224, 242)')
 await page.setViewportSize({width:390,height:844})
 await expect.poll(async()=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true)
 await page.screenshot({path:testInfo.outputPath('avatar-color-profile-mobile.png')})
 await resetColorByKeyboard(page,project.id,profilePicker)
 await profilePicker.locator('summary').focus();await page.keyboard.press('Enter')
 await expect(profilePicker.getByRole('button',{name:'Сбросить цвет аватара'})).toBeVisible()
 await page.route('**/api/v1/projects/*/commands',route=>route.fulfill({status:409,contentType:'application/json',body:JSON.stringify({code:'revision_conflict',message:'Синтетическая ошибка сохранения'})}))
 await profilePicker.getByRole('button',{name:'Фиолетовый'}).click()
 await expect(page.getByRole('alert')).toContainText('Синтетическая ошибка сохранения')
 await expect(profilePicker.getByRole('button',{name:'Сбросить цвет аватара'})).toHaveAttribute('aria-pressed','true')
 expect((await state(page,project.id)).people[0].avatar_color).toBeNull()
})
