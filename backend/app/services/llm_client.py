"""LLM 客户端: 兼容任意 OpenAI 格式端点(DeepSeek / OpenAI / vLLM / Ollama 等)。"""
from __future__ import annotations

import json
import re
from typing import AsyncIterator

from openai import AsyncOpenAI

from .. import config


def get_client() -> AsyncOpenAI:
    if not config.llm_configured():
        raise RuntimeError("LLM 未配置: 请在设置中填写 base_url / api_key / model")
    return AsyncOpenAI(base_url=config.LLM_BASE_URL, api_key=config.LLM_API_KEY)


async def stream_chat(messages: list[dict], temperature: float = 0.7) -> AsyncIterator[str]:
    """流式对话, 逐块产出文本。"""
    client = get_client()
    stream = await client.chat.completions.create(
        model=config.LLM_MODEL,
        messages=messages,
        temperature=temperature,
        stream=True,
    )
    async for chunk in stream:
        delta = chunk.choices[0].delta.content if chunk.choices else None
        if delta:
            yield delta


async def chat(messages: list[dict], temperature: float = 0.3) -> str:
    """非流式对话, 返回完整文本。"""
    client = get_client()
    resp = await client.chat.completions.create(
        model=config.LLM_MODEL,
        messages=messages,
        temperature=temperature,
    )
    return resp.choices[0].message.content or ""


async def extract_search_queries(selected_text: str) -> list[str]:
    """用 LLM 从选中文本提取 2-3 组英文检索关键词; LLM 不可用时回退到原文。"""
    fallback = [" ".join(selected_text.split()[:30])]
    if not config.llm_configured():
        return fallback
    try:
        content = await chat([
            {"role": "system", "content": (
                "You extract academic search queries from a paper excerpt. "
                "Output ONLY a JSON array of 2-3 short English search queries "
                "(each <= 8 words) that would find closely related recent papers. "
                "Example: [\"federated learning differential privacy\", ...]"
            )},
            {"role": "user", "content": selected_text[:3000]},
        ])
        m = re.search(r"\[.*\]", content, re.DOTALL)
        if m:
            queries = [q.strip() for q in json.loads(m.group(0)) if isinstance(q, str) and q.strip()]
            if queries:
                return queries[:3]
    except Exception:
        pass
    return fallback
