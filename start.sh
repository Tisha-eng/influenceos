#!/bin/bash

# InfluenceOS — Local Start Script
# Starts both backend and frontend in one command

set -e

ROOT="$(cd "$(dirname "$0")" && pwd)"
BACKEND="$ROOT/backend"
FRONTEND="$ROOT/frontend"

echo ""
echo "  ██████  InfluenceOS"
echo "  Starting local development environment..."
echo ""

# ── Check Node.js ──────────────────────────────────────────
if ! command -v node &> /dev/null; then
  echo "❌  Node.js not found. Install it from https://nodejs.org and try again."
  exit 1
fi
echo "✅  Node.js $(node -v) found"

# ── Check .env ─────────────────────────────────────────────
if [ ! -f "$BACKEND/.env" ]; then
  echo ""
  echo "⚠️   No .env file found in backend/. Creating from example..."
  cp "$BACKEND/.env.example" "$BACKEND/.env"
  echo ""
  echo "👉  ACTION REQUIRED:"
  echo "    Open backend/.env and set your DATABASE_URL to your Neon connection string."
  echo "    Then run this script again."
  echo ""
  open -e "$BACKEND/.env" 2>/dev/null || nano "$BACKEND/.env"
  exit 1
fi

# ── Check DATABASE_URL is set ──────────────────────────────
DB_URL=$(grep "^DATABASE_URL=" "$BACKEND/.env" | cut -d '=' -f2-)
if [ -z "$DB_URL" ] || [[ "$DB_URL" == *"user:password"* ]] || [[ "$DB_URL" == *"localhost:5432"* ]]; then
  echo ""
  echo "❌  DATABASE_URL in backend/.env is not set to your Neon database."
  echo "    Get your connection string from neon.tech and paste it in backend/.env"
  echo ""
  open -e "$BACKEND/.env" 2>/dev/null || nano "$BACKEND/.env"
  exit 1
fi
echo "✅  Database URL found"

# ── Set frontend .env ──────────────────────────────────────
echo "REACT_APP_API_URL=http://localhost:4000/api" > "$FRONTEND/.env"
echo "✅  Frontend configured to use local backend"

# ── Install dependencies if needed ────────────────────────
if [ ! -d "$BACKEND/node_modules" ]; then
  echo ""
  echo "📦  Installing backend dependencies..."
  cd "$BACKEND" && npm install --silent
fi

if [ ! -d "$FRONTEND/node_modules" ]; then
  echo ""
  echo "📦  Installing frontend dependencies (this takes ~2 min first time)..."
  cd "$FRONTEND" && npm install --silent
fi

echo ""
echo "🚀  Starting InfluenceOS..."
echo ""
echo "    Backend  → http://localhost:4000"
echo "    Frontend → http://localhost:3000"
echo ""
echo "    Press Ctrl+C to stop everything."
echo ""

# ── Start backend in background ────────────────────────────
cd "$BACKEND"
node server.js &
BACKEND_PID=$!

# ── Wait for backend to be ready ──────────────────────────
echo "⏳  Waiting for backend to start..."
for i in {1..15}; do
  if curl -s http://localhost:4000/health > /dev/null 2>&1; then
    echo "✅  Backend is running"
    break
  fi
  sleep 1
done

# ── Start frontend ─────────────────────────────────────────
cd "$FRONTEND"
BROWSER=true npm start &
FRONTEND_PID=$!

# ── Handle Ctrl+C — kill both processes ───────────────────
cleanup() {
  echo ""
  echo "🛑  Stopping InfluenceOS..."
  kill $BACKEND_PID 2>/dev/null
  kill $FRONTEND_PID 2>/dev/null
  # Kill any lingering node processes on our ports
  lsof -ti:4000 | xargs kill -9 2>/dev/null
  lsof -ti:3000 | xargs kill -9 2>/dev/null
  echo "👋  Stopped. Bye!"
  exit 0
}
trap cleanup SIGINT SIGTERM

# ── Keep script alive ──────────────────────────────────────
wait
