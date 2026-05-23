# 🛡️ AgentArmor

**Resilient AI Agent Gateway** — DevNetwork AI+ML Hackathon 2026
TrueFoundry "Resilient Agents" Challenge Submission

---

## What It Does

AgentArmor is a production-grade middleware gateway that keeps your AI agent alive when infrastructure fails.

It answers TrueFoundry's challenge directly:
> *"How does your agent behave when an MCP server starts erroring out? An LLM server goes down? OpenAI or Claude errors out or browns out?"*

**Answer: It routes around failure automatically, in real time, with zero UX interruption.**

### Core Features
- **LLM Circuit Breaker** — Gemini primary → Llama 3.1 (RunPod) fallback, with automatic state machine (CLOSED → OPEN → HALF_OPEN → CLOSED)
- **MCP Server Health Manager** — Tracks tool server status, enriches agent context with what's available
- **Chaos Injection Panel** — Kill any provider or MCP server mid-conversation from the dashboard
- **Real-time Event Stream** — WebSocket-fed live event log showing every failure, reroute, and recovery
- **Graceful UX Degradation** — User always gets a coherent response, even when all providers are down

---

## Architecture

```
User Chat (Next.js)
      │
      ▼
AgentArmor Gateway (Node/Express :4000)
      ├── LLM Router ──────── Gemini ──► [Circuit Breaker]
      │         └─────────── Llama  ──► [Circuit Breaker]  (RunPod)
      ├── MCP Manager ─────── weather-mcp, search-mcp, calendar-mcp, code-mcp
      ├── Event Bus ───────── WebSocket broadcast → Dashboard
      └── Chaos Engine ─────── /api/chaos/llm  /api/chaos/mcp

Dashboard (Next.js :3000)
      ├── Chat UI with provider badge + fallback indicator
      ├── LLM status + KILL/RESTORE buttons
      ├── MCP server status + KILL/RESTORE buttons
      ├── Live event feed (WebSocket)
      └── Request routing trace (per message)
```

---

## Quick Start

### 1. Backend

```bash
cd backend
cp .env .env.local   # edit with your API keys (optional - works without keys in demo mode)
npm install
npm start
# → Gateway running on http://localhost:4000
```

### 2. Frontend

```bash
cd frontend
npm install
npm run dev
# → Dashboard at http://localhost:3000
```

### 3. Demo Script (for judging / video)

1. Open http://localhost:3000
2. Send: *"What's the weather like today?"* → Gemini responds ✓
3. Click **KILL** next to Gemini in the right panel
4. Send: *"Tell me something interesting"*
5. Watch: circuit breaker trips → Llama fallback activates → response shows `⚡ FALLBACK ACTIVE`
6. Check the **Last Route** tab — see the full routing trace
7. Kill a few MCP servers too — agent reports tool degradation gracefully
8. Click **↺ Reset All Systems** — Gemini recovers, circuit closes
9. Send another message — back to Gemini ✓

---

## API Reference

```
POST /api/chat          body: { messages: [{role, content}] }
POST /api/chaos/llm     body: { provider: "gemini"|"llama", action: "kill"|"restore" }
POST /api/chaos/mcp     body: { serverId: "weather-mcp", action: "kill"|"restore" }
GET  /api/status        → full system snapshot
GET  /api/events        → last 100 events
POST /api/reset         → restore all systems
WS   /ws                → real-time event stream
```

---

## API Keys (Optional)

Works in **demo mode** without any keys (mock responses). To use real providers:

| Provider | Where to get key | .env variable |
|----------|-----------------|---------------|
| Gemini   | [aistudio.google.com](https://aistudio.google.com/app/apikey) | `GEMINI_API_KEY` |
| Llama via RunPod | [runpod.io](https://www.runpod.io/) | `RUNPOD_API_KEY` + `RUNPOD_ENDPOINT` |

---

## TrueFoundry Challenge Alignment

| Challenge Requirement | AgentArmor Implementation |
|----------------------|--------------------------|
| MCP server erroring out | `mcpManager.injectChaos()` + graceful agent context update |
| LLM server going down | Chaos flag + circuit breaker opens → instant reroute |
| Provider brownout | Failure threshold (2 failures) trips circuit before full outage |
| UX maintained during failure | Chat always returns a message; fallback/down state shown clearly |
| Agent resilience configuration | Circuit breaker config: `failureThreshold`, `recoveryTimeout`, `successThreshold` |

---

*Built for DevNetwork AI+ML Hackathon 2026 · TrueFoundry Resilient Agents Challenge*