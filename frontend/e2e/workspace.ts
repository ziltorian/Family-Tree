import {expect} from '@playwright/test'
import type {Page} from '@playwright/test'

async function show(page:Page,label:string){
 const button=page.getByRole('button',{name:label,exact:true})
 await expect(button).toBeVisible()
 if(await button.getAttribute('aria-expanded')!=='true')await button.click()
 await expect(button).toHaveAttribute('aria-expanded','true')
}

export const showNavigation=(page:Page)=>show(page,'Панель навигации')
export const showTools=(page:Page)=>show(page,'Инструменты представления')
export const showKnowledgeFilters=(page:Page)=>show(page,'Фильтры сети')
export async function switchView(page:Page,name:string){
 // Loading an archive closes navigation; wait for the load before opening it.
 await expect(page.locator('#workspace-sidebar nav[aria-label="Режимы архива"]')).toBeAttached()
 await expect(page.getByLabel('Открыть архив')).toBeEnabled()
 await showNavigation(page)
 await page.getByRole('navigation',{name:'Режимы архива'}).getByRole('button',{name,exact:true}).click()
}
