import { useCallback, useEffect, useRef, useState } from 'react'
import { Allotment } from 'allotment'
import 'allotment/dist/style.css'
import type { EditorView } from '@codemirror/view'
import FileTree from './components/FileTree'
import EditorPane from './components/EditorPane'
import PdfViewer from './components/PdfViewer'
import AIPanel from './components/AIPanel'
import SettingsModal from './components/SettingsModal'
import RefVerifyModal from './components/RefVerifyModal'
import type { CompileError, FileNode } from './types'
import * as api from './api/client'

function flattenFiles(nodes: FileNode[]): FileNode[] {
  const out: FileNode[] = []
  const walk = (list: FileNode[]) => {
    for (const n of list) {
      if (n.type === 'file') out.push(n)
      else walk(n.children || [])
    }
  }
  walk(nodes)
  return out
}

export default function App() {
  const [projects, setProjects] = useState<string[]>([])
  const [project, setProject] = useState('')
  const [tree, setTree] = useState<FileNode[]>([])
  const [openFiles, setOpenFiles] = useState<string[]>([])
  const [activeFile, setActiveFile] = useState('')
  const [contents, setContents] = useState<Record<string, string>>({})
  const [dirty, setDirty] = useState<Record<string, boolean>>({})
  const [engine, setEngine] = useState('pdflatex')
  const [mainFile, setMainFile] = useState('main.tex')
  const [compiling, setCompiling] = useState(false)
  const [compileStatus, setCompileStatus] = useState('')
  const [errors, setErrors] = useState<CompileError[]>([])
  const [pdfRev, setPdfRev] = useState(0)
  const [aiOpen, setAiOpen] = useState(false)
  const [selectionText, setSelectionText] = useState('')
  const [aiTrigger, setAiTrigger] = useState(0)
  const [aiAction, setAiAction] = useState<'search' | 'extend' | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [llmConfigured, setLlmConfigured] = useState(false)
  const [verifyOpen, setVerifyOpen] = useState(false)
  const [verifyBib, setVerifyBib] = useState('')
  const [verifyBibName, setVerifyBibName] = useState('')
  const viewRef = useRef<EditorView | null>(null)

  // ---------- 初始化 ----------
  useEffect(() => {
    api.listProjects().then((r) => {
      setProjects(r.projects)
      if (r.projects.length > 0) setProject(r.projects[0])
    }).catch((e) => setCompileStatus(`加载项目失败: ${e.message}`))
    api.getLlmSettings().then((s) => setLlmConfigured(s.configured)).catch(() => {})
  }, [])

  const refreshTree = useCallback(async (pid: string) => {
    const r = await api.getFileTree(pid)
    setTree(r.files)
    return r.files
  }, [])

  // 切换项目: 重载文件树并打开主文件
  useEffect(() => {
    if (!project) return
    setOpenFiles([])
    setActiveFile('')
    setContents({})
    setDirty({})
    setErrors([])
    setPdfRev(0)
    refreshTree(project).then((files) => {
      const flat = flattenFiles(files)
      const main = flat.find((f) => f.path === 'main.tex') || flat.find((f) => f.name.endsWith('.tex'))
      if (main) openFile(main.path)
    }).catch((e) => setCompileStatus(`加载文件树失败: ${e.message}`))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project])

  // ---------- 文件操作 ----------
  const openFile = async (path: string) => {
    setActiveFile(path)
    if (!openFiles.includes(path)) setOpenFiles((prev) => [...prev, path])
    if (contents[path] === undefined) {
      try {
        const r = await api.readFile(project, path)
        setContents((prev) => ({ ...prev, [path]: r.content }))
      } catch (e) {
        setCompileStatus(e instanceof Error ? e.message : '打开文件失败')
      }
    }
  }

  const handleCreate = async (path: string) => {
    try {
      await api.createFile(project, path)
      await refreshTree(project)
      openFile(path)
    } catch (e) {
      alert(e instanceof Error ? e.message : '新建失败')
    }
  }

  const handleDelete = async (path: string) => {
    try {
      await api.deleteFile(project, path)
      await refreshTree(project)
      setOpenFiles((prev) => prev.filter((p) => p !== path))
      setContents((prev) => {
        const next = { ...prev }
        delete next[path]
        return next
      })
    } catch (e) {
      alert(e instanceof Error ? e.message : '删除失败')
    }
  }

  const handleRename = async (oldPath: string, newPath: string) => {
    try {
      await api.renameFile(project, oldPath, newPath)
      await refreshTree(project)
      setOpenFiles((prev) => prev.map((p) => (p === oldPath ? newPath : p)))
      setContents((prev) => {
        const next = { ...prev }
        if (next[oldPath] !== undefined) {
          next[newPath] = next[oldPath]
          delete next[oldPath]
        }
        return next
      })
      if (activeFile === oldPath) setActiveFile(newPath)
    } catch (e) {
      alert(e instanceof Error ? e.message : '重命名失败')
    }
  }

  const saveAll = useCallback(async () => {
    const dirtyFiles = Object.keys(dirty).filter((p) => dirty[p] && contents[p] !== undefined)
    for (const path of dirtyFiles) {
      try {
        await api.saveFile(project, path, contents[path])
      } catch (e) {
        setCompileStatus(`保存 ${path} 失败: ${e instanceof Error ? e.message : ''}`)
        return
      }
    }
    if (dirtyFiles.length > 0) {
      setDirty({})
      setCompileStatus(`已保存 ${dirtyFiles.length} 个文件`)
    }
  }, [dirty, contents, project])

  // Ctrl+S 保存
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        saveAll()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [saveAll])

  // ---------- 编译 ----------
  const handleCompile = async () => {
    if (!project || compiling) return
    setCompiling(true)
    setErrors([])
    setCompileStatus('编译中…')
    await saveAll()

    const flat = flattenFiles(tree)
    const detectedMain =
      flat.find((f) => f.path === 'main.tex')?.path ||
      flat.find((f) => f.name.endsWith('.tex'))?.path || 'main.tex'
    setMainFile(detectedMain)

    const files = openFiles.map((p) => ({ path: p, content: contents[p] ?? '' }))
    try {
      const result = await api.compileLatex(project, engine, files, detectedMain)
      if (result.success) {
        setCompileStatus('编译成功')
        setPdfRev((r) => r + 1)
      } else {
        setCompileStatus('编译失败, 请查看错误信息')
        setErrors(result.errors)
      }
    } catch (e) {
      setCompileStatus(e instanceof Error ? e.message : '编译请求失败')
    } finally {
      setCompiling(false)
    }
  }

  // ---------- AI 操作 ----------
  const handleAiAction = (action: 'search' | 'extend', text: string) => {
    setSelectionText(text)
    setAiOpen(true)
    setAiAction(action)
    setAiTrigger((t) => t + 1)
  }

  const insertAtCursor = (text: string) => {
    const view = viewRef.current
    if (!view) return
    const pos = view.state.selection.main.head
    view.dispatch({ changes: { from: pos, insert: text } })
    view.focus()
  }

  const replaceSelection = (text: string) => {
    const view = viewRef.current
    if (!view) return
    const { from, to } = view.state.selection.main
    view.dispatch({ changes: { from, to, insert: text } })
    view.focus()
  }

  const appendBib = async (text: string) => {
    const flat = flattenFiles(tree)
    let bibPath = flat.find((f) => f.name.endsWith('.bib'))?.path
    if (!bibPath) {
      bibPath = 'references.bib'
      await api.createFile(project, bibPath)
      await refreshTree(project)
    }
    let current = contents[bibPath]
    if (current === undefined) {
      current = (await api.readFile(project, bibPath)).content
    }
    const updated = `${current.trimEnd()}\n\n${text.trim()}\n`
    setContents((prev) => ({ ...prev, [bibPath!]: updated }))
    setOpenFiles((prev) => (prev.includes(bibPath!) ? prev : [...prev, bibPath!]))
    setActiveFile(bibPath)
    setDirty((prev) => ({ ...prev, [bibPath!]: true }))
    await api.saveFile(project, bibPath, updated)
    setCompileStatus(`已追加 ${text.split('\n@').length} 条 BibTeX 到 ${bibPath}`)
  }

  // ---------- 参考文献验证 ----------
  const handleVerify = async () => {
    const flat = flattenFiles(tree)
    const bib = flat.find((f) => f.name.endsWith('.bib'))
    if (!bib) {
      alert('项目中没有 .bib 文件, 请先创建参考文献文件')
      return
    }
    // 优先用内存中的最新内容, 未打开过则从磁盘读
    let content = contents[bib.path]
    if (content === undefined) {
      try {
        content = (await api.readFile(project, bib.path)).content
      } catch (e) {
        alert(e instanceof Error ? e.message : '读取 bib 文件失败')
        return
      }
    }
    setVerifyBib(content)
    setVerifyBibName(bib.path)
    setVerifyOpen(true)
  }

  // ---------- 项目 ----------
  const handleNewProject = async () => {
    const name = prompt('新项目名:')
    if (!name) return
    try {
      await api.createProject(name)
      const r = await api.listProjects()
      setProjects(r.projects)
      setProject(name)
    } catch (e) {
      alert(e instanceof Error ? e.message : '创建失败')
    }
  }

  const pdfUrl = project && pdfRev > 0
    ? `/api/compile/pdf?project_id=${encodeURIComponent(project)}&main_file=${encodeURIComponent(mainFile)}&rev=${pdfRev}`
    : null

  return (
    <div className="app">
      <header className="toolbar">
        <div className="toolbar-brand">
          <span className="brand-logo">◈</span>
          <div className="brand-text">
            <span className="toolbar-title">SCI·FORGE 科研写作平台</span>
            <span className="toolbar-subtitle">RESEARCH PAPER STUDIO</span>
          </div>
        </div>
        <select value={project} onChange={(e) => setProject(e.target.value)}>
          {projects.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        <button className="btn-ghost" onClick={handleNewProject}>新建项目</button>
        <span className="toolbar-sep" />
        <select value={engine} onChange={(e) => setEngine(e.target.value)} title="编译引擎">
          <option value="pdflatex">pdflatex</option>
          <option value="xelatex">xelatex (中文)</option>
          <option value="lualatex">lualatex</option>
        </select>
        <button className="btn-primary" onClick={handleCompile} disabled={compiling || !project}>
          {compiling ? '编译中…' : '▶ 编译'}
        </button>
        <span className="toolbar-status">{compileStatus}</span>
        <span className="spacer" />
        <button className="btn-ghost" onClick={handleVerify} disabled={!project}>
          🛡️ 参考文献验证
        </button>
        <button className={aiOpen ? 'btn-primary' : 'btn-ghost'} onClick={() => setAiOpen(!aiOpen)}>
          🤖 AI 助手
        </button>
        <button className="btn-ghost" onClick={() => setSettingsOpen(true)}>
          ⚙️ 设置{llmConfigured ? '' : ' (未配置LLM)'}
        </button>
      </header>

      <div className="main">
        <Allotment>
          <Allotment.Pane preferredSize={220} minSize={150}>
            <FileTree
              files={tree} activeFile={activeFile}
              onOpen={openFile} onCreate={handleCreate}
              onDelete={handleDelete} onRename={handleRename}
            />
          </Allotment.Pane>
          <Allotment.Pane minSize={280}>
            <EditorPane
              openFiles={openFiles} activeFile={activeFile}
              contents={contents} dirty={dirty} errors={errors}
              viewRef={viewRef}
              onSelectTab={setActiveFile}
              onCloseTab={(path) => {
                setOpenFiles((prev) => prev.filter((p) => p !== path))
                if (activeFile === path) setActiveFile('')
              }}
              onChange={(path, content) => {
                setContents((prev) => ({ ...prev, [path]: content }))
                setDirty((prev) => ({ ...prev, [path]: true }))
              }}
              onAiAction={handleAiAction}
            />
          </Allotment.Pane>
          <Allotment.Pane minSize={280}>
            <PdfViewer pdfUrl={pdfUrl} pdfName={mainFile.replace(/\.tex$/, '') + '.pdf'} />
          </Allotment.Pane>
        </Allotment>

        <AIPanel
          open={aiOpen}
          selectionText={selectionText}
          llmConfigured={llmConfigured}
          aiTrigger={aiTrigger}
          aiAction={aiAction}
          onClose={() => setAiOpen(false)}
          onInsert={insertAtCursor}
          onReplace={replaceSelection}
          onAppendBib={appendBib}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      </div>

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onSaved={setLlmConfigured}
      />

      <RefVerifyModal
        open={verifyOpen}
        bibtex={verifyBib}
        bibName={verifyBibName}
        onClose={() => setVerifyOpen(false)}
      />
    </div>
  )
}
