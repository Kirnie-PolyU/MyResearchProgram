import { useCallback, useRef, useState } from 'react'
import { Document, Page, pdfjs } from 'react-pdf'
import 'react-pdf/dist/Page/AnnotationLayer.css'
import 'react-pdf/dist/Page/TextLayer.css'

// pdf.js worker: 由 Vite 打包 pdfjs-dist 中的 worker 文件
pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url,
).toString()

interface Props {
  pdfUrl: string | null
  pdfName: string
}

export default function PdfViewer({ pdfUrl, pdfName }: Props) {
  const [page, setPage] = useState(1)
  const [numPages, setNumPages] = useState(0)
  const [scale, setScale] = useState(1.0)
  const canvasRef = useRef<HTMLDivElement>(null)
  const rafRef = useRef(0)

  const onLoadSuccess = useCallback(({ numPages: n }: { numPages: number }) => {
    setNumPages(n)
    setPage((p) => Math.min(p, n))
  }, [])

  // 滚动时按页面位置推算当前页码(节流到每帧一次)
  const handleScroll = useCallback(() => {
    if (rafRef.current) return
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0
      const el = canvasRef.current
      if (!el) return
      const pages = el.querySelectorAll('.react-pdf__Page')
      const probe = el.scrollTop + el.clientHeight / 3
      let current = 1
      pages.forEach((p, i) => {
        if ((p as HTMLElement).offsetTop <= probe) current = i + 1
      })
      setPage((prev) => (prev === current ? prev : current))
    })
  }, [])

  // 箭头/输入跳转: 平滑滚动到对应页
  const goToPage = useCallback((p: number) => {
    const el = canvasRef.current
    if (!el) return
    const target = el.querySelectorAll('.react-pdf__Page')[p - 1] as HTMLElement | undefined
    if (target) el.scrollTo({ top: target.offsetTop - 12, behavior: 'smooth' })
    setPage(p)
  }, [])

  if (!pdfUrl) {
    return (
      <div className="pdf-viewer pdf-placeholder">
        点击「编译」生成 PDF 预览
      </div>
    )
  }

  return (
    <div className="pdf-viewer">
      <div className="pdf-toolbar">
        <button disabled={page <= 1} onClick={() => goToPage(page - 1)}>◀</button>
        <span>{page} / {numPages || '…'}</span>
        <button disabled={page >= numPages} onClick={() => goToPage(page + 1)}>▶</button>
        <span className="spacer" />
        <button onClick={() => setScale((s) => Math.max(0.5, s - 0.15))}>−</button>
        <span>{Math.round(scale * 100)}%</span>
        <button onClick={() => setScale((s) => Math.min(2.5, s + 0.15))}>＋</button>
        <a className="pdf-download" href={pdfUrl} download={pdfName} title="下载编译出的 PDF">
          ⬇ 下载 PDF
        </a>
      </div>
      <div className="pdf-canvas" ref={canvasRef} onScroll={handleScroll}>
        <Document
          key={pdfUrl}
          file={pdfUrl}
          onLoadSuccess={onLoadSuccess}
          onLoadError={(e) => console.error('PDF 加载失败', e)}
          loading={<div className="pdf-placeholder">加载中…</div>}
          error={<div className="pdf-placeholder">PDF 加载失败</div>}
        >
          {/* 渲染全部页面, 鼠标滚轮直接上下翻滚浏览 */}
          {Array.from({ length: numPages }, (_, i) => (
            <Page
              key={`page_${i + 1}`}
              pageNumber={i + 1}
              scale={scale}
              renderAnnotationLayer
              renderTextLayer
            />
          ))}
        </Document>
      </div>
    </div>
  )
}
