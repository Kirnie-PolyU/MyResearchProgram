export interface FileNode {
  name: string
  path: string
  type: 'file' | 'dir'
  children?: FileNode[]
}

export interface Paper {
  title: string
  authors: string[]
  year: number
  abstract: string
  url: string
  doi: string
  venue: string
  citations: number | null
  source: string
  cite_key: string
  bibtex: string
}

export interface CompileError {
  file: string
  line: number
  message: string
}

export interface CompileResult {
  success: boolean
  errors: CompileError[]
  log_tail: string
}

export interface EditorSelection {
  text: string
}

export interface ExtendType {
  value: string
  label: string
}

export type VerifyStatus = 'verified' | 'similar' | 'not_found' | 'error'

export interface VerifyItem {
  key: string
  type: string
  title: string
  year: string
  status: VerifyStatus
  matched: {
    title: string
    year: number | null
    url: string
    source: string
  } | null
}
