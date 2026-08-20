"""编译接口: 先落盘前端文件, 再调用 LaTeX 编译, 返回 PDF 与错误信息。"""
from __future__ import annotations

import asyncio
from pathlib import Path

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel

from .. import config
from ..services import latex_compiler

router = APIRouter(prefix="/api", tags=["compile"])


class CompileFile(BaseModel):
    path: str
    content: str


class CompileRequest(BaseModel):
    project_id: str
    main_file: str = "main.tex"
    engine: str = "pdflatex"
    files: list[CompileFile] = []


@router.get("/compile/env")
def tex_environment():
    return latex_compiler.check_environment()


@router.post("/compile")
async def compile_latex(req: CompileRequest):
    try:
        project_dir = config.safe_join(config.WORKSPACES_DIR, req.project_id)
    except ValueError:
        raise HTTPException(400, "非法项目名")
    if not project_dir.exists():
        raise HTTPException(404, "项目不存在")

    # 把前端最新内容写入磁盘
    for f in req.files:
        try:
            fp = config.safe_join(project_dir, f.path)
        except ValueError:
            raise HTTPException(400, f"非法文件路径: {f.path}")
        fp.parent.mkdir(parents=True, exist_ok=True)
        fp.write_text(f.content, encoding="utf-8")

    try:
        result = await asyncio.to_thread(
            latex_compiler.compile_project, project_dir, req.main_file, req.engine
        )
    except latex_compiler.CompileError as e:
        raise HTTPException(500, str(e))

    return {
        "success": result["success"],
        "errors": result["errors"][:30],
        # 日志可能很大, 只回传尾部 8KB 供排查
        "log_tail": result["log"][-8000:],
    }


@router.get("/compile/pdf")
def get_pdf(project_id: str, main_file: str = "main.tex"):
    try:
        project_dir = config.safe_join(config.WORKSPACES_DIR, project_id)
    except ValueError:
        raise HTTPException(400, "非法项目名")
    pdf = project_dir / Path(main_file).with_suffix(".pdf").name
    if not pdf.exists():
        raise HTTPException(404, "尚未编译出 PDF")
    return FileResponse(pdf, media_type="application/pdf", filename=pdf.name)
