@echo off
REM 一键启动后端(8000)与前端(5173), 浏览器打开 http://localhost:5173
start "research-web-backend" cmd /k "cd /d %~dp0backend && .venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000"
start "research-web-frontend" cmd /k "cd /d %~dp0frontend && npm run dev"
echo.
echo 启动中... 稍后访问 http://localhost:5173
timeout /t 3 >nul
