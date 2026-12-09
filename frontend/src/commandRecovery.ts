import {ApiError} from './api'
import type {Command,Graph} from './types'
export type Receipt={revision:number;command_id:string}
type Transport={send:(id:string,c:Command)=>Promise<Receipt>;read:(id:string)=>Promise<Graph>}
export function uncertain(error:unknown){
 return !(error instanceof ApiError)||error.status>=500||[408,425,429].includes(error.status)
}
// Do not build a second command from the form. The exact command, including
// generated entity IDs and expected_revision, is retained for every retry.
export async function commitAndRead(transport:Transport,id:string,command:Command,wait:(phase:'commit'|'refresh',error:unknown)=>Promise<void>):Promise<Graph>{
 let receipt:Receipt|undefined
 for(let attempt=0;!receipt;attempt++){
  try{
   const result=await transport.send(id,command)
   if(result.command_id!==command.command_id||!Number.isInteger(result.revision)||result.revision<command.expected_revision)throw Error('Некорректное подтверждение команды')
   receipt=result
  }catch(error){
   if(!uncertain(error))throw error
   if(attempt>=1)await wait('commit',error)
  }
 }
 for(let attempt=0;;attempt++){
  try{
   const next=await transport.read(id)
   if(next.id!==id||next.revision<receipt.revision)throw Error('Архив не содержит подтверждённую версию')
   return next
  }catch(error){
   if(attempt>=1)await wait('refresh',error)
  }
 }
}
