import { useState } from 'react'
import type { FileNode } from '../types'

interface Props {
  files: FileNode[]
  activeFile: string
  onOpen: (path: string) => void
  onCreate: (path: string) => void
  onDelete: (path: string) => void
  onRename: (oldPath: string, newPath: string) => void
}

function TreeNode({
  node, depth, activeFile, onOpen, onDelete, onRename,
}: {
  node: FileNode
  depth: number
  activeFile: string
  onOpen: (path: string) => void
  onDelete: (path: string) => void
  onRename: (oldPath: string, newPath: string) => void
}) {
  const [expanded, setExpanded] = useState(true)

  if (node.type === 'dir') {
    return (
      <div>
        <div
          className="tree-row tree-dir"
          style={{ paddingLeft: 8 + depth * 14 }}
          onClick={() => setExpanded(!expanded)}
        >
          <span className="tree-arrow">{expanded ? '▾' : '▸'}</span>
          <span className="tree-icon">📁</span>
          <span className="tree-name">{node.name}</span>
        </div>
        {expanded && node.children?.map((child) => (
          <TreeNode
            key={child.path} node={child} depth={depth + 1} activeFile={activeFile}
            onOpen={onOpen} onDelete={onDelete} onRename={onRename}
          />
        ))}
      </div>
    )
  }

  return (
    <div
      className={`tree-row ${node.path === activeFile ? 'active' : ''}`}
      style={{ paddingLeft: 8 + depth * 14 }}
      onClick={() => onOpen(node.path)}
      title={node.path}
    >
      <span className="tree-icon">{node.name.endsWith('.tex') ? '📄' : node.name.endsWith('.bib') ? '📚' : '📃'}</span>
      <span className="tree-name">{node.name}</span>
      <span className="tree-actions">
        <button
          title="重命名"
          onClick={(e) => {
            e.stopPropagation()
            const next = prompt('新文件名:', node.path)
            if (next && next !== node.path) onRename(node.path, next)
          }}
        >✎</button>
        <button
          title="删除"
          onClick={(e) => {
            e.stopPropagation()
            if (confirm(`确定删除 ${node.path}?`)) onDelete(node.path)
          }}
        >✕</button>
      </span>
    </div>
  )
}

export default function FileTree({ files, activeFile, onOpen, onCreate, onDelete, onRename }: Props) {
  return (
    <div className="file-tree">
      <div className="file-tree-header">
        <span>文件</span>
        <button
          title="新建文件(支持路径, 如 sections/intro.tex)"
          onClick={() => {
            const path = prompt('新建文件路径(例: sections/intro.tex):')
            if (path) onCreate(path)
          }}
        >＋</button>
      </div>
      <div className="file-tree-body">
        {files.map((node) => (
          <TreeNode
            key={node.path} node={node} depth={0} activeFile={activeFile}
            onOpen={onOpen} onDelete={onDelete} onRename={onRename}
          />
        ))}
        {files.length === 0 && <div className="tree-empty">暂无文件</div>}
      </div>
    </div>
  )
}
