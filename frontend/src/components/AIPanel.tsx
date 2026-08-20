import { useEffect, useRef, useState } from 'react'
import type { ExtendType, Paper } from '../types'
import { getExtendTypes, searchPapers, streamGenerate } from '../api/client'

interface Props {
  open: boolean
  selectionText: string
  llmConfigured: boolean
  aiTrigger: number
  aiAction: 'search' | 'extend' | null
  onClose: () => void
  onInsert: (text: string) => void
  onReplace: (text: string) => void
  onAppendBib: (text: string) => void
  onOpenSettings: () => void
}

export default function AIPanel({
  open, selectionText, llmConfigured, aiTrigger, aiAction,
  onClose, onInsert, onReplace, onAppendBib, onOpenSettings,
}: Props) {
  const [query, setQuery] = useState('')
  const [papers, setPapers] = useState<Paper[]>([])
  const [queriesUsed, setQueriesUsed] = useState<string[]>([])
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [searching, setSearching] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [result, setResult] = useState('')
  const [bibtex, setBibtex] = useState('')
  const [error, setError] = useState('')
  const [instructions, setInstructions] = useState('')
  const [extendTypes, setExtendTypes] = useState<ExtendType[]>([])
  const [extendType, setExtendType] = useState('general')
  const outputRef = useRef<HTMLDivElement>(null)

  // 生成结果/错误出现或流式更新时, 自动滚动到输出区, 避免用户看不到结果
  useEffect(() => {
    if (result || error || generating) {
      outputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
    }
  }, [result, error, generating])

  // 编辑器新选中文本时, 同步到检索输入框
  useEffect(() => {
    if (selectionText) setQuery(selectionText)
  }, [selectionText])

  // 悬浮工具条触发: 检索动作自动发起, 省去二次点击
  useEffect(() => {
    if (!aiTrigger || !open) return
    if (aiAction === 'search' && query.trim() && !searching) {
      doSearch()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiTrigger])

  useEffect(() => {
    if (open && extendTypes.length === 0) {
      getExtendTypes().then((r) => setExtendTypes(r.types)).catch(() => {})
    }
  }, [open])

  if (!open) return null

  const doSearch = async () => {
    if (!query.trim()) return
    setSearching(true)
    setError('')
    setPapers([])
    setChecked(new Set())
    try {
      const r = await searchPapers(query, '', llmConfigured, 15)
      setPapers(r.papers)
      setQueriesUsed(r.queries)
      setChecked(new Set(r.papers.slice(0, 8).map((p) => p.cite_key)))
      if (r.papers.length === 0) setError('未检索到相关文献, 请尝试调整选中文本')
    } catch (e) {
      setError(e instanceof Error ? e.message : '检索失败')
    } finally {
      setSearching(false)
    }
  }

  const toggleCheck = (key: string) => {
    setChecked((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const runStream = (url: string, body: Record<string, unknown>) => {
    setGenerating(true)
    setError('')
    setResult('')
    setBibtex('')
    let acc = ''
    streamGenerate(url, body, {
      onDelta: (text) => { acc += text; setResult(acc) },
      onDone: (payload) => {
        if (typeof payload.bibtex === 'string') setBibtex(payload.bibtex)
        setGenerating(false)
      },
      onError: (msg) => { setError(msg); setGenerating(false) },
    })
  }

  const doRelatedWork = () => {
    const selectedPapers = papers.filter((p) => checked.has(p.cite_key))
    runStream('/api/generate/related-work', {
      selected_text: query,
      papers: selectedPapers.map((p) => ({
        cite_key: p.cite_key, title: p.title, year: p.year,
        authors: p.authors, abstract: p.abstract, bibtex: p.bibtex,
      })),
      instructions,
    })
  }

  const doExtend = () => {
    runStream('/api/generate/extend', {
      selected_text: query,
      extend_type: extendType,
      instructions,
    })
  }

  return (
    <div className="ai-panel">
      <div className="ai-panel-header">
        <span>AI 写作助手</span>
        <button onClick={onClose}>✕</button>
      </div>

      {!llmConfigured && (
        <div className="ai-notice">
          LLM 尚未配置,生成功能不可用。
          <button onClick={onOpenSettings}>去设置</button>
          (不影响编译与文献检索中的关键词提取回退)
        </div>
      )}

      <div className="ai-panel-body">
        <label className="ai-label">选中的文本(可编辑后作为检索/生成依据)</label>
        <textarea
          className="ai-query"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="在编辑器中选中文本后自动填入,也可直接输入主题"
          rows={5}
        />

        <div className="ai-row">
          <button className="btn-primary" onClick={doSearch} disabled={searching || !query.trim()}>
            {searching ? '检索中…' : '🔍 检索最新文献'}
          </button>
        </div>

        {queriesUsed.length > 0 && (
          <div className="ai-queries">检索词: {queriesUsed.join(' | ')}</div>
        )}

        {papers.length > 0 && (
          <div className="ai-count">
            共检索到 {papers.length} 篇文献(已默认勾选前 {Math.min(8, papers.length)} 篇,
            <button onClick={() => setChecked(new Set(papers.map((p) => p.cite_key)))}>全选</button>
            <button onClick={() => setChecked(new Set())}>清空</button>)
          </div>
        )}

        {papers.length > 0 && (
          <div className="ai-papers">
            {papers.map((p) => (
              <label key={p.cite_key} className={`paper-card ${checked.has(p.cite_key) ? 'checked' : ''}`}>
                <input
                  type="checkbox"
                  checked={checked.has(p.cite_key)}
                  onChange={() => toggleCheck(p.cite_key)}
                />
                <div className="paper-info">
                  <div className="paper-title">
                    <a href={p.url} target="_blank" rel="noreferrer">{p.title}</a>
                  </div>
                  <div className="paper-meta">
                    {p.authors.slice(0, 3).join(', ')}{p.authors.length > 3 ? ' et al.' : ''}
                    {p.year ? ` · ${p.year}` : ''}{p.venue ? ` · ${p.venue}` : ''}
                    {p.citations != null ? ` · 被引 ${p.citations}` : ''}
                    <span className="paper-source">{p.source}</span>
                  </div>
                  {p.abstract && <div className="paper-abstract">{p.abstract.slice(0, 180)}…</div>}
                </div>
              </label>
            ))}
          </div>
        )}

        <div className="ai-section">
          <label className="ai-label">附加指令(可选)</label>
          <input
            className="ai-instructions"
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            placeholder="如: 重点突出联邦学习方向的对比"
          />
        </div>

        <div className="ai-row">
          <button
            className="btn-primary"
            onClick={doRelatedWork}
            disabled={generating || checked.size === 0 || !llmConfigured}
            title={!llmConfigured ? '请先配置 LLM' : ''}
          >
            {generating ? '⏳ 生成中…结果在下方流式输出' : `✍️ 生成 Related Work (已选 ${checked.size} 篇)`}
          </button>
        </div>

        <div className="ai-row extend-row">
          <select value={extendType} onChange={(e) => setExtendType(e.target.value)}>
            {extendTypes.map((t) => (
              <option key={t.value} value={t.value}>{t.label}</option>
            ))}
          </select>
          <button
            className="btn-primary"
            onClick={doExtend}
            disabled={generating || !query.trim() || !llmConfigured}
          >
            扩写该内容
          </button>
        </div>

        {error && <div className="ai-error">{error}</div>}

        {(result || bibtex || generating || error) && (
          <div ref={outputRef}>
            {generating && !result && <div className="ai-generating">正在流式生成,请稍候…</div>}
            {result && (
              <div className="ai-result">
                <div className="ai-result-actions">
                  <button onClick={() => onInsert(result)}>插入到光标</button>
                  <button onClick={() => onReplace(result)}>替换选中</button>
                  <button onClick={() => navigator.clipboard.writeText(result)}>复制</button>
                </div>
                <pre className="ai-result-text">{result}</pre>
              </div>
            )}

            {bibtex && (
              <div className="ai-result">
                <div className="ai-result-actions">
                  <button onClick={() => onAppendBib(bibtex)}>追加到 references.bib</button>
                  <button onClick={() => navigator.clipboard.writeText(bibtex)}>复制 BibTeX</button>
                </div>
                <pre className="ai-result-text ai-bib">{bibtex}</pre>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
