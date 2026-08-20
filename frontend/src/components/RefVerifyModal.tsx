import { useMemo, useState } from 'react'
import type { VerifyItem, VerifyStatus } from '../types'
import { verifyReferences } from '../api/client'

interface Props {
  open: boolean
  bibtex: string
  bibName: string
  onClose: () => void
}

const STATUS_META: Record<VerifyStatus, { label: string; icon: string }> = {
  verified: { label: '确认真实', icon: '✔' },
  similar: { label: '近似·需确认', icon: '≈' },
  not_found: { label: '疑似编造', icon: '✘' },
  error: { label: '无法判定', icon: '⚠' },
}

const FILTERS: { value: VerifyStatus | 'all'; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'verified', label: '✔ 真实' },
  { value: 'similar', label: '≈ 近似' },
  { value: 'not_found', label: '✘ 疑似编造' },
  { value: 'error', label: '⚠ 无法判定' },
]

export default function RefVerifyModal({ open, bibtex, bibName, onClose }: Props) {
  const [verifying, setVerifying] = useState(false)
  const [results, setResults] = useState<VerifyItem[] | null>(null)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState<VerifyStatus | 'all'>('all')

  const counts = useMemo(() => {
    const c = { verified: 0, similar: 0, not_found: 0, error: 0 }
    for (const r of results ?? []) c[r.status] += 1
    return c
  }, [results])

  const shown = useMemo(
    () => (results ?? []).filter((r) => filter === 'all' || r.status === filter),
    [results, filter],
  )

  if (!open) return null

  const run = async () => {
    setVerifying(true)
    setError('')
    setResults(null)
    try {
      const r = await verifyReferences(bibtex)
      setResults(r.results)
    } catch (e) {
      setError(e instanceof Error ? e.message : '验证请求失败')
    } finally {
      setVerifying(false)
    }
  }

  return (
    <div className="modal-mask" onClick={onClose}>
      <div className="modal modal-wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span>🛡️ 参考文献真实性验证 <span className="modal-sub">{bibName}</span></span>
          <button onClick={onClose}>✕</button>
        </div>
        <div className="modal-body verify-body">
          <div className="verify-intro">
            将逐条用标题到 arXiv / Semantic Scholar / Crossref 反查,判断文献是否真实存在,
            用于识别 AI 编造的引用。条目较多时每条约需 1-3 秒。
            <div className="verify-run-row">
              <button className="btn-primary" onClick={run} disabled={verifying || !bibtex.trim()}>
                {verifying ? '⏳ 正在逐条反查数据源…' : results ? '重新验证' : '开始验证'}
              </button>
              {!bibtex.trim() && <span className="verify-hint">未找到 .bib 内容,请先创建并打开 bib 文件</span>}
            </div>
          </div>

          {error && <div className="ai-error">{error}</div>}

          {results && (
            <>
              <div className="verify-summary">
                <span className="vs-chip vs-verified">✔ 真实 {counts.verified}</span>
                <span className="vs-chip vs-similar">≈ 近似 {counts.similar}</span>
                <span className="vs-chip vs-notfound">✘ 疑似编造 {counts.not_found}</span>
                <span className="vs-chip vs-error">⚠ 无法判定 {counts.error}</span>
                <span className="verify-total">共 {results.length} 条</span>
              </div>

              <div className="verify-filter">
                {FILTERS.map((f) => (
                  <button
                    key={f.value}
                    className={filter === f.value ? 'active' : ''}
                    onClick={() => setFilter(f.value)}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <div className="verify-list">
                {shown.length === 0 && <div className="verify-empty">没有符合筛选的条目</div>}
                {shown.map((r) => (
                  <div key={r.key} className={`verify-item vs-${r.status === 'not_found' ? 'notfound' : r.status}`}>
                    <div className="verify-item-head">
                      <span className={`vs-badge vs-${r.status === 'not_found' ? 'notfound' : r.status}`}>
                        {STATUS_META[r.status].icon} {STATUS_META[r.status].label}
                      </span>
                      <span className="verify-key">{r.key}</span>
                      {r.year && <span className="verify-year">{r.year}</span>}
                    </div>
                    <div className="verify-title">{r.title || '(无标题)'}</div>
                    {r.matched && (
                      <div className="verify-matched">
                        最接近: {r.matched.url
                          ? <a href={r.matched.url} target="_blank" rel="noreferrer">{r.matched.title}</a>
                          : <span>{r.matched.title}</span>}
                        <span className="paper-source">{r.matched.source}</span>
                        {r.matched.year ? <span className="verify-year">{r.matched.year}</span> : null}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
