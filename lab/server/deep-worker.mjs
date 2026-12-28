import { fileURLToPath } from 'node:url'
import { freeform, structured } from './small.mjs'

process.once('disconnect', () => process.exit(1))
process.once('message', async ({ cpuOnly, mode = 'json', ...input }) => {
  try {
    const { getLlama, LlamaChatSession, QwenChatWrapper } = await import(
      '../.local/node_modules/node-llama-cpp/dist/index.js'
    )
    const llama = await getLlama({ build: 'never', progressLogs: false, logLevel: 'disabled' })
    const contextSize = 2048
    const model = await llama.loadModel({
      modelPath: fileURLToPath(new URL('../.local/Qwen3-8B-Q4_K_M.gguf', import.meta.url)),
      useMmap: true,
      useMlock: false,
      // Under memory pressure, keep weights pageable instead of offloading layers to Metal.
      gpuLayers: cpuOnly ? 0 : { fitContext: { contextSize } },
    })
    const fn = mode === 'text' ? freeform : structured
    const result = await fn({ llama, model, LlamaChatSession, QwenChatWrapper }, input, {
      contextSize,
      batchSize: 128,
      threads: 4,
    })
    await llama.dispose()
    process.send({ ok: true, result }, (err) => process.exit(err ? 1 : 0))
  } catch {
    process.exit(1)
  }
})
