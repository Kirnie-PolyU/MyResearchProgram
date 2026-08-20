"""LLM 设置接口: 读取/保存 base_url / api_key / model。"""
from __future__ import annotations

from fastapi import APIRouter
from pydantic import BaseModel

from .. import config

router = APIRouter(prefix="/api", tags=["settings"])


class LLMSettings(BaseModel):
    base_url: str | None = None
    api_key: str | None = None
    model: str | None = None


@router.get("/settings/llm")
def get_settings():
    return {
        "base_url": config.LLM_BASE_URL,
        "api_key": "****" + config.LLM_API_KEY[-4:] if len(config.LLM_API_KEY) > 4 else "",
        "model": config.LLM_MODEL,
        "configured": config.llm_configured(),
    }


@router.post("/settings/llm")
def save_settings(body: LLMSettings):
    config.update_llm_settings(body.base_url, body.api_key, body.model)
    return {"configured": config.llm_configured()}
