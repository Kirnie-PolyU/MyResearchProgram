"""LaTeX 编译服务: 优先 latexmk, 回退到 pdflatex/xelatex 多次编译 + bibtex。"""
from __future__ import annotations

import re
import shutil
import subprocess
from pathlib import Path

from .. import config

ENGINES = ("pdflatex", "xelatex", "lualatex")
COMPILE_TIMEOUT = 180  # 单条命令超时(秒)


class CompileError(Exception):
    pass


def find_executable(name: str) -> str | None:
    """先在 TEX_PATH 目录里找, 再从系统 PATH 找。"""
    if config.TEX_PATH:
        tex_dir = Path(config.TEX_PATH)
        for suffix in ("", ".exe", ".bat"):
            candidate = tex_dir / (name + suffix)
            if candidate.exists():
                return str(candidate)
    return shutil.which(name)


def _latexmk_usable(path: str) -> bool:
    """latexmk 依赖 perl 引擎(MiKTeX 可能未装), 探测一下是否真的可运行。"""
    try:
        r = subprocess.run([path, "--version"], capture_output=True, timeout=15)
        return r.returncode == 0
    except Exception:
        return False


def check_environment() -> dict:
    """返回各编译器的可用情况, 供前端提示; latexmk 需探测实际可用性。"""
    env = {name: find_executable(name) for name in ("latexmk", *ENGINES, "bibtex")}
    if env["latexmk"] and not _latexmk_usable(env["latexmk"]):
        env["latexmk"] = None
    return env


def _run(cmd: list[str], cwd: Path) -> subprocess.CompletedProcess:
    try:
        return subprocess.run(
            cmd, cwd=str(cwd), capture_output=True, text=True,
            timeout=COMPILE_TIMEOUT, errors="replace",
        )
    except FileNotFoundError:
        raise CompileError(f"找不到命令: {cmd[0]}")
    except subprocess.TimeoutExpired:
        raise CompileError(f"编译超时({COMPILE_TIMEOUT}s): {' '.join(cmd)}")


def parse_log_errors(log_file: Path) -> list[dict]:
    """从 .log 中提取 '! xxx' 错误以及 file:line: error 形式的定位信息。"""
    errors: list[dict] = []
    if not log_file.exists():
        return errors
    lines = log_file.read_text(encoding="utf-8", errors="replace").splitlines()
    for i, line in enumerate(lines):
        m = re.match(r"^\(?([^()\s]+):(\d+):\s*(.+)$", line)
        if m:
            errors.append({"file": m.group(1), "line": int(m.group(2)), "message": m.group(3)})
        elif line.startswith("! "):
            context = lines[i + 1] if i + 1 < len(lines) else ""
            errors.append({"file": "", "line": 0, "message": line[2:].strip() + (" " + context.strip() if context.startswith("l.") else "")})
    return errors


def _has_bibliography(project_dir: Path) -> bool:
    """项目里是否存在 .bib 且主文档使用了 \\bibliography 或 \\addbibresource。"""
    if not list(project_dir.glob("**/*.bib")):
        return False
    for tex in project_dir.glob("**/*.tex"):
        content = tex.read_text(encoding="utf-8", errors="replace")
        if "\\bibliography{" in content or "\\addbibresource{" in content:
            return True
    return False


def compile_project(project_dir: Path, main_file: str, engine: str = "pdflatex") -> dict:
    """同步编译入口, 返回 {success, errors, log, pdf_path}。"""
    if engine not in ENGINES:
        raise CompileError(f"不支持的引擎: {engine}")

    env_info = check_environment()
    latexmk = env_info["latexmk"]
    engine_path = env_info[engine]
    if not engine_path:
        raise CompileError(
            f"未找到 {engine}。请安装 TeX 发行版(如 MiKTeX/TeX Live), "
            "或在 .env 中设置 TEX_PATH 指向其 bin 目录。"
        )

    main_stem = Path(main_file).stem
    log_file = project_dir / f"{main_stem}.log"
    pdf_file = project_dir / f"{main_stem}.pdf"
    if pdf_file.exists():
        pdf_file.unlink()  # 确保返回的 PDF 是本次编译产物

    if latexmk:
        engine_flag = {"pdflatex": "-pdf", "xelatex": "-xelatex", "lualatex": "-lualatex"}[engine]
        _run([latexmk, engine_flag, "-interaction=nonstopmode", "-file-line-error", main_file], project_dir)
    else:
        runs = 2 if not _has_bibliography(project_dir) else 4
        for i in range(runs):
            _run([engine_path, "-interaction=nonstopmode", "-file-line-error", main_file], project_dir)
            if i == 0 and runs == 4 and env_info["bibtex"]:
                _run([env_info["bibtex"], main_stem], project_dir)

    log_text = log_file.read_text(encoding="utf-8", errors="replace") if log_file.exists() else ""
    success = pdf_file.exists()
    return {
        "success": success,
        "errors": parse_log_errors(log_file),
        "log": log_text,
        "pdf_path": str(pdf_file) if success else "",
    }


def clean_aux(project_dir: Path) -> None:
    """清理编译中间文件(保留 .pdf)。"""
    for f in project_dir.rglob("*"):
        if f.is_file() and f.suffix in config.AUX_EXTS:
            f.unlink(missing_ok=True)
