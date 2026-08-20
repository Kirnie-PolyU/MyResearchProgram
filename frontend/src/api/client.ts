import type { CompileResult, ExtendType, FileNode, Paper, VerifyItem } from '../types'

const JSON_HEADERS = { 'Content-Type': 'application/json' }

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const resp = await fetch(url, options)
  if (!resp.ok) {
    let detail = resp.statusText
    try {
      const body = await resp.json()
      detail = body.detail || detail
    } catch { /* ignore */ }
    throw new Error(detail)
  }
  return resp.json()
}

// ---------- 项目与文件 ----------
export const listProjects = () => request<{ projects: string[] }>('/api/projects')

export const createProject = (name: string) =>
  request<{ project: string }>('/api/projects', {
    method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ path: name }),
  })

export const getFileTree = (project: string) =>
  request<{ files: FileNode[] }>(`/api/projects/${project}/files`)

export const readFile = (project: string, path: string) =>
  request<{ path: string; content: string }>(
    `/api/projects/${project}/files/content?path=${encodeURIComponent(path)}`,
  )

export const saveFile = (project: string, path: string, content: string) =>
  request<{ ok: boolean }>(`/api/projects/${project}/files/content`, {
    method: 'PUT', headers: JSON_HEADERS,
    body: JSON.stringify({ path, content }),
  })

export const createFile = (project: string, path: string) =>
  request<{ path: string }>(`/api/projects/${project}/files`, {
    method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ path, content: '' }),
  })

export const deleteFile = (project: string, path: string) =>
  request<{ ok: boolean }>(
    `/api/projects/${project}/files?path=${encodeURIComponent(path)}`,
    { method: 'DELETE' },
  )

export const renameFile = (project: string, oldPath: string, newPath: string) =>
  request<{ path: string }>(`/api/projects/${project}/files/rename`, {
    method: 'POST', headers: JSON_HEADERS,
    body: JSON.stringify({ old_path: oldPath, new_path: newPath }),
  })

// ---------- 编译 ----------
export const compileLatex = (
  project: string,
  engine: string,
  files: { path: string; content: string }[],
  mainFile: string,
) =>
  request<CompileResult>('/api/compile', {
    method: 'POST', headers: JSON_HEADERS,
    body: JSON.stringify({ project_id: project, engine, files, main_file: mainFile }),
  })

export const texEnvironment = () =>
  request<Record<string, string | null>>('/api/compile/env')

// ---------- 文献检索 ----------
export const searchPapers = (query: string, sources = '', useLlm = true, limit = 15) =>
  request<{ queries: string[]; papers: Paper[] }>(
    `/api/papers/search?query=${encodeURIComponent(query)}&sources=${sources}&use_llm=${useLlm}&limit=${limit}`,
  )

// ---------- 参考文献真实性验证 ----------
export const verifyReferences = (bibtex: string) =>
  request<{ total: number; results: VerifyItem[] }>('/api/papers/verify', {
    method: 'POST', headers: JSON_HEADERS,
    body: JSON.stringify({ bibtex }),
  })

// ---------- LLM 设置 ----------
export const getLlmSettings = () =>
  request<{ base_url: string; api_key: string; model: string; configured: boolean }>(
    '/api/settings/llm',
  )

export const saveLlmSettings = (base_url: string, api_key: string | undefined, model: string) =>
  request<{ configured: boolean }>('/api/settings/llm', {
    method: 'POST', headers: JSON_HEADERS,
    body: JSON.stringify({ base_url, api_key, model }),
  })

export const getExtendTypes = () =>
  request<{ types: ExtendType[] }>('/api/generate/extend-types')

// ---------- SSE 流式生成 ----------
export interface StreamCallbacks {
  onDelta: (text: string) => void
  onDone: (payload: Record<string, unknown>) => void
  onError: (message: string) => void
}

export async function streamGenerate(
  url: string,
  body: Record<string, unknown>,
  { onDelta, onDone, onError }: StreamCallbacks,
): Promise<void> {
  const resp = await fetch(url, {
    method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body),
  })
  if (!resp.ok) {
    let detail = resp.statusText
    try {
      detail = (await resp.json()).detail || detail
    } catch { /* ignore */ }
    onError(detail)
    return
  }
  const reader = resp.body!.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const events = buffer.split('\n\n')
    buffer = events.pop()!
    for (const evt of events) {
      const line = evt.trim()
      if (!line.startsWith('data:')) continue
      try {
        const payload = JSON.parse(line.slice(5).trim())
        if (payload.type === 'delta') onDelta(payload.content)
        else if (payload.type === 'done') onDone(payload)
        else if (payload.type === 'error') onError(payload.message)
      } catch { /* 忽略无法解析的行 */ }
    }
  }
}
