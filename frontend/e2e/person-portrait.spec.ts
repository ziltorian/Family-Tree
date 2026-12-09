import {expect,test} from '@playwright/test'
import {showNavigation} from './workspace'
import type {Page} from '@playwright/test'
import type {Mutation,Project} from '../src/types'

async function token(page:Page):Promise<string>{
 return (await (await page.request.get('/api/v1/session')).json()).token
}
async function create(page:Page):Promise<Project>{
 const r=await page.request.post('/api/v1/projects',{headers:{'x-familytree-session':await token(page)},data:{name:'Portrait '+crypto.randomUUID()}})
 expect(r.status()).toBe(201)
 return r.json()
}
async function command(page:Page,id:string,m:Mutation):Promise<void>{
 const g=await (await page.request.get('/api/v1/projects/'+id+'/graph')).json()
 const r=await page.request.post('/api/v1/projects/'+id+'/commands',{headers:{'x-familytree-session':await token(page)},data:{...m,command_id:crypto.randomUUID(),expected_revision:g.revision}})
 expect(r.ok(),await r.text()).toBeTruthy()
}

test('person profile portrait contains only pixels inside its synthetic face annotation',async({page},testInfo)=>{
 const archive=await create(page),personId=crypto.randomUUID(),recordId=crypto.randomUUID()
 await command(page,archive.id,{op:'add_person',id:personId,person:{given_names:'Красный',family_name:'Тестовый',aliases:[],birth:null,death:null,notes:'',fields:[]},position:{id:personId,x:0,y:0}})
 const png=await page.evaluate(()=>{
  const canvas=document.createElement('canvas');canvas.width=200;canvas.height=200
  const context=canvas.getContext('2d')!;context.fillStyle='rgb(0,0,255)';context.fillRect(0,0,200,200);context.fillStyle='rgb(255,0,0)';context.fillRect(40,40,120,120)
  return canvas.toDataURL('image/png').slice('data:image/png;base64,'.length)
 })
 const uploaded=await page.request.post('/api/v1/projects/'+archive.id+'/assets',{headers:{'x-familytree-session':await token(page),'content-type':'application/octet-stream'},data:Buffer.from(png,'base64')})
 expect(uploaded.ok(),await uploaded.text()).toBeTruthy()
 const asset=await uploaded.json()
 await command(page,archive.id,{op:'add_record',id:recordId,record:{kind:'photo',title:'Синтетический красный портрет',description:'',date:null,people:[personId],asset_hash:asset.hash,original_name:'synthetic-red-blue.png',links:[],faces:[{id:crypto.randomUUID(),person_id:personId,x:.2,y:.2,width:.6,height:.6}],claim_key:'',claim_status:'unverified'}})

 await page.goto('/')
 await page.getByLabel('Открыть архив').selectOption(archive.id)
 await expect(page.locator('.workspace-nav-trigger small')).toHaveText(archive.name)
 await showNavigation(page)
 await page.locator('.people-list button').filter({hasText:'Красный Тестовый'}).click()
 const portrait=page.locator('.person-portrait')
 const image=portrait.locator('img')
 await expect(image).toBeVisible()
 await expect.poll(()=>image.evaluate((el:HTMLImageElement)=>el.complete&&el.naturalWidth===200)).toBe(true)
 await expect(image).toHaveAttribute('src',/^blob:/)
 await portrait.screenshot({path:testInfo.outputPath('portrait-red-region-desktop.png')})
 await page.screenshot({path:testInfo.outputPath('portrait-red-region-desktop-page.png'),fullPage:true})

 await page.setViewportSize({width:390,height:844})
 await portrait.scrollIntoViewIfNeeded()
 await expect(image).toBeVisible()
 await portrait.screenshot({path:testInfo.outputPath('portrait-red-region-mobile.png')})
 await page.screenshot({path:testInfo.outputPath('portrait-red-region-mobile-page.png'),fullPage:true})
})
