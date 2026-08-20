"""FastAPI 入口: 挂载路由, 启动时准备示例项目。"""
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .routers import compile as compile_router
from .routers import files as files_router
from .routers import generate as generate_router
from .routers import papers as papers_router
from .routers import settings as settings_router

app = FastAPI(title="Research Writing Web", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(files_router.router)
app.include_router(compile_router.router)
app.include_router(papers_router.router)
app.include_router(generate_router.router)
app.include_router(settings_router.router)


@app.on_event("startup")
def startup():
    files_router.seed_sample_project()


@app.get("/api/health")
def health():
    return {"ok": True}
