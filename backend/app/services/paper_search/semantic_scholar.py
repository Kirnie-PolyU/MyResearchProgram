"""Semantic Scholar 检索: Graph API, 提供摘要/被引数/DOI。"""
from __future__ import annotations

import httpx

S2_API = "https://api.semanticscholar.org/graph/v1/paper/search"
FIELDS = "title,abstract,authors,year,externalIds,citationCount,url,venue"


async def search(client: httpx.AsyncClient, query: str, limit: int = 10) -> list[dict]:
    params = {"query": query, "limit": limit, "fields": FIELDS}
    resp = await client.get(S2_API, params=params, timeout=30)
    resp.raise_for_status()
    data = resp.json()

    papers = []
    for item in data.get("data", []):
        ext = item.get("externalIds") or {}
        papers.append({
            "title": item.get("title") or "",
            "authors": [a.get("name", "") for a in item.get("authors", [])],
            "year": item.get("year") or 0,
            "abstract": item.get("abstract") or "",
            "url": item.get("url") or "",
            "doi": ext.get("DOI") or "",
            "venue": item.get("venue") or "",
            "citations": item.get("citationCount"),
            "source": "semantic_scholar",
        })
    return papers
