"""arXiv 检索: 官方 Atom API, 按提交时间倒序, 适合获取最新预印本。"""
from __future__ import annotations

import xml.etree.ElementTree as ET

import httpx

ARXIV_API = "https://export.arxiv.org/api/query"
ATOM = "{http://www.w3.org/2005/Atom}"


def _build_query(query: str) -> str:
    # 精确短语命中太少, 拆成词级 AND 提高召回(短语本身仍保留一路匹配)
    words = query.split()
    if len(words) <= 1:
        return f'all:"{query}"'
    return f'all:"{query}" OR ' + " AND ".join(f'all:"{w}"' for w in words)


async def search(client: httpx.AsyncClient, query: str, limit: int = 10) -> list[dict]:
    params = {
        "search_query": _build_query(query),
        "sortBy": "submittedDate",
        "sortOrder": "descending",
        "start": 0,
        "max_results": limit,
    }
    resp = await client.get(ARXIV_API, params=params, timeout=30)
    resp.raise_for_status()
    root = ET.fromstring(resp.text)

    papers = []
    for entry in root.findall(f"{ATOM}entry"):
        title = " ".join((entry.findtext(f"{ATOM}title") or "").split())
        abstract = " ".join((entry.findtext(f"{ATOM}summary") or "").split())
        url = entry.findtext(f"{ATOM}id") or ""
        published = entry.findtext(f"{ATOM}published") or ""
        authors = [
            a.findtext(f"{ATOM}name") or ""
            for a in entry.findall(f"{ATOM}author")
        ]
        year = int(published[:4]) if published[:4].isdigit() else 0
        papers.append({
            "title": title,
            "authors": authors,
            "year": year,
            "abstract": abstract,
            "url": url.replace("http://", "https://"),
            "doi": "",
            "venue": "arXiv",
            "citations": None,
            "source": "arxiv",
        })
    return papers
