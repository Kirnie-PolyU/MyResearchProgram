"""全局配置: 从 backend/.env 读取 LLM / TeX / 工作目录设置, 支持运行时更新。"""
from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent.parent
ENV_FILE = BACKEND_DIR / ".env"

load_dotenv(ENV_FILE)

# 可被运行时接口修改的配置项
LLM_BASE_URL: str = os.getenv("LLM_BASE_URL", "")
LLM_API_KEY: str = os.getenv("LLM_API_KEY", "")
LLM_MODEL: str = os.getenv("LLM_MODEL", "")

TEX_PATH: str = os.getenv("TEX_PATH", "")

WORKSPACES_DIR = Path(os.getenv("WORKSPACES_DIR") or (BACKEND_DIR / "workspaces"))
WORKSPACES_DIR.mkdir(parents=True, exist_ok=True)

# 编译产生的中间文件后缀, 用于清理
AUX_EXTS = (
    ".aux", ".log", ".out", ".toc", ".bbl", ".blg", ".fls", ".fdb_latexmk",
    ".synctex.gz", ".nav", ".snm", ".vrb",
)


def llm_configured() -> bool:
    return bool(LLM_BASE_URL and LLM_API_KEY and LLM_MODEL)


def update_llm_settings(base_url: str | None, api_key: str | None, model: str | None) -> None:
    """更新内存配置并写回 .env 文件持久化。"""
    global LLM_BASE_URL, LLM_API_KEY, LLM_MODEL
    if base_url is not None:
        LLM_BASE_URL = base_url.strip()
    if api_key is not None:
        LLM_API_KEY = api_key.strip()
    if model is not None:
        LLM_MODEL = model.strip()
    _persist_env()


def _persist_env() -> None:
    """将当前配置写回 .env, 保留文件中其他未识别的行。"""
    managed = {"LLM_BASE_URL": LLM_BASE_URL, "LLM_API_KEY": LLM_API_KEY, "LLM_MODEL": LLM_MODEL}
    lines: list[str] = []
    written: set[str] = set()
    if ENV_FILE.exists():
        for raw in ENV_FILE.read_text(encoding="utf-8").splitlines():
            key = raw.split("=", 1)[0].strip() if "=" in raw else ""
            if key in managed:
                lines.append(f"{key}={managed[key]}")
                written.add(key)
            else:
                lines.append(raw)
    for key, value in managed.items():
        if key not in written:
            lines.append(f"{key}={value}")
    ENV_FILE.write_text("\n".join(lines) + "\n", encoding="utf-8")


def safe_join(base: Path, rel: str) -> Path:
    """把相对路径安全地拼到 base 下, 防止 ../ 越权。"""
    rel = rel.replace("\\", "/").lstrip("/")
    target = (base / rel).resolve()
    if not str(target).startswith(str(base.resolve())):
        raise ValueError(f"非法路径: {rel}")
    return target
