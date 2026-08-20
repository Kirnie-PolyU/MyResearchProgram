"""LLM 生成接口: related work 与章节扩写, SSE 流式返回。"""
from __future__ import annotations

import json

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from .. import config
from ..services import llm_client, prompts

router = APIRouter(prefix="/api", tags=["generate"])


class PaperRef(BaseModel):
    cite_key: str
    title: str = ""
    year: int | None = None
    authors: list[str] = []
    abstract: str = ""
    bibtex: str = ""


class RelatedWorkRequest(BaseModel):
    selected_text: str
    papers: list[PaperRef] = []
    instructions: str = ""


class ExtendRequest(BaseModel):
    selected_text: str
    extend_type: str = "general"  # system_model | experiment | method | general
    instructions: str = ""


def _sse(payload: dict) -> str:
    return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"


async def _stream(messages: list[dict], final_payload: dict):
    """统一 SSE 流: start -> 若干 delta -> done(附带额外数据)。"""
    yield _sse({"type": "start"})
    try:
        async for delta in llm_client.stream_chat(messages):
            yield _sse({"type": "delta", "content": delta})
        yield _sse({"type": "done", **final_payload})
    except Exception as e:  # 把错误也通过 SSE 传给前端展示
        yield _sse({"type": "error", "message": str(e)})


@router.get("/generate/extend-types")
def extend_types():
    return {"types": [{"value": k, "label": v} for k, v in prompts.EXTEND_LABELS.items()]}


@router.post("/generate/related-work")
async def generate_related_work(req: RelatedWorkRequest):
    if not config.llm_configured():
        raise HTTPException(400, "LLM 未配置: 请先在设置中填写 base_url / api_key / model")
    if not req.papers:
        raise HTTPException(400, "请先勾选至少一篇文献")
    messages = prompts.build_related_work_prompt(
        req.selected_text, [p.model_dump() for p in req.papers], req.instructions
    )
    bibtex = "\n\n".join(p.bibtex for p in req.papers if p.bibtex)
    return StreamingResponse(
        _stream(messages, {"bibtex": bibtex}),
        media_type="text/event-stream",
    )


@router.post("/generate/extend")
async def generate_extend(req: ExtendRequest):
    if not config.llm_configured():
        raise HTTPException(400, "LLM 未配置: 请先在设置中填写 base_url / api_key / model")
    if not req.selected_text.strip():
        raise HTTPException(400, "请先在编辑器中选中文本")
    messages = prompts.build_extend_prompt(req.selected_text, req.extend_type, req.instructions)
    return StreamingResponse(_stream(messages, {}), media_type="text/event-stream")
