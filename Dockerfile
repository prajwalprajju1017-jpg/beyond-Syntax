FROM node:22-bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive
ENV NODE_ENV=production
ENV PORT=3000

# Install Python, Java JDK, and C/C++ compilers for sandbox code execution & AST/PDF services
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    python3-pip \
    default-jdk-headless \
    gcc \
    g++ \
    ca-certificates \
  && ln -sf /usr/bin/python3 /usr/local/bin/python \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install Node dependencies first for better layer caching
COPY package.json package-lock.json ./
RUN npm ci

# Install Python backend dependencies (including reportlab for PDF reports)
COPY backend/requirements.txt ./backend/requirements.txt
RUN pip3 install --no-cache-dir --break-system-packages -r backend/requirements.txt

# Copy source code
COPY . .

# Build Vite frontend assets (served as fallback; primary frontend is on Vercel)
RUN npm run build

EXPOSE 3000

CMD ["npx", "tsx", "server.ts"]
