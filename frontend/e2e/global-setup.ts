import {spawn,spawnSync} from 'node:child_process'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import type {FullConfig} from '@playwright/test'

export default async function globalSetup(_config:FullConfig){
 const frontend=resolve(dirname(fileURLToPath(import.meta.url)),'..')
 const root=mkdtempSync(join(tmpdir(),'familytree-e2e-'))
 const python=process.platform==='win32'
  ?resolve(frontend,'..','backend','.venv','Scripts','python.exe')
  :resolve(frontend,'..','backend','.venv','bin','python')
 const server=spawn(python,['../scripts/e2e_server.py'],{
  cwd:frontend,
  env:{...process.env,FAMILYTREE_E2E_DIR:root},
  stdio:['ignore','pipe','pipe'],
  detached:process.platform!=='win32',
  windowsHide:true,
 })
 let output=''
 server.stdout?.on('data',chunk=>{output+=chunk.toString()})
 server.stderr?.on('data',chunk=>{output+=chunk.toString()})
 const stop=async()=>{
  if(server.exitCode!==null||server.signalCode!==null)return
  if(process.platform==='win32'&&server.pid){
   spawnSync('taskkill',['/PID',String(server.pid),'/T','/F'],{stdio:'ignore',windowsHide:true})
  }else if(server.pid){
   try{process.kill(-server.pid,'SIGTERM')}catch{}
  }
  await Promise.race([
   new Promise<void>(resolveExit=>server.once('exit',()=>resolveExit())),
   new Promise(resolveExit=>setTimeout(resolveExit,5000)),
  ])
  if(server.exitCode===null&&server.signalCode===null){
   if(process.platform==='win32'&&server.pid)spawnSync('taskkill',['/PID',String(server.pid),'/T','/F'],{stdio:'ignore',windowsHide:true})
   else if(server.pid)try{process.kill(-server.pid,'SIGKILL')}catch{}
  }
 }
 const deadline=Date.now()+120_000
 while(Date.now()<deadline){
  if(server.exitCode!==null||server.signalCode!==null){
   throw new Error(`E2E server stopped before becoming healthy.\n${output}`)
  }
  try{
   if(output.includes('FAMILYTREE_SYNTHETIC_SOCKET_BOUND')){
    const response=await fetch('http://127.0.0.1:8765/api/v1/health')
    if(response.ok)return async()=>{await stop()}
   }
  }catch{}
  await new Promise(resolveWait=>setTimeout(resolveWait,200))
 }
 await stop()
 throw new Error(`E2E server did not become healthy.\n${output}`)
}
