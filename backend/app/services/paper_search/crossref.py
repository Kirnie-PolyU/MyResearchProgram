"""Crossref 检索: 覆盖正式出版的期刊/会议论文, 提供 DOI 元数据。"""
from __future__ import annotations

import re

import httpx

CROSSREF_API = "https://api.crossref.org/works"
_TAG_RE = re.compile(r"<[^>]+>")


def _clean_abstract(text: str) -> str:
    # Crossref 的 abstract 常带 JATS XML 标签
    return " ".join(_TAG_RE.sub(" ", text or "").split())


async def search(client: httpx.AsyncClient, query: str, limit: int = 10) -> list[dict]:
    params = {
        "query": query,
        "rows": limit,
        "select": "DOI,title,author,issued,abstract,URL,container-title",
    }
    headers = {"User-Agent": "ResearchWritingWeb/1.0 (mailto:research@example.com)"}
    resp = await client.get(CROSSREF_API, params=params, headers=headers, timeout=30)
    resp.raise_for_status()
    items = resp.json().get("message", {}).get("items", [])

    papers = []
    for item in items:
        issued = ((item.get("issued") or {}).get("date-parts") or [[None]])[0]
        titles = item.get("title") or []
        papers.append({
            "title": titles[0] if titles else "",
            "authors": [
                f"{a.get('given', '')} {a.get('family', '')}".strip()
                for a in item.get("author", [])
            ],
            "year": issued[0] or 0,
            "abstract": _clean_abstract(item.get("abstract", "")),
            "url": item.get("URL") or "",
            "doi": item.get("DOI") or "",
            "venue": (item.get("container-title") or [""])[0],
            "citations": item.get("is-referenced-by-count"),
            "source": "crossref",
        })
    return papers
