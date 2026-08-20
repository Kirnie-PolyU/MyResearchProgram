"""文献检索接口: 多源并行检索, 可选 LLM 关键词提取, 参考文献真实性验证。"""
from __future__ import annotations

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from ..services import llm_client
from ..services.paper_search import aggregator
from ..services.paper_search import reference_verify

router = APIRouter(prefix="/api", tags=["papers"])


@router.get("/papers/search")
async def search_papers(query: str, sources: str = "", limit: int = 15, use_llm: bool = True, max_total: int = 30):
    """query 可为选中的论文片段; use_llm=true 时先提取 2-3 组检索关键词分别检索。

    limit 为每组关键词在每个数据源的取数上限, max_total 为合并去重后的总量上限。
    """
    query = query.strip()
    if not query:
        raise HTTPException(400, "query 不能为空")
    source_list = [s.strip() for s in sources.split(",") if s.strip()] or list(aggregator.SOURCES)

    if use_llm:
        queries = await llm_client.extract_search_queries(query)
    else:
        queries = [query]

    seen_titles: set[str] = set()
    all_papers: list[dict] = []
    for q in queries:
        if len(all_papers) >= max_total:
            break
        for paper in await aggregator.search_all(q, source_list, limit):
            norm = paper["title"].lower()
            if norm not in seen_titles:
                seen_titles.add(norm)
                all_papers.append(paper)
    return {"queries": queries, "papers": all_papers[:max_total]}


class VerifyRequest(BaseModel):
    bibtex: str


@router.post("/papers/verify")
async def verify_references(req: VerifyRequest):
    """逐条反查 BibTeX 条目是否真实存在: 用标题到 arXiv/S2/Crossref 检索并比对。

    状态: verified=确认真实 / similar=有近似条目需人工确认 /
    not_found=疑似编造 / error=数据源异常无法判定。
    """
    entries = reference_verify.parse_bibtex(req.bibtex)
    if not entries:
        raise HTTPException(400, "未解析到 BibTeX 条目")
    if len(entries) > 60:
        raise HTTPException(400, f"条目过多({len(entries)}), 请控制在 60 条以内")
    return await reference_verify.verify_references(req.bibtex)
