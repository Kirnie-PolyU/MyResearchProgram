"""参考文献真实性验证: 解析 BibTeX, 逐条到 arXiv/Semantic Scholar/Crossref 反查。"""
from __future__ import annotations

import asyncio
import difflib
import re

import httpx

S2_API = "https://api.semanticscholar.org/graph/v1/paper/search"
_S2_FIELDS = "title,abstract,authors,year,externalIds,citationCount,url,venue"
_ENTRY_RE = re.compile(r"@(\w+)\s*\{\s*([^,\s]+)\s*,", re.S)
_FIELD_RE = re.compile(r"(\w+)\s*=\s*(?:\{(.*?)\}|\"(.*?)\")\s*(?=,\s*\w+\s*=|\s*\}\s*\Z)", re.S)


def _block_end(text: str, open_pos: int) -> int:
    """从开括号位置扫描到匹配的闭括号, 返回闭括号后一位; 容忍字段值内的嵌套括号。"""
    depth = 1
    i = open_pos + 1
    while i < len(text) and depth > 0:
        if text[i] == "{":
            depth += 1
        elif text[i] == "}":
            depth -= 1
        i += 1
    return i


def parse_bibtex(text: str) -> list[dict]:
    """解析 BibTeX 文本为条目列表, 支持 {} 与 \"\" 两种字段定界。"""
    entries = []
    for m in _ENTRY_RE.finditer(text):
        entry_type = m.group(1).lower()
        if entry_type in ("comment", "preamble", "string"):
            continue
        open_pos = text.index("{", m.start())
        body = text[open_pos + 1:_block_end(text, open_pos)]
        fields: dict[str, str] = {}
        # 只在当前条目块内扫描字段, 避免串到下一条
        for fm in _FIELD_RE.finditer(body):
            fields[fm.group(1).lower()] = " ".join((fm.group(2) or fm.group(3) or "").split())
        entries.append({
            "key": m.group(2),
            "type": entry_type,
            "title": re.sub(r"[{}\\]", "", fields.get("title", "")),
            "author": fields.get("author", ""),
            "year": fields.get("year", ""),
        })
    return entries


def _norm(title: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", title.lower()).strip()


async def _search_arxiv(client: httpx.AsyncClient, title: str) -> list[dict]:
    # 验证场景要精确短语匹配, 不能用检索场景的词级 OR(召回高但不精准)
    import xml.etree.ElementTree as ET
    from .arxiv import ARXIV_API, ATOM
    params = {"search_query": f'ti:"{title}"', "start": 0, "max_results": 10}
    resp = await client.get(ARXIV_API, params=params, timeout=30)
    resp.raise_for_status()
    root = ET.fromstring(resp.text)
    papers = []
    for entry in root.findall(f"{ATOM}entry"):
        papers.append({
            "title": " ".join((entry.findtext(f"{ATOM}title") or "").split()),
            "authors": [a.findtext(f"{ATOM}name") or "" for a in entry.findall(f"{ATOM}author")],
            "url": (entry.findtext(f"{ATOM}id") or "").replace("http://", "https://"),
            "source": "arxiv",
        })
    return papers


async def _search_crossref(client: httpx.AsyncClient, title: str) -> list[dict]:
    # query.bibliographic 对标题匹配更准, 取前 10 条提高命中率
    from .crossref import CROSSREF_API
    params = {
        "query.bibliographic": title,
        "rows": 10,
        "select": "DOI,title,author,issued,URL,container-title",
    }
    headers = {"User-Agent": "ResearchWritingWeb/1.0 (mailto:research@example.com)"}
    resp = await client.get(CROSSREF_API, params=params, headers=headers, timeout=30)
    resp.raise_for_status()
    papers = []
    for item in resp.json().get("message", {}).get("items", []):
        titles = item.get("title") or []
        papers.append({
            "title": titles[0] if titles else "",
            "authors": [
                f"{a.get('given', '')} {a.get('family', '')}".strip()
                for a in item.get("author", [])
            ],
            "url": item.get("URL") or "",
            "source": "crossref",
        })
    return papers


async def _search_s2(client: httpx.AsyncClient, title: str) -> list[dict]:
    params = {"query": title, "limit": 10, "fields": _S2_FIELDS}
    resp = await client.get(S2_API, params=params, timeout=30)
    resp.raise_for_status()
    papers = []
    for item in resp.json().get("data", []):
        papers.append({
            "title": item.get("title") or "",
            "authors": [a.get("name", "") for a in item.get("authors", [])],
            "url": item.get("url") or "",
            "source": "semantic_scholar",
        })
    return papers


def _first_surname(author_str: str) -> str:
    """从 BibTeX author 字段取一作姓氏(小写), 用于匹配加分。"""
    first = (author_str.split(" and ")[0]).strip()
    if not first:
        return ""
    return re.sub(r"[^a-z]", "", first.split(",")[0].split()[-1].lower()) if " " in first or "," in first else re.sub(r"[^a-z]", "", first.lower())


async def verify_one(client: httpx.AsyncClient, title: str, author: str) -> tuple[str, dict | None]:
    """用标题并行反查三个数据源, 返回 (判定, 最接近的匹配)。

    判定: verified=找到高度一致的真实文献; similar=有近似但不完全一致;
    not_found=各源均无近似(疑似编造); error=数据源全部异常无法判定。
    标题相似度 ≥0.85 且一作姓氏匹配时视同确认(容忍标题大小写/副标题差异)。
    """
    results = await asyncio.gather(
        _search_arxiv(client, title),
        _search_s2(client, title),
        _search_crossref(client, title),
        return_exceptions=True,
    )
    candidates = [p for res in results if isinstance(res, list) for p in res if p.get("title")]
    all_failed = candidates == [] and all(isinstance(r, Exception) for r in results)

    surname = _first_surname(author)
    best, best_score = None, 0.0
    norm_target = _norm(title)
    for p in candidates:
        ratio = difflib.SequenceMatcher(None, norm_target, _norm(p["title"])).ratio()
        matched_author = bool(surname) and any(
            surname in re.sub(r"[^a-z]", "", a.lower()) for a in p.get("authors", [])
        )
        score = ratio + (0.07 if matched_author and ratio >= 0.7 else 0.0)
        if score > best_score:
            best_score, best = score, p

    if best is None:
        return ("error" if all_failed else "not_found"), None
    if best_score >= 0.92:
        return "verified", best
    if best_score >= 0.7:
        return "similar", best
    return "not_found", best


async def verify_references(bib_text: str) -> dict:
    entries = parse_bibtex(bib_text)
    if not entries:
        return {"total": 0, "results": []}

    results: list[dict] = []
    async with httpx.AsyncClient(timeout=40) as client:
        # 串行逐条验证: Semantic Scholar 限流较严, 条间稍作停顿
        for e in entries:
            if not e["title"]:
                status, match = "error", None
            else:
                status, match = await verify_one(client, e["title"], e["author"])
            item = {
                "key": e["key"],
                "type": e["type"],
                "title": e["title"],
                "year": e["year"],
                "status": status,
                "matched": None,
            }
            if match:
                item["matched"] = {
                    "title": match.get("title", ""),
                    "year": match.get("year"),
                    "url": match.get("url", ""),
                    "source": match.get("source", ""),
                }
            results.append(item)
            await asyncio.sleep(0.4)

    return {"total": len(entries), "results": results}
