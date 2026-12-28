// Server-only Chat Completions transport. Never pass a provider response or its request headers to the UI.
const RESPONSE_LIMIT = 1024 * 1024

class ProviderError extends Error {
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}

function endpoint(base) {
  const invalid = new ProviderError(
    400,
    'bad_base',
    '请填写完整的模型服务地址，远程服务须使用 HTTPS，地址中不能包含密钥或查询参数。',
  )
  if (typeof base !== 'string') throw invalid
  base = base.trim()
  if (!/^https?:\/\/[^/]/i.test(base) || /[?#@\\\s\u0000-\u001f]/.test(base)) throw invalid
  let url
  try {
    url = new URL(base)
  } catch {
    throw invalid
  }
  const local = ['127.0.0.1', 'localhost'].includes(url.hostname)
  if (local && !/^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?(?:\/|$)/i.test(base)) throw invalid
  if (!local && url.protocol !== 'https:') throw invalid
  const path = url.pathname.replace(/\/+$/, '')
  url.pathname = path.endsWith('/chat/completions') ? path : path + '/chat/completions'
  return { url, local }
}

function upstreamFailure(status, data, hasTools) {
  const detail = data?.error ?? data
  const code = typeof detail?.code === 'string' ? detail.code : ''
  const message =
    typeof detail === 'string' ? detail : typeof detail?.message === 'string' ? detail.message : ''
  if (status === 401 || status === 403)
    return new ProviderError(status, 'bad_credentials', '模型服务拒绝访问，请检查 API Key 和模型权限。')
  if (status === 402 || code === 'insufficient_quota')
    return new ProviderError(status, 'no_quota', '模型服务额度不足，请检查余额或更换模型。')
  if (status === 429) return new ProviderError(status, 'rate_limited', '模型服务调用频率超限，请稍后重试。')
  if (status === 408 || status === 504)
    return new ProviderError(504, 'timeout', '模型服务响应超时，请重试或切换模型。')
  if (status >= 400 && status < 500) {
    if (
      /^(model_not_found|invalid_model|model_not_exist)$/i.test(code) ||
      /\bmodel\b.{0,160}(not found|does not exist|unknown|not exist)|unknown model|模型.{0,80}不存在/i.test(
        message,
      )
    ) {
      return new ProviderError(status, 'bad_model', '找不到指定模型，请检查模型名称及访问权限。')
    }
    // Only an explicit capability error may trigger the agent's text protocol.
    const capability = message
      .replace(/['"]/g, '')
      .replace(/\b(?:function|tool)[ _-](?:calls?|calling|use)\b/gi, 'tools')
    const unsupported =
      /^(tools_unsupported|unsupported_tools|tool_use_not_supported)$/i.test(code) ||
      (code === 'unsupported_parameter' && detail?.param === 'tools') ||
      /\b(?:does not support|doesnt support|unsupported|no support for)\s+(?:the\s+)?tools\b(?!\[|\.\w)/i.test(
        capability,
      ) ||
      /\btools\s+(?:(?:is|are)\s+)?(?:not supported|unsupported)|不支持(?:使用)?工具(?:调用)?(?!参数|格式)/i.test(
        capability,
      )
    if (hasTools && unsupported)
      return new ProviderError(status, 'tools_unsupported', '当前模型不支持工具调用。')
    if (status === 404)
      return new ProviderError(404, 'bad_base', '找不到模型服务接口，请检查地址和版本路径。')
    return new ProviderError(status, 'bad_request', '模型服务拒绝了请求，请检查模型参数和接口兼容性。')
  }
  return new ProviderError(502, 'upstream_error', '模型服务暂时不可用，请稍后重试。')
}

function invalidReply() {
  return new ProviderError(502, 'invalid_response', '模型未返回完整有效的回答，未采用本轮结果。')
}

async function readJSON(response) {
  if (!response.body || Number(response.headers.get('content-length')) > RESPONSE_LIMIT) {
    await response.body?.cancel()
    throw invalidReply()
  }
  const chunks = []
  let size = 0
  for await (const chunk of response.body) {
    size += chunk.byteLength
    if (size > RESPONSE_LIMIT) throw invalidReply()
    chunks.push(chunk)
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)))
  } catch {
    throw invalidReply()
  }
}

function parseResult(data, model, hasTools) {
  if (data?.error || !Array.isArray(data?.choices) || data.choices.length !== 1) throw invalidReply()
  const { finish_reason: reason, message } = data.choices[0] ?? {}
  if (reason === 'length')
    throw new ProviderError(502, 'truncated', '模型回答被截断，请提高输出上限或缩短问题。')
  if (reason === 'content_filter' || message?.refusal)
    throw new ProviderError(502, 'refused', '模型未能回答本次问题，请调整输入后再试。')
  if (!['stop', 'tool_calls'].includes(reason) || message?.role !== 'assistant') throw invalidReply()
  const { content = null, reasoning_content: reasoning } = message
  const calls = message.tool_calls ?? []
  if (content != null && typeof content !== 'string') throw invalidReply()
  if (!Array.isArray(calls) || calls.length > 64 || (!hasTools && calls.length)) throw invalidReply()
  if (!calls.length && (reason === 'tool_calls' || !content?.trim())) throw invalidReply()
  const clean = { role: 'assistant', content }
  // Some providers require this field on the next tool turn. It stays in server memory.
  if (reasoning != null) {
    if (typeof reasoning !== 'string') throw invalidReply()
    clean.reasoning_content = reasoning
  }
  if (calls.length) {
    const ids = new Set()
    clean.tool_calls = calls.map((call) => {
      const { id, type, function: fn } = call ?? {}
      if (
        type !== 'function' ||
        typeof id !== 'string' ||
        !id.trim() ||
        id.length > 256 ||
        ids.has(id) ||
        typeof fn?.name !== 'string' ||
        !/^[\w-]{1,64}$/.test(fn.name) ||
        typeof fn.arguments !== 'string'
      )
        throw invalidReply()
      ids.add(id)
      return { id, type, function: { name: fn.name, arguments: fn.arguments } }
    })
  }
  if (data.usage != null && (typeof data.usage !== 'object' || Array.isArray(data.usage)))
    throw invalidReply()
  const { prompt_tokens: input = 0, completion_tokens: output = 0 } = data.usage ?? {}
  if (![input, output].every((n) => Number.isSafeInteger(n) && n >= 0)) throw invalidReply()
  const actual = data.model ?? model
  if (typeof actual !== 'string' || !actual.trim() || actual.length > 256 || /[\x00-\x1f]/.test(actual))
    throw invalidReply()
  return { message: clean, usage: { input, output }, model: actual }
}

export function makeProvider({ base, model, key = '' } = {}, { fetchImpl = fetch, timeoutMs = 60_000 } = {}) {
  const { url, local } = endpoint(base)
  if (typeof model !== 'string' || !model.trim() || model.length > 256 || /[\x00-\x1f]/.test(model)) {
    throw new ProviderError(400, 'bad_model', '请填写有效的模型名称。')
  }
  model = model.trim()
  if (typeof key !== 'string' || (!local && !key.trim()) || /[^\x21-\x7e]/.test(key.trim())) {
    throw new ProviderError(400, 'bad_credentials', '请在本地配置有效的 API Key。')
  }
  key = key.trim()

  async function chat({ messages, tools, signal, maxTokens }) {
    const hasTools = Boolean(tools?.length)
    const payload = { model, messages, stream: false }
    if (hasTools) payload.tools = tools
    // Limit latency across multiple tool turns on the official Flash endpoint.
    if (url.hostname === 'api.deepseek.com' && ['deepseek-flash', 'deepseek-v4-flash'].includes(model)) {
      payload.thinking = { type: 'disabled' }
    }
    if (maxTokens != null) {
      if (!Number.isSafeInteger(maxTokens) || maxTokens < 1)
        throw new ProviderError(400, 'bad_request', '模型输出上限须为正整数。')
      payload[url.hostname === 'api.openai.com' ? 'max_completion_tokens' : 'max_tokens'] = maxTokens
    }
    const headers = { 'Content-Type': 'application/json' }
    if (key) headers.Authorization = 'Bearer ' + key
    const deadline = AbortSignal.timeout(timeoutMs)
    const combined = signal ? AbortSignal.any([signal, deadline]) : deadline
    try {
      combined.throwIfAborted()
      const response = await fetchImpl(url.href, {
        method: 'POST',
        redirect: 'manual',
        headers,
        body: JSON.stringify(payload),
        signal: combined,
      })
      if (response.redirected || (response.status >= 300 && response.status < 400)) {
        await response.body?.cancel()
        throw new ProviderError(502, 'redirect', '已阻止模型服务重定向，请填写最终接口地址。')
      }
      const data = await readJSON(response).catch((error) => {
        if (response.ok) throw error
        return null
      })
      combined.throwIfAborted()
      if (!response.ok) throw upstreamFailure(response.status, data, hasTools)
      const result = parseResult(data, model, hasTools)
      if (key) {
        // A misconfigured gateway may echo authorization in an otherwise valid response.
        const { content, reasoning_content, tool_calls = [] } = result.message
        const values = [data.model, content, reasoning_content]
        for (const call of tool_calls) values.push(call.id, call.function.name, call.function.arguments)
        if (values.some((s) => s?.includes(key))) throw invalidReply()
      }
      return result
    } catch (error) {
      if (signal?.aborted) throw new ProviderError(499, 'aborted', '已停止本次调查。')
      if (deadline.aborted) throw new ProviderError(504, 'timeout', '等待模型响应超时，请重试或切换模型。')
      if (error instanceof ProviderError) throw error
      throw new ProviderError(
        502,
        'connection_failed',
        '无法连接模型服务，请检查网络、接口地址或本地模型是否已启动。',
      )
    }
  }
  return { info: { model, host: url.host, local }, chat }
}
