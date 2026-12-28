import { infer, isAvailable } from '../server/small.mjs'
import assert from 'node:assert/strict'
import {performance} from 'node:perf_hooks'

assert(isAvailable())
const opts = {
  system: '你是交易所值班员。按工单选择下一步查询工具，输出 JSON。tool 只能选 查链上确认、查内部入账、查提现签名。ticket 为工单号 TX-数字。不要解释。',
  schema: {
    type: 'object',
    properties: {
      tool: { type: 'string', enum: ['查链上确认', '查内部入账', '查提现签名'] },
      ticket: { type: 'string', minLength: 1, maxLength: 18 }
    },
    required: ['tool', 'ticket'], additionalProperties: false
  },
  maxTokens: 100
}
for (const [ticket, question, tool] of [
  ['TX-031', '对应的充值已经链上确认，用户余额仍是零。', '查内部入账'],
  ['TX-092', '提现订单在签名任务中等待 20 分钟，没有广播。', '查提现签名'],
  ['TX-507', '客户刚提交充值交易，想查链上确认数。', '查链上确认'],
  ['TX-222', '充值链上成功，余额未变。请看内部入账流水。', '查内部入账']
]) {
  const start=performance.now()
  const result = await infer({ ...opts, prompt: ticket + ' ' + question })
  assert(opts.schema.properties.tool.enum.includes(result.tool))
  console.log(ticket, Math.round(performance.now()-start)+'ms', 'tool correct?', result.tool===tool, 'ticket correct?', result.ticket===ticket)
}
const c=new AbortController()
const cancellation=infer({...opts,prompt:'TX-507 客户刚提交充值交易，想查链上确认数。',signal:c.signal})
setTimeout(()=>c.abort(),80)
await assert.rejects(cancellation,{name:'AbortError'})
console.log('aborted')
const result=await infer({
  system:'你是交易所值班员。只输出 JSON，steps 数组一到两项，每项是 name 为一个工具名称的对象。',
  prompt:'请根据异常选择工具，查充值确认数或查内部入账。充值链上确认数是多少？',
  schema:{type:'object',properties:{steps:{type:'array',minItems:1,maxItems:2,items:{type:'object',properties:{name:{enum:['查充值确认数','查内部入账']}}}}}}
})
assert(result.steps.length>=1 && result.steps.length<=2)
console.log('nested array after abort ok, first tool correct?',result.steps[0].name==='查充值确认数')
