import { deepStatus, inferDeep } from './deep.mjs'
import { infer, inferText, isAvailable } from './small.mjs'
import { makeProvider } from './provider.mjs'

export const status = () => ({ deep: deepStatus(), small: isAvailable() })
export function invalid(message) {
  return Object.assign(new Error(message), { status: 400 })
}
export function clean(s, max) {
  if (typeof s !== 'string' || !s.trim() || s.trim().length > max)
    throw invalid('请填写 1 至 ' + max + ' 字的有效文本。')
  if (/\b(?:sk-[\w-]{14,}|[0-9a-f]{64})\b|-----BEGIN [A-Z ]*PRIVATE KEY|[\w.+-]+@[\w.-]+\.[a-z]{2,}/i.test(s))
    throw invalid('请移除密钥、地址或个人资料后重试。')
  return s.trim()
}

function stripThoughts(raw) {
  return String(raw || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim()
}

function toJsonSchema(fields) {
  const properties = {}
  for (const [k, spec] of Object.entries(fields)) {
    if (spec.enum) {
      properties[k] = { enum: spec.enum }
    } else {
      properties[k] = {
        type: spec.type || 'string',
        ...(spec.minLen ? { minLength: spec.minLen } : {}),
      }
    }
  }
  return {
    type: 'object',
    properties,
    required: Object.keys(fields),
    additionalProperties: false,
  }
}

function parse(text, fields) {
  let value
  const stripped = stripThoughts(text)
  const trimmed = stripped.replace(/^(?:```|~~~)(?:json)?\s*|\s*(?:```|~~~)$/gi, '')
  try {
    value = JSON.parse(trimmed)
  } catch {
    const start = trimmed.indexOf('{')
    const end = trimmed.lastIndexOf('}')
    if (start >= 0 && end > start) {
      try {
        value = JSON.parse(trimmed.slice(start, end + 1))
      } catch {}
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw Error('模型没有返回可验证的字段，请重新运行。')
  for (const [k, spec] of Object.entries(fields)) {
    const maxLen = spec.maxLen || 650
    const v = typeof value?.[k] === 'string' ? value[k].trim() : ''
    if (!v || (spec.enum && !spec.enum.includes(v))) {
      throw Error('模型没有返回可验证的字段，请重新运行。')
    }
    value[k] = v.slice(0, maxLen)
  }
  return Object.fromEntries(Object.keys(fields).map((k) => [k, value[k]]))
}

const CLOUD_BASES = [
  'https://api.deepseek.com',
  'https://api.openai.com/v1',
  'https://dashscope.aliyuncs.com/compatible-mode/v1',
  'https://openrouter.ai/api/v1',
]

export function createModel({ engine, cloud }, signal, emit = () => {}) {
  if (!['hybrid', 'deep', 'small', 'cloud'].includes(engine)) throw invalid('请选择推理模式。')
  let api
  if (engine === 'cloud') {
    if (cloud?.confirmed !== true || !CLOUD_BASES.includes(cloud.base))
      throw invalid('请确认云端服务商和本次调用。')
    api = makeProvider({ base: cloud.base, key: cloud.key, model: cloud.model })
  }
  let used = 0

  async function ask({ system, prompt, fields, final = false, task, maxTokens = 120 }) {
    const large = engine === 'deep' || (engine === 'hybrid' && final)
    const name = api?.info.model || (large ? 'Qwen3-8B' : 'Qwen3-0.6B')
    const schema = toJsonSchema(fields)
    const input = { system, prompt, schema, maxTokens, signal }
    const start = Date.now()
    emit({ type: 'working', task, model: name })
    let value,
      model = name
    if (api) {
      const format = Object.fromEntries(
        Object.entries(fields).map(([k, v]) => [k, v.enum || v.hint || '简明专业中文文本']),
      )
      const reply = await api.chat({
        messages: [
          {
            role: 'system',
            content:
              system +
              '\n只返回一个合法的 JSON 对象（不要包含 Markdown 代码块之外的多余文字）。每一项都填单个字符串，有候选枚举时必须严格任选其一。字段定义：' +
              JSON.stringify(format),
          },
          { role: 'user', content: prompt },
        ],
        signal,
        maxTokens: 2500,
      })
      model = reply.model
      value = parse(reply.message.content || '', fields)
    } else {
      let raw
      if (large) {
        try {
          raw = await inferDeep(input)
        } catch (err) {
          if (engine !== 'hybrid' || signal.aborted) throw err
          model = 'Qwen3-0.6B'
          emit({ type: 'working', task: task + '（8B 受限，自动回退 0.6B）', model })
          raw = await infer({ ...input, signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]) })
        }
      } else {
        raw = await infer({ ...input, signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]) })
      }
      value = parse(JSON.stringify(raw), fields)
    }
    signal.throwIfAborted()
    used++
    const ms = Date.now() - start
    emit({ type: 'inferred', task, model, ms })
    return { value, model, ms }
  }

  async function chat({ system, prompt, task = 'AI 追问解答', maxTokens = 380 }) {
    const large = engine === 'deep' || engine === 'hybrid'
    const name = api?.info.model || (large ? 'Qwen3-8B' : 'Qwen3-0.6B')
    const start = Date.now()
    emit({ type: 'working', task, model: name })
    let text = '',
      model = name
    if (api) {
      const reply = await api.chat({
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: prompt },
        ],
        signal,
        maxTokens: 1600,
      })
      model = reply.model
      text = stripThoughts(reply.message.content || '')
    } else if (large) {
      try {
        text = await inferDeep({ system, prompt, maxTokens, signal, mode: 'text' })
      } catch (err) {
        if (engine !== 'hybrid' || signal.aborted) throw err
        model = 'Qwen3-0.6B'
        emit({ type: 'working', task: task + '（内存保护，自动切换 0.6B 极速解答）', model })
        text = await inferText({
          system,
          prompt,
          maxTokens,
          signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
        })
      }
    } else {
      text = await inferText({
        system,
        prompt,
        maxTokens,
        signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
      })
    }
    signal.throwIfAborted()
    used++
    const ms = Date.now() - start
    emit({ type: 'inferred', task, model, ms })
    return { text: text.slice(0, 1200), model, ms }
  }

  return {
    ask,
    chat,
    engine,
    get used() {
      return used
    },
  }
}
