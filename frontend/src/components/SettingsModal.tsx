import { useEffect, useState } from 'react'
import { getLlmSettings, saveLlmSettings } from '../api/client'

interface Props {
  open: boolean
  onClose: () => void
  onSaved: (configured: boolean) => void
}

export default function SettingsModal({ open, onClose, onSaved }: Props) {
  const [baseUrl, setBaseUrl] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [model, setModel] = useState('')
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    if (!open) return
    getLlmSettings().then((s) => {
      setBaseUrl(s.base_url)
      setApiKey(s.api_key) // 后端返回掩码, 保存时若未修改则不提交
      setModel(s.model)
      setMessage(s.configured ? '当前已配置' : '尚未配置')
    }).catch(() => {})
  }, [open])

  if (!open) return null

  const save = async () => {
    setSaving(true)
    setMessage('')
    try {
      const r = await saveLlmSettings(
        baseUrl,
        apiKey.startsWith('****') ? undefined : apiKey, // 掩码未改动时不提交, 保留原 key
        model,
      )
      setMessage(r.configured ? '保存成功, LLM 已就绪' : '保存成功, 但配置不完整')
      onSaved(r.configured)
    } catch (e) {
      setMessage(e instanceof Error ? e.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="modal-mask" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span>LLM 设置(兼容 OpenAI 格式)</span>
          <button onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          <label>Base URL</label>
          <input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)}
            placeholder="https://api.deepseek.com/v1" />
          <label>API Key</label>
          <input value={apiKey} onChange={(e) => setApiKey(e.target.value)}
            placeholder="留空保持不变" type="password" />
          <label>模型名</label>
          <input value={model} onChange={(e) => setModel(e.target.value)}
            placeholder="deepseek-chat / gpt-4o / qwen-plus ..." />
          <div className="modal-tip">
            支持任意 OpenAI 兼容服务: DeepSeek、OpenAI、通义、Moonshot、本地 vLLM/Ollama 等。
          </div>
          {message && <div className="modal-message">{message}</div>}
          <div className="modal-footer">
            <button className="btn-primary" onClick={save} disabled={saving}>
              {saving ? '保存中…' : '保存'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
