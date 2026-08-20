"""项目与文件管理接口: 项目列表、文件树、读写/新建/重命名/删除。"""
from __future__ import annotations

import shutil
from pathlib import Path

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from .. import config

router = APIRouter(prefix="/api", tags=["files"])

SAMPLE_DIR = Path(__file__).resolve().parent.parent / "sample_project"
# 允许编辑的文本文件类型
TEXT_EXTS = {".tex", ".bib", ".sty", ".cls", ".bst", ".txt", ".md"}


class FileBody(BaseModel):
    path: str
    content: str | None = None


class RenameBody(BaseModel):
    old_path: str
    new_path: str


def _project_dir(project_id: str) -> Path:
    try:
        return config.safe_join(config.WORKSPACES_DIR, project_id)
    except ValueError:
        raise HTTPException(400, f"非法项目名: {project_id}")


def _file_path(project_id: str, rel: str) -> Path:
    try:
        return config.safe_join(_project_dir(project_id), rel)
    except ValueError:
        raise HTTPException(400, f"非法文件路径: {rel}")


def seed_sample_project() -> None:
    """首次启动时, 把示例论文项目复制到 workspaces。"""
    target = config.WORKSPACES_DIR / "sample-paper"
    if target.exists() or not SAMPLE_DIR.exists():
        return
    shutil.copytree(SAMPLE_DIR, target)


@router.get("/projects")
def list_projects():
    projects = sorted(
        d.name for d in config.WORKSPACES_DIR.iterdir() if d.is_dir()
    )
    return {"projects": projects}


@router.post("/projects")
def create_project(body: FileBody):
    name = body.path.strip()
    if not name or any(c in name for c in '\\/:*?"<>|'):
        raise HTTPException(400, "项目名不合法")
    target = _project_dir(name)
    if target.exists():
        raise HTTPException(409, "项目已存在")
    target.mkdir(parents=True)
    (target / "main.tex").write_text(
        "\\documentclass{article}\n\\usepackage[utf8]{inputenc}\n"
        "\\title{New Paper}\n\\author{}\n\\date{\\today}\n"
        "\\begin{document}\n\\maketitle\n\n\\end{document}\n",
        encoding="utf-8",
    )
    return {"project": name}


def _tree(dir_path: Path, base: Path) -> list[dict]:
    entries = []
    for p in sorted(dir_path.iterdir(), key=lambda x: (x.is_file(), x.name.lower())):
        rel = p.relative_to(base).as_posix()
        if p.is_dir():
            entries.append({"name": p.name, "path": rel, "type": "dir", "children": _tree(p, base)})
        else:
            entries.append({"name": p.name, "path": rel, "type": "file"})
    return entries


@router.get("/projects/{project_id}/files")
def file_tree(project_id: str):
    dir_path = _project_dir(project_id)
    if not dir_path.exists():
        raise HTTPException(404, "项目不存在")
    return {"files": _tree(dir_path, dir_path)}


@router.get("/projects/{project_id}/files/content")
def read_file(project_id: str, path: str):
    fp = _file_path(project_id, path)
    if not fp.is_file():
        raise HTTPException(404, "文件不存在")
    if fp.suffix.lower() not in TEXT_EXTS:
        raise HTTPException(415, "不支持的文件类型")
    return {"path": path, "content": fp.read_text(encoding="utf-8", errors="replace")}


@router.put("/projects/{project_id}/files/content")
def save_file(project_id: str, body: FileBody):
    fp = _file_path(project_id, body.path)
    if not fp.is_file():
        raise HTTPException(404, "文件不存在")
    fp.write_text(body.content or "", encoding="utf-8")
    return {"ok": True}


@router.post("/projects/{project_id}/files")
def create_file(project_id: str, body: FileBody):
    fp = _file_path(project_id, body.path)
    if fp.exists():
        raise HTTPException(409, "文件已存在")
    fp.parent.mkdir(parents=True, exist_ok=True)
    fp.write_text(body.content or "", encoding="utf-8")
    return {"path": body.path}


@router.delete("/projects/{project_id}/files")
def delete_file(project_id: str, path: str):
    fp = _file_path(project_id, path)
    if not fp.exists():
        raise HTTPException(404, "文件不存在")
    if fp.is_dir():
        shutil.rmtree(fp)
    else:
        fp.unlink()
    return {"ok": True}


@router.post("/projects/{project_id}/files/rename")
def rename_file(project_id: str, body: RenameBody):
    src = _file_path(project_id, body.old_path)
    dst = _file_path(project_id, body.new_path)
    if not src.exists():
        raise HTTPException(404, "文件不存在")
    if dst.exists():
        raise HTTPException(409, "目标已存在")
    dst.parent.mkdir(parents=True, exist_ok=True)
    src.rename(dst)
    return {"path": body.new_path}
