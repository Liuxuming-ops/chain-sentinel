import { useState } from 'react'
import { Dialog, Select } from './common'
import { names, type Settings, type Status, type Engine } from './types'

const choices: Record<Engine, string> = {
  small: '本机选择核验工具、判断取证终点并输出处置等级。零配置离线可用，响应最快。',
  hybrid: '0.6B 负责逐轮调度取证工具，8B 完成最终研判与架构师评述。内存紧张时自动回退 0.6B。',
  deep: '全程使用本机 8B 逐轮取证并生成架构师评述，耗时较长，内存压力过高时自动保护中止。',
  cloud: '调用自有 DeepSeek / OpenAI / 百炼 Qwen API，对英文长版 Release 进行深度研判与架构师评述。',
}

const defaultModelForBase: Record<string, string> = {
  'https://api.deepseek.com': 'deepseek-chat',
  'https://api.openai.com/v1': 'gpt-4.1-mini',
  'https://dashscope.aliyuncs.com/compatible-mode/v1': 'qwen-plus',
  'https://openrouter.ai/api/v1': 'openai/gpt-4o-mini',
}

export function Config({
  value,
  status,
  onSave,
  close,
}: {
  value: Settings
  status: Status
  onSave: (s: Settings) => void
  close: () => void
}) {
  const [engine, setEngine] = useState<Engine>(value.engine)
  const [c, set] = useState({ ...value.cloud, confirmed: value.cloud.confirmed ?? true })
  return (
    <Dialog title="选择推理方式（本地离线 / 外接 API）" close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          onSave({
            engine,
            cloud: engine === 'cloud' ? c : { ...c, key: '', confirmed: false },
          })
        }}
      >
        <div className="engines">
          {(Object.keys(choices) as Engine[]).map((k) => (
            <button
              className="engine"
              type="button"
              key={k}
              disabled={
                ((k === 'deep' || k === 'hybrid') && !status.deep.installed) ||
                (k === 'small' && !status.small)
              }
              aria-pressed={engine === k}
              onClick={() => setEngine(k)}
            >
              <i />
              <div>
                <strong>{names[k]}</strong>
                <p>{choices[k]}</p>
              </div>
            </button>
          ))}
        </div>
        {engine === 'cloud' ? (
          <div className="provider">
            <label>
              提供方
              <Select
                label="提供方"
                value={c.base}
                set={(base) =>
                  set({
                    base,
                    key: c.key,
                    model: defaultModelForBase[base] || 'deepseek-chat',
                    confirmed: true,
                  })
                }
              >
                <option value="https://api.deepseek.com">DeepSeek 官方</option>
                <option value="https://api.openai.com/v1">OpenAI 官方</option>
                <option value="https://dashscope.aliyuncs.com/compatible-mode/v1">阿里云百炼 (Qwen)</option>
                <option value="https://openrouter.ai/api/v1">OpenRouter</option>
              </Select>
            </label>
            <label>
              模型名称
              <span className="ctrl">
                <input
                  required
                  maxLength={80}
                  value={c.model}
                  onChange={(e) => set({ ...c, model: e.target.value })}
                />
              </span>
            </label>
            <label>
              API Key（仅驻留本页内存，关闭即销毁）
              <span className="ctrl">
                <input
                  required
                  autoComplete="off"
                  type="password"
                  value={c.key}
                  onChange={(e) => set({ ...c, key: e.target.value })}
                  placeholder="填入 sk-... 密钥"
                />
              </span>
            </label>
            <label className="consent-inline" style={{ gridColumn: '1 / -1', marginTop: 4 }}>
              <input
                type="checkbox"
                required
                checked={Boolean(c.confirmed)}
                onChange={(e) => set({ ...c, confirmed: e.target.checked })}
              />
              确认将公链公开 Release 摘要与节点台账参数发送至上述 API 服务商
            </label>
          </div>
        ) : (
          <small>
            本机 8B 状态 · {status.deep.ready && !status.deep.cpuOnly ? '权重已就绪，按需加载' : status.deep.reason}
          </small>
        )}
        <div className="actions">
          {value.cloud.key && (
            <button
              className="soft"
              type="button"
              onClick={() => onSave({ engine: 'small', cloud: { ...c, key: '', confirmed: false } })}
            >
              清除密钥并切回本地
            </button>
          )}
          <button className="primary">应用到本页</button>
        </div>
      </form>
    </Dialog>
  )
}
