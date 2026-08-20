import { useEffect, useMemo, useRef, useState } from 'react'
import type { MutableRefObject } from 'react'
import CodeMirror from '@uiw/react-codemirror'
import { oneDark } from '@codemirror/theme-one-dark'
import { StreamLanguage } from '@codemirror/language'
import { stex } from '@codemirror/legacy-modes/mode/stex'
import { EditorView } from '@codemirror/view'
import type { CompileError } from '../types'

interface Props {
  openFiles: string[]
  activeFile: string
  contents: Record<string, string>
  dirty: Record<string, boolean>
  errors: CompileError[]
  viewRef: MutableRefObject<EditorView | null>
  onSelectTab: (path: string) => void
  onCloseTab: (path: string) => void
  onChange: (path: string, content: string) => void
  onAiAction: (action: 'search' | 'extend', text: string) => void
}

interface FloatingSel {
  text: string
  top: number
  left: number
}

export default function EditorPane({
  openFiles, activeFile, contents, dirty, errors, viewRef,
  onSelectTab, onCloseTab, onChange, onAiAction,
}: Props) {
  const wrapperRef = useRef<HTMLDivElement>(null)
  const [floating, setFloating] = useState<FloatingSel | null>(null)

  const extensions = useMemo(() => [
    oneDark,
    StreamLanguage.define(stex),
    EditorView.lineWrapping,
    EditorView.updateListener.of((update) => {
      if (!update.selectionSet) return
      const { state } = update.view
      const { from, to } = state.selection.main
      if (from === to) {
        setFloating(null)
        return
      }
      const coords = update.view.coordsAtPos(from)
      const rect = wrapperRef.current?.getBoundingClientRect()
      if (!coords || !rect) return
      setFloating({
        text: state.sliceDoc(from, to),
        top: Math.max(0, coords.top - rect.top - 32),
        left: Math.min(Math.max(4, coords.left - rect.left), Math.max(4, rect.width - 170)),
      })
    }),
  ], [])

  const handleAi = (action: 'search' | 'extend') => {
    if (!floating) return
    onAiAction(action, floating.text)
    setFloating(null)
  }

  // 分栏拖动改变宽度时, 强制 CodeMirror 重新测量, 否则按旧宽度换行导致排版错乱
  useEffect(() => {
    const el = wrapperRef.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      viewRef.current?.requestMeasure()
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [viewRef])

  const activeContent = activeFile ? (contents[activeFile] ?? '') : ''

  return (
    <div className="editor-pane">
      <div className="editor-tabs">
        {openFiles.map((path) => (
          <div
            key={path}
            className={`editor-tab ${path === activeFile ? 'active' : ''}`}
            onClick={() => onSelectTab(path)}
            title={path}
          >
            <span>{path.split('/').pop()}{dirty[path] ? ' ●' : ''}</span>
            <button onClick={(e) => { e.stopPropagation(); onCloseTab(path) }}>✕</button>
          </div>
        ))}
      </div>
      <div className="editor-body" ref={wrapperRef}>
        {activeFile ? (
          <CodeMirror
            className="editor-cm"
            value={activeContent}
            height="100%"
            extensions={extensions}
            onChange={(value) => onChange(activeFile, value)}
            onCreateEditor={(view) => { viewRef.current = view }}
            basicSetup={{ tabSize: 2 }}
          />
        ) : (
          <div className="editor-placeholder">从左侧文件树打开文件开始编辑</div>
        )}
        {floating && !floating.text.includes('\n\n\n\n') && (
          <div className="floating-toolbar" style={{ top: floating.top, left: floating.left }}>
            <button onClick={() => handleAi('search')}>🔍 检索文献</button>
            <button onClick={() => handleAi('extend')}>✍️ 扩写</button>
          </div>
        )}
      </div>
      {errors.length > 0 && (
        <div className="compile-errors">
          <div className="compile-errors-title">编译错误/警告</div>
          {errors.slice(0, 10).map((err, i) => (
            <div key={i} className="compile-error-item">
              {err.file && <span className="err-loc">{err.file}:{err.line} </span>}
              {err.message}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
