import {describe,it,expect,vi} from 'vitest'
import {commitAndRead} from './commandRecovery'
import {ApiError} from './api'
import type {Command,Graph} from './types'
const c={op:'add_person',command_id:'command',expected_revision:1,id:'person'} as Command
const graph={id:'p',revision:2} as Graph
describe('recover exact command',()=>{
 it('retries the identical payload when response is lost after commit',async()=>{
  const send=vi.fn().mockRejectedValueOnce(new TypeError('offline')).mockResolvedValue({command_id:c.command_id,revision:2})
  const read=vi.fn().mockResolvedValue(graph),wait=vi.fn().mockResolvedValue(undefined)
  expect(await commitAndRead({send,read},'p',c,wait)).toBe(graph)
  expect(send.mock.calls).toEqual([['p',c],['p',c]])
  expect(send.mock.calls[0][1]).toBe(send.mock.calls[1][1])
  expect(wait).not.toHaveBeenCalled()
 })
 it('does not resend an acknowledged mutation if graph read fails',async()=>{
  const send=vi.fn().mockResolvedValue({command_id:c.command_id,revision:2})
  const read=vi.fn().mockRejectedValueOnce(Error('offline')).mockRejectedValueOnce(Error('offline')).mockResolvedValue(graph)
  const wait=vi.fn().mockResolvedValue(undefined)
  await commitAndRead({send,read},'p',c,wait)
  expect(send).toHaveBeenCalledTimes(1);expect(wait.mock.calls[0][0]).toBe('refresh')
 })
 it('requires explicit retry after two ambiguous responses and stops on definite conflict',async()=>{
  const send=vi.fn().mockRejectedValueOnce(Error('offline')).mockRejectedValueOnce(Error('offline')).mockRejectedValue(new ApiError(409,'revision_conflict','conflict'))
  const wait=vi.fn().mockResolvedValue(undefined),read=vi.fn()
  await expect(commitAndRead({send,read},'p',c,wait)).rejects.toMatchObject({code:'revision_conflict'})
  expect(wait).toHaveBeenCalledTimes(1);expect(send.mock.calls.every(call=>call[1]===c)).toBe(true);expect(read).not.toHaveBeenCalled()
 })
})
