# Build from the repository root: docker build -f api/Dockerfile .
FROM python:3.12-slim
RUN pip install --no-cache-dir uv==0.12.17
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never
WORKDIR /srv/api

# Dependencies first, so a code change does not reinstall them.
COPY api/pyproject.toml api/uv.lock ./
RUN uv sync --locked --no-dev --no-install-project

COPY config /srv/config
COPY api/alembic.ini ./
COPY api/migrations ./migrations
COPY api/overclock ./overclock
RUN uv sync --locked --no-dev --no-editable

ENV PATH="/srv/api/.venv/bin:$PATH" OVERCLOCK_RULES_PATH=/srv/config/rules.json
RUN useradd --system --no-create-home overclock
USER overclock
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s \
  CMD ["python", "-c", "import urllib.request as u; u.urlopen('http://127.0.0.1:8000/health', timeout=2)"]
CMD ["sh", "-c", "alembic upgrade head && exec uvicorn overclock.main:app --host 0.0.0.0 --port 8000"]
