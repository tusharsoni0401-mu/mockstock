# MockStock backend image: Node realtime engine + on-demand Python analytics worker
# in ONE container, so server/src/reports.ts can spawn ../../worker/report.py using
# worker/.venv. Build context = repo root.
FROM node:20-bookworm-slim

# Python 3 + venv for the analytics worker. The wheels for
# psycopg2-binary/numpy/pandas/scipy/matplotlib/openpyxl install without a compiler
# on this glibc/Debian base (manylinux). Add libfreetype6/libpng16-16 only if a
# matplotlib import error appears at report time.
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 python3-venv python3-pip \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# 1) Node deps first (Docker layer cache). tsx is a runtime dependency now, so
#    --omit=dev still installs everything needed to run `tsx src/index.ts`.
COPY server/package.json server/package-lock.json server/
RUN cd server && npm ci --omit=dev

# 2) Python deps into worker/.venv (reports.ts pythonCmd() auto-detects this path).
COPY worker/requirements.txt worker/
RUN python3 -m venv worker/.venv \
    && worker/.venv/bin/pip install --no-cache-dir -r worker/requirements.txt

# 3) Application source. node_modules / .venv / .env / reports are excluded by
#    .dockerignore so this COPY never clobbers the installed deps or leaks secrets.
COPY server/ server/
COPY worker/ worker/

WORKDIR /app/server
ENV NODE_ENV=production
# Render injects PORT; index.ts reads process.env.PORT ?? 4000.
CMD ["npm", "start"]
