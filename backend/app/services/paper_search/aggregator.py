"""多源并行检索、结果合并去重、BibTeX 生成。"""
from __future__ import annotations

import asyncio
import re

import httpx

from . import arxiv, crossref, semantic_scholar

SOURCES = {
    "arxiv": arxiv.search,
    "semantic_scholar": semantic_scholar.search,
    "crossref": crossref.search,
}


def _normalize_title(title: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", title.lower())


def make_cite_key(paper: dict) -> str:
    """生成 BibTeX 引用键: 一作姓氏 + 年份 + 标题首词。"""
    # 过滤空作者名(数据源偶发返回空字符串), 避免 split()[-1] 越界
    authors = [a for a in (paper.get("authors") or []) if a and a.strip()]
    first_author = authors[0] if authors else "anonymous"
    surname = re.sub(r"[^A-Za-z]", "", first_author.split()[-1]) or "anon"
    year = paper.get("year") or 0
    first_word = re.sub(r"[^a-zA-Z]", "", (paper.get("title") or "paper").split()[0]).lower() or "paper"
    return f"{surname.lower()}{year}{first_word}"


def make_bibtex(paper: dict, key: str) -> str:
    """根据元数据拼接 BibTeX 条目, key 由调用方保证唯一。"""
    authors = " and ".join(a for a in (paper.get("authors") or []) if a and a.strip()) or "Unknown"
    lines = [
        "  title   = {%s}," % paper.get("title", ""),
        "  author  = {%s}," % authors,
    ]
    if paper.get("year"):
        lines.append("  year    = {%s}," % paper["year"])
    venue = paper.get("venue") or ""
    if paper.get("source") == "arxiv" or venue.lower() == "arxiv":
        entry_type = "misc"
        arxiv_id = re.search(r"arxiv\.org/abs/([\w.\-/]+)", paper.get("url", ""))
        if arxiv_id:
            lines.append("  eprint  = {%s}," % arxiv_id.group(1))
            lines.append("  archivePrefix = {arXiv},")
    else:
        entry_type = "article"
        if venue:
            lines.append("  journal = {%s}," % venue)
        if paper.get("doi"):
            lines.append("  doi     = {%s}," % paper["doi"])
    if paper.get("url"):
        lines.append("  url     = {%s}," % paper["url"])
    body = "\n".join(lines)
    return f"@{entry_type}{{{key},\n{body}\n}}"


async def search_all(query: str, sources: list[str], limit: int = 8) -> list[dict]:
    """并行请求各数据源, 任一源失败不影响整体; 合并后按 年份+被引数 排序去重。"""
    selected = [SOURCES[s] for s in sources if s in SOURCES]
    if not selected:
        selected = list(SOURCES.values())

    async with httpx.AsyncClient() as client:
        results = await asyncio.gather(
            *(fn(client, query, limit) for fn in selected),
            return_exceptions=True,
        )

    merged: dict[str, dict] = {}
    for res in results:
        if isinstance(res, Exception):
            continue
        for paper in res:
            if not paper.get("title"):
                continue
            norm = _normalize_title(paper["title"])
            if norm in merged:
                existing = merged[norm]
                # 补全缺失字段, 保留信息更全的那条
                for field in ("abstract", "doi", "venue", "citations", "year", "authors"):
                    if not existing.get(field) and paper.get(field):
                        existing[field] = paper[field]
                if paper["source"] not in existing["source"]:
                    existing["source"] += "," + paper["source"]
            else:
                merged[norm] = paper

    papers = sorted(
        merged.values(),
        key=lambda p: ((p.get("year") or 0), (p.get("citations") or 0)),
        reverse=True,
    )
    # 处理引用键冲突: 重复键追加字母后缀
    used_keys: dict[str, int] = {}
    for paper in papers:
        base_key = make_cite_key(paper)
        key = base_key
        if base_key in used_keys:
            used_keys[base_key] += 1
            key = f"{base_key}{chr(ord('b') + used_keys[base_key])}"
        else:
            used_keys[base_key] = 0
        paper["cite_key"] = key
        paper["bibtex"] = make_bibtex(paper, key)
    return papers
