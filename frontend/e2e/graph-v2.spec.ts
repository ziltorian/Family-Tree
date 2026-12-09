import {expect,test} from '@playwright/test'
import {showNavigation,showTools,switchView} from './workspace'
import type {Page} from '@playwright/test'
import type {Graph,Mutation,Project} from '../src/types'
async function state(page:Page,id:string):Promise<Graph>{
 const r=await page.request.get('/api/v1/projects/'+id+'/graph');expect(r.ok()).toBeTruthy();return r.json()
}
async function token(page:Page):Promise<string>{return (await (await page.request.get('/api/v1/session')).json()).token}
async function create(page:Page):Promise<Project>{
 const r=await page.request.post('/api/v1/projects',{headers:{'x-familytree-session':await token(page)},data:{name:'Graph v2 '+crypto.randomUUID()}});expect(r.status()).toBe(201);return r.json()
}
async function command(page:Page,id:string,m:Mutation){
 const g=await state(page,id)
 const r=await page.request.post('/api/v1/projects/'+id+'/commands',{headers:{'x-familytree-session':await token(page)},data:{...m,command_id:crypto.randomUUID(),expected_revision:g.revision}});expect(r.ok(),await r.text()).toBeTruthy()
}
async function open(page:Page,p:Project){
 await page.goto('/');await page.getByLabel('Открыть архив').selectOption(p.id)
 await expect(page.locator('.workspace-nav-trigger small')).toHaveText(p.name)
}
const person=(name:string)=>({given_names:name,family_name:'Тестов',aliases:[],birth:null,death:null,notes:'',fields:[]})
async function seedPerson(page:Page,p:Project,name:string,x:number,y:number){
 const id=crypto.randomUUID();await command(page,p.id,{op:'add_person',id,person:person(name),position:{id,x,y}});return id
}
test('name history and living status persist, old surname is searchable',async({page})=>{
 const p=await create(page);await open(page,p)
 await page.locator('.workspace-actions').getByRole('button',{name:'Добавить человека',exact:true}).click()
 const form=page.locator('.inspector .person-form')
 await form.getByLabel('Имя',{exact:true}).fill('Анна')
 await form.getByLabel('Отчество',{exact:true}).fill('Ивановна')
 await form.getByLabel('Фамилия',{exact:true}).fill('Новая')
 await form.getByLabel('Фамилия при рождении / девичья').fill('Прежняя')
 await form.getByLabel('Жизненный статус').selectOption('alive')
 await form.getByText('История ФИО (0)',{exact:true}).click()
 await form.getByRole('button',{name:'+ Вариант ФИО',exact:true}).click()
 await form.getByLabel('Фамилия (вариант)').fill('Прежняя')
 await form.getByRole('button',{name:'Сохранить',exact:true}).click()
 await expect(page.locator('.workspace-status')).toContainText('Изменения сохранены')
 const g=await state(page,p.id)
 expect(g.people[0]).toMatchObject({patronymic:'Ивановна',birth_family_name:'Прежняя',life_status:'alive',death:null})
 expect(g.people[0].name_history?.[0].family_name).toBe('Прежняя')
 await open(page,p);expect((await state(page,p.id)).people).toEqual(g.people)
})
test('person profile shows stored roles and titles for linked places without changing archive data',async({page})=>{
 const p=await create(page),personId=await seedPerson(page,p,'Анна',0,0)
 const places=['Роддом № 1','Дом на Садовой','Городская больница'],roles=['Место рождения','Место проживания','Место смерти']
 const placeIds=[] as string[]
 for(const title of places){const id=crypto.randomUUID();placeIds.push(id);await command(page,p.id,{op:'add_record',id,record:{kind:'place',title,description:'',date:null,people:[],asset_hash:null,original_name:'',links:[],faces:[],claim_key:'',claim_status:'unverified',position:{x:0,y:0}}})}
 const typeId=crypto.randomUUID()
 for(let i=0;i<places.length;i++)await command(page,p.id,{op:'add_custom_link',id:crypto.randomUUID(),link:{type_id:typeId,from_kind:'person',from_id:personId,to_kind:'record',to_id:placeIds[i],note:'',details:{start:null,end:null,role:roles[i],status:'recorded',fields:[],source_ids:[]}},...(i===0?{new_type:{category:'link' as const,name:'Связано с местом',symmetric:false,retired:false,from_kinds:['person' as const],to_kinds:['record' as const]}}:{})})
 const documentId=crypto.randomUUID();await command(page,p.id,{op:'add_record',id:documentId,record:{kind:'event',title:'Событие',description:'',date:null,people:[],asset_hash:null,original_name:'',links:[],faces:[],claim_key:'',claim_status:'unverified',position:{x:0,y:0}}})
 await command(page,p.id,{op:'add_custom_link',id:crypto.randomUUID(),link:{type_id:typeId,from_kind:'person',from_id:personId,to_kind:'record',to_id:documentId,note:'',details:{start:null,end:null,role:'Составитель',status:'recorded',fields:[],source_ids:[]}}})
 const before=await state(page,p.id);await open(page,p)
 await showNavigation(page)
 await page.locator('.people-list button').filter({hasText:'Анна'}).click()
 const profile=page.locator('.inspector')
 for(let i=0;i<places.length;i++){await expect(profile.getByRole('button',{name:`Связано с местом · ${roles[i]} · ${places[i]} · изменить`,exact:true})).toBeVisible()}
 await expect(profile.getByRole('button',{name:'Связано с местом · изменить',exact:true})).toBeVisible()
 await profile.getByRole('button',{name:`Связано с местом · ${roles[0]} · ${places[0]} · изменить`,exact:true}).click()
 const edit=page.locator('.inspector .person-form')
 await expect(edit.getByLabel('Роль / должность')).toHaveValue(roles[0])
 await expect(edit.getByLabel('К карточке')).toHaveValue('r:'+placeIds[0])
 expect(await state(page,p.id)).toEqual(before)
})
test('custom card schema can be reused directly on the free graph',async({page})=>{
 const p=await create(page);await open(page,p)
 await showNavigation(page)
 await page.getByText('Управление архивом',{exact:true}).click()
 await page.getByRole('button',{name:'Типы карточек и связей',exact:true}).click()
 await page.getByRole('button',{name:'+ Тип карточки',exact:true}).click()
 await page.getByLabel('Название типа').fill('Образование')
 await page.getByRole('button',{name:'+ Поле схемы',exact:true}).click()
 await page.getByLabel('Название поля').fill('Школа')
 await page.getByRole('button',{name:'Сохранить тип',exact:true}).click()
 await expect(page.locator('.type-card')).toContainText('Образование')
 await page.locator('.type-manager').getByRole('button',{name:'Закрыть',exact:true}).click()
 // An empty graph may present a start hint; seed a person first to exercise the normal canvas.
 const a=await seedPerson(page,p,'Первый',0,0);expect(a).toBeTruthy();await open(page,p)
 for(const title of ['Первый курс','Второй курс']){
  await page.getByRole('button',{name:'Создать узел графа',exact:true}).click()
  await page.getByRole('menu',{name:'Холст'}).getByRole('menuitem',{name:'+ Образование',exact:true}).click()
  const form=page.locator('.inspector .person-form')
  await form.getByLabel('Название',{exact:true}).fill(title)
  await form.getByLabel('Школа',{exact:true}).fill('Тестовый институт')
  await form.getByRole('button',{name:'Сохранить',exact:true}).click()
  await expect(page.locator('.workspace-status')).toContainText('Изменения сохранены')
 }
 const g=await state(page,p.id);expect(g.records.length).toBe(2);expect(g.types?.[0].usage_count).toBe(2)
 expect(g.records.every(r=>r.kind==='custom'&&r.custom_type_id===g.types?.[0].id&&Object.values(r.custom_values||{}).includes('Тестовый институт'))).toBe(true)
 await open(page,p);await expect(page.locator('.react-flow__node')).toHaveCount(3)
})
test('layout preview is read only, apply and undo include records',async({page})=>{
 const p=await create(page);const a=await seedPerson(page,p,'Первый',123,87)
 const id=crypto.randomUUID()
 await command(page,p.id,{op:'add_record',id,record:{kind:'event',title:'Свадьба',description:'',date:null,people:[a],asset_hash:null,original_name:'',links:[],faces:[],claim_key:'',claim_status:'unverified',position:{x:789,y:456}}})
 await open(page,p);const before=await state(page,p.id)
 await showTools(page)
 await page.getByRole('button',{name:'Авторазмещение',exact:true}).click()
 await expect(page.locator('.layout-preview')).toBeVisible()
 await page.getByRole('button',{name:'Свернуть авторазмещение'}).click()
 await expect(page.locator('.layout-preview select').first()).toBeHidden()
 await page.getByRole('button',{name:'Развернуть авторазмещение'}).click()
 await expect(page.getByRole('combobox',{name:/^Алгоритм/})).toBeVisible()
 expect((await state(page,p.id)).revision).toBe(before.revision)
 await page.locator('.layout-preview').getByRole('button',{name:'Отмена',exact:true}).click()
 expect(await state(page,p.id)).toEqual(before)
 await showTools(page)
 await page.getByRole('button',{name:'Авторазмещение',exact:true}).click()
 await page.locator('.layout-preview').getByRole('button',{name:'Применить',exact:true}).click()
 await expect.poll(async()=> (await state(page,p.id)).revision).toBe(before.revision+1)
 expect((await state(page,p.id)).records[0].position).not.toEqual(before.records[0].position)
 await showTools(page)
 await page.getByRole('button',{name:'↶ Отменить',exact:true}).click()
 await expect.poll(async()=> (await state(page,p.id)).records[0].position).toEqual(before.records[0].position)
})
test('generation tree groups shuffled kinship branches without changing archive positions',async({page})=>{
 const p=await create(page),ids=new Map<string,string>()
 for(const [index,name] of ['A','D','C','F','B','E'].entries())ids.set(name,await seedPerson(page,p,name,index*170,80+index*35))
 for(const [parent,child] of [['A','C'],['B','C'],['D','F'],['E','F']])await command(page,p.id,{op:'add_relationship',id:crypto.randomUUID(),relationship:{from_id:ids.get(parent)!,to_id:ids.get(child)!,kind:'parent',subtype:'unspecified',note:''}})
 await open(page,p)
 const before=await state(page,p.id)
 await switchView(page,'Дерево поколений')
 await expect(page.locator('.workspace-nav-trigger strong')).toHaveText('Дерево поколений')
 const nodes=page.locator('.react-flow__node')
 await expect(nodes).toHaveCount(6)
 // Compare relative screen rows because React Flow may center the complete tree in the viewport.
 const boxes=await Promise.all(Array.from({length:6},(_,i)=>nodes.nth(i).boundingBox()))
 const top=Math.min(...boxes.map(box=>box!.y)),bottom=Math.max(...boxes.map(box=>box!.y))
 const topRow=[] as {box:NonNullable<typeof boxes[number]>;name:string}[]
 for(let i=0;i<boxes.length;i++)topRow.push({box:boxes[i]!,name:(await nodes.nth(i).locator('strong').innerText()).trim().split(/\s+/)[0]})
 expect(topRow.filter(item=>Math.abs(item.box!.y-top)<10).sort((a,b)=>a.box!.x-b.box!.x).map(item=>item.name)).toEqual(['A','B','D','E'])
 expect(topRow.filter(item=>Math.abs(item.box!.y-bottom)<10).sort((a,b)=>a.box!.x-b.box!.x).map(item=>item.name)).toEqual(['C','F'])
 expect(await state(page,p.id)).toEqual(before)
})
test('generation tree aligns partners with asymmetric ancestry without changing archive data',async({page},testInfo)=>{
 const p=await create(page),ids=new Map<string,string>()
 for(const [index,name] of ['P','A','B'].entries())ids.set(name,await seedPerson(page,p,name,index*220,70+index*45))
 for(const relationship of [
  {from_id:ids.get('P')!,to_id:ids.get('A')!,kind:'parent' as const,subtype:'biological' as const,note:''},
  {from_id:ids.get('A')!,to_id:ids.get('B')!,kind:'partner' as const,subtype:'unspecified' as const,note:''}
 ])await command(page,p.id,{op:'add_relationship',id:crypto.randomUUID(),relationship})
 await open(page,p);const before=await state(page,p.id)
 await switchView(page,'Свободный граф')
 await page.locator('.graph-canvas').press('Shift+F10')
 await page.getByRole('menuitem',{name:'Показать мини-карту',exact:true}).click()
 await expect(page.locator('.react-flow__minimap')).toBeVisible()
 await switchView(page,'Дерево поколений')
 await expect(page.locator('.workspace-nav-trigger strong')).toHaveText('Дерево поколений')
 await expect(page.locator('.react-flow__minimap')).toHaveCount(0)
 const nodes=page.locator('.react-flow__node')
 const cards=await Promise.all(['P','A','B'].map(name=>page.locator('.react-flow__node[data-id="'+ids.get(name)+'"]')))
 for(const card of cards){
  await expect(card).toBeVisible()
  expect(await card.evaluate(el=>{const rect=el.getBoundingClientRect(),top=document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2);return top===el||!!top&&el.contains(top)})).toBe(true)
 }
 const boxes=await Promise.all(cards.map(card=>card.boundingBox()))
 expect(boxes.every(Boolean)).toBeTruthy()
 expect(boxes[0]!.y).toBeLessThan(boxes[1]!.y)
 expect(Math.abs(boxes[1]!.y-boxes[2]!.y)).toBeLessThan(10)
 expect(await state(page,p.id)).toEqual(before)
 await page.screenshot({path:testInfo.outputPath('partner-generation-desktop.png'),fullPage:true})
})
test('show relatives focuses blood relations through siblings children without changing archive data',async({page})=>{
 const p=await create(page),ids=new Map<string,string>()
 for(const [index,name] of ['Focus','Parent','SecondParent','Grandparent','GreatGrandparent','Sibling','Niece','Partner','PartnerParent','AdoptedChild','UnspecifiedChild'].entries())ids.set(name,await seedPerson(page,p,name,index*190,80+index*30))
 const parent=(from:string,to:string,subtype:'biological'|'adoptive'|'unspecified'='biological')=>({from_id:ids.get(from)!,to_id:ids.get(to)!,kind:'parent' as const,subtype,note:''})
 const relationships=[parent('GreatGrandparent','Grandparent'),parent('Grandparent','Parent'),parent('Parent','Focus'),parent('SecondParent','Focus'),parent('Parent','Sibling'),parent('Sibling','Niece'),{from_id:ids.get('Focus')!,to_id:ids.get('Partner')!,kind:'partner' as const,subtype:'unspecified' as const,note:''},parent('PartnerParent','Partner'),parent('Focus','AdoptedChild','adoptive'),parent('Focus','UnspecifiedChild','unspecified')]
 for(const relationship of relationships)await command(page,p.id,{op:'add_relationship',id:crypto.randomUUID(),relationship})
 await open(page,p)
 const before=await state(page,p.id)
 await showNavigation(page)
 await page.locator('.people-list button').filter({hasText:'Focus'}).click()
 await showTools(page)
 await page.getByRole('button',{name:'Показать родных',exact:true}).click()
 const expected=['Focus','Parent','SecondParent','Grandparent','GreatGrandparent','Sibling','Niece']
 await expect(page.locator('.react-flow__node')).toHaveCount(expected.length)
 for(const name of expected)await expect(page.locator('.react-flow__node[data-id="'+ids.get(name)+'"]')).toHaveCount(1)
 for(const name of ['Partner','PartnerParent','AdoptedChild','UnspecifiedChild'])await expect(page.locator('.react-flow__node[data-id="'+ids.get(name)+'"]')).toHaveCount(0)
 expect(await state(page,p.id)).toEqual(before)
 await showTools(page)
 await page.getByRole('button',{name:'Весь граф',exact:true}).click()
 await expect(page.locator('.react-flow__node')).toHaveCount(ids.size)
 expect(await state(page,p.id)).toEqual(before)
})
test('partner edge handle can assign both parents in one operation',async({page})=>{
 const p=await create(page),a=await seedPerson(page,p,'Первый',0,0),b=await seedPerson(page,p,'Второй',350,0),c=await seedPerson(page,p,'Ребёнок',170,300)
 await command(page,p.id,{op:'add_relationship',id:crypto.randomUUID(),relationship:{from_id:a,to_id:b,kind:'partner',subtype:'married',note:''}})
 await open(page,p)
 const before=await state(page,p.id)
 const handle=page.getByRole('button',{name:'Добавить ребёнка к союзу',exact:true})
 const sourceBox=await handle.boundingBox(),targetBox=await page.locator('.react-flow__node[data-id="'+c+'"]').boundingBox()
 expect(sourceBox&&targetBox).toBeTruthy()
 await page.mouse.move(sourceBox!.x+sourceBox!.width/2,sourceBox!.y+sourceBox!.height/2)
 await page.mouse.down()
 await page.mouse.move(targetBox!.x+targetBox!.width/2,targetBox!.y+targetBox!.height/2,{steps:8})
 await page.mouse.up()
 const form=page.locator('form.person-form').filter({hasText:'Ребёнок союза'})
 await expect(form).toBeVisible()
 await expect(form.locator('select').first()).toHaveValue(c)
 await form.locator('select').first().selectOption(c)
 for(const box of await form.getByLabel('Добавить как родителя',{exact:true}).all())await box.check()
 await form.getByRole('button',{name:'Сохранить родство',exact:true}).click()
 await expect.poll(async()=> (await state(page,p.id)).relationships.filter(r=>r.kind==='parent'&&r.to_id===c).length).toBe(2)
 expect((await state(page,p.id)).revision).toBe(before.revision+1)
 await showTools(page)
 await page.getByRole('button',{name:'↶ Отменить',exact:true}).click()
 await expect.poll(async()=> (await state(page,p.id)).relationships.length).toBe(1)
})
test('multi-parent routes avoid cards when parents are below a tightly spaced child',async({page})=>{
 const p=await create(page),a=await seedPerson(page,p,'Нижний первый',0,110),b=await seedPerson(page,p,'Нижний второй',350,110),c=await seedPerson(page,p,'Ребёнок маршрута',170,0)
 const rels=[a,b].map(from_id=>({id:crypto.randomUUID(),from_id,to_id:c}))
 for(const r of rels)await command(page,p.id,{op:'add_relationship',id:r.id,relationship:{from_id:r.from_id,to_id:r.to_id,kind:'parent',subtype:'biological',note:''}})
 await open(page,p)
 const child=await page.locator('.react-flow__node[data-id="'+c+'"]').boundingBox();expect(child).toBeTruthy()
 const parents=await Promise.all([a,b].map(id=>page.locator('.react-flow__node[data-id="'+id+'"]').boundingBox()))
 expect(parents.every(Boolean)).toBeTruthy()
 for(const rel of rels){
  const edge=page.locator('.react-flow__edge[data-id="'+rel.id+'"]')
  const path=edge.locator('path.react-flow__edge-path').first()
  await expect(path).toBeVisible()
  const clear=await path.evaluate(el=>{
   const path=el as SVGPathElement
   const matrix=path.getScreenCTM()!
   const length=path.getTotalLength()
   const boxes=[...document.querySelectorAll('.react-flow__node')].map(node=>node.getBoundingClientRect())
   const d=path.getAttribute('d')||''
   for(let i=1;i<100;i++){
    const {x,y}=path.getPointAtLength(length*i/100).matrixTransform(matrix)
    if(boxes.some(b=>x>b.left+4&&x<b.right-4&&y>b.top+4&&y<b.bottom-4))return {clear:false,point:[x,y],d}
   }
   return {clear:d.includes('C'),d}
  })
  expect(clear.clear,'branch should avoid every card: '+JSON.stringify(clear)).toBe(true)
  const clickPoint=await edge.locator('path.react-flow__edge-interaction').evaluate(el=>{
   const p=el as SVGPathElement,point=p.getPointAtLength(p.getTotalLength()*.2),screen=point.matrixTransform(p.getScreenCTM()!)
   return {x:screen.x,y:screen.y}
  })
  await page.mouse.click(clickPoint.x,clickPoint.y)
  const editor=page.locator('form.person-form')
  await expect(editor).toBeVisible()
  await expect(editor.locator('select').nth(0)).toHaveValue(rel.from_id)
  await expect(editor.locator('select').nth(2)).toHaveValue(c)
  await page.getByRole('button',{name:'Отмена',exact:true}).click()
 }
 const graph=await state(page,p.id)
 expect(graph.relationships.filter(r=>r.kind==='parent'&&r.to_id===c)).toHaveLength(2)
 expect(graph.relationships.filter(r=>r.kind==='partner')).toHaveLength(0)
})
test('person edge handles stay centered on their node anchors while hovered',async({page})=>{
 const p=await create(page);await seedPerson(page,p,'Ручки',0,0);await open(page,p)
 const node=page.locator('.react-flow__node').first()
 const nodeBox=await node.boundingBox();expect(nodeBox).toBeTruthy()
 for(const [side,anchorY] of [['top',0],['bottom',1]] as const){
  const handle=node.locator(side==='top'?'[data-handleid="in"]':'[data-handleid="out"]')
  const before=await handle.boundingBox();expect(before).toBeTruthy()
  const anchor={x:nodeBox!.x+nodeBox!.width/2,y:nodeBox!.y+nodeBox!.height*anchorY}
  expect(Math.abs(before!.x+before!.width/2-anchor.x)).toBeLessThanOrEqual(1)
  expect(Math.abs(before!.y+before!.height/2-anchor.y)).toBeLessThanOrEqual(1)
  await handle.hover()
  const after=await handle.boundingBox();expect(after).toBeTruthy()
  expect(Math.abs(after!.x+after!.width/2-anchor.x)).toBeLessThanOrEqual(1)
  expect(Math.abs(after!.y+after!.height/2-anchor.y)).toBeLessThanOrEqual(1)
 }
})
test('continue a connection from an empty canvas or a node menu and save a place role',async({page})=>{
 const p=await create(page)
 const person=await seedPerson(page,p,'Поселенец',0,0),place=crypto.randomUUID()
 await command(page,p.id,{op:'add_record',id:place,record:{kind:'place',title:'Синтетический хутор',description:'',date:null,people:[],asset_hash:null,original_name:'',links:[],faces:[],claim_key:'',claim_status:'unverified',position:{x:320,y:220}}})
 await open(page,p)
 const node=page.locator('.react-flow__node[data-id="'+person+'"]')
 const port=node.locator('[data-handleid="out"]')
 await expect(port).toBeVisible()
 const anchor=(await port.boundingBox())!
 await page.mouse.move(anchor.x+anchor.width/2,anchor.y+anchor.height/2)
 await page.mouse.down()
 await page.mouse.move(70,80,{steps:16})
 await page.mouse.up()
 const connection=page.getByRole('dialog',{name:'Создать или соединить узел'})
 await expect(connection.getByLabel('Найти карточку')).toBeFocused()
 await connection.getByRole('button',{name:'Отмена',exact:true}).click()
 await node.click({button:'right'})
 await page.getByRole('menuitem',{name:'Продолжить связь',exact:true}).click()
 await connection.getByLabel('Найти карточку').fill('Хутор')
 await connection.getByRole('button',{name:'Синтетический хутор',exact:true}).click()
 const form=page.locator('#workspace-inspector .person-form')
 await expect(form.getByLabel('К карточке')).toHaveValue('r:'+place)
 await form.getByLabel('Название нового типа').fill('Связано с местом')
 await form.getByLabel('Роль / должность').fill('Место жительства')
 await form.getByRole('button',{name:'Сохранить связь',exact:true}).click()
 await expect.poll(async()=>(await state(page,p.id)).custom_links?.[0]?.details?.role).toBe('Место жительства')
 await expect(page.locator('.workspace-status')).toHaveClass(/status-ready/)
 await expect(form).toHaveCount(0)
 await node.click({button:'right'})
 await page.getByRole('menuitem',{name:'Открыть карточку',exact:true}).click()
 await expect(page.locator('.profile-places')).toContainText('Синтетический хутор')
})
