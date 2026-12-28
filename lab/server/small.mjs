import { statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const runtime = new URL('../.local/node_modules/node-llama-cpp/dist/index.js', import.meta.url)
const weights = new URL('../.local/Qwen3-0.6B-Q4_K_M.gguf', import.meta.url)
const addon = new URL(
  '../.local/node_modules/@node-llama-cpp/mac-arm64-metal/bins/mac-arm64-metal/llama-addon.node',
  import.meta.url,
)
const contextSize = 4096
let ready

export function isAvailable() {
  try {
    return (
      process.platform === 'darwin' &&
      process.arch === 'arm64' &&
      statSync(weights).size === 396705472 &&
      statSync(runtime).isFile() &&
      statSync(addon).isFile()
    )
  } catch {
    return false
  }
}

async function load() {
  if (!isAvailable()) throw new Error('本机未安装完整的 Qwen3 模型和推理组件。')
  const { getLlama, LlamaChatSession, QwenChatWrapper } = await import(runtime.href)
  const llama = await getLlama({ build: 'never', progressLogs: false, logLevel: 'disabled' })
  try {
    const model = await llama.loadModel({ modelPath: fileURLToPath(weights) })
    return { llama, model, LlamaChatSession, QwenChatWrapper }
  } catch (error) {
    await llama.dispose()
    throw error
  }
}

// Share the weights, never the conversation or KV cache, between investigations.
export async function infer({ system, prompt, schema, signal, maxTokens = 300 }) {
  signal?.throwIfAborted()
  ready ??= load().catch((error) => {
    ready = undefined
    throw error
  })
  return structured(await ready, { system, prompt, schema, signal, maxTokens }, { contextSize })
}

export async function inferText({ system, prompt, signal, maxTokens = 360 }) {
  signal?.throwIfAborted()
  ready ??= load().catch((error) => {
    ready = undefined
    throw error
  })
  return freeform(await ready, { system, prompt, signal, maxTokens }, { contextSize })
}

export async function freeform(runtime, { system, prompt, signal, maxTokens }, options) {
  const { model, LlamaChatSession, QwenChatWrapper } = runtime
  signal?.throwIfAborted()
  if (
    !Number.isInteger(maxTokens) ||
    maxTokens < 1 ||
    model.tokenize(system + prompt).length + maxTokens + 128 > options.contextSize
  ) {
    throw new Error('内容超出本机模型的上下文上限，请缩短问题或证据。')
  }

  const context = await model.createContext({ ...options, createSignal: signal })
  try {
    const session = new LlamaChatSession({
      contextSequence: context.getSequence(),
      chatWrapper: new QwenChatWrapper({ thoughts: 'discourage' }),
      systemPrompt: system,
    })
    const output = await session.prompt(prompt + '\n/no_think', {
      temperature: 0.15,
      maxTokens,
      signal,
      stopOnAbortSignal: false,
    })
    signal?.throwIfAborted()
    const cleaned = String(output || '')
      .replace(/<think>[\s\S]*?<\/think>/gi, '')
      .trim()
    if (!cleaned) {
      throw new Error('本机模型未返回有效回答，请重试。')
    }
    return cleaned
  } finally {
    await context.dispose()
  }
}

export async function structured(runtime, { system, prompt, schema, signal, maxTokens }, options) {
  const { llama, model, LlamaChatSession, QwenChatWrapper } = runtime
  signal?.throwIfAborted()
  if (
    !Number.isInteger(maxTokens) ||
    maxTokens < 1 ||
    model.tokenize(system + prompt).length + maxTokens + 128 > options.contextSize
  ) {
    throw new Error('内容超出本机模型的上下文上限，请缩短问题或证据。')
  }

  const grammar = await llama.createGrammarForJsonSchema(schema)
  const context = await model.createContext({ ...options, createSignal: signal })
  try {
    const session = new LlamaChatSession({
      contextSequence: context.getSequence(),
      chatWrapper: new QwenChatWrapper({ thoughts: 'discourage' }),
      systemPrompt: system,
    })
    const output = await session.prompt(prompt + '\n/no_think', {
      grammar,
      temperature: 0,
      maxTokens,
      signal,
      stopOnAbortSignal: false,
    })
    signal?.throwIfAborted()
    try {
      return grammar.parse(output)
    } catch {
      throw new Error('本机模型未返回完整有效的结构化结果，请缩短问题重试。')
    }
  } finally {
    await context.dispose()
  }
}
