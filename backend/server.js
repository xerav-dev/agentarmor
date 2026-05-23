/**
 * AgentArmor — Express Server
 * Routes:
 *   POST /api/chat          — send a message, get routed LLM response
 *   POST /api/chaos/llm     — inject LLM provider outage
 *   POST /api/chaos/mcp     — inject MCP server outage
 *   GET  /api/status        — full system status snapshot
 *   GET  /api/events        — recent event history
 *   POST /api/reset         — restore everything to healthy
 *   WS   /ws                — real-time event stream for dashboard
 */

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const http = require('http');
const WebSocket = require('ws');

const { routeRequest, setChaos, getChaosState, getBreakerStates, getBreakerInstances } = require('./llmRouter');
const mcpManager = require('./mcpManager');
const eventBus = require('./eventBus');

const app = express();
app.use(cors());
app.use(express.json());

// ---------------------------------------------------------------------------
// Wire up internal events → EventBus
// ---------------------------------------------------------------------------

const { geminiBreaker, llamaBreaker } = getBreakerInstances();

geminiBreaker.onStateChange(e => eventBus.publish('BREAKER_STATE', e));
llamaBreaker.onStateChange(e => eventBus.publish('BREAKER_STATE', e));

mcpManager.on('chaos', e => eventBus.publish('MCP_CHAOS', e));
mcpManager.on('reset', () => eventBus.publish('SYSTEM_RESET', {}));

// ---------------------------------------------------------------------------
// Chat endpoint — the core of the demo
// ---------------------------------------------------------------------------

app.post('/api/chat', async (req, res) => {
  const { messages } = req.body;
  if (!messages || !Array.isArray(messages)) {
    return res.status(400).json({ error: 'messages array required' });
  }

  eventBus.publish('CHAT_REQUEST', { messageCount: messages.length, ts: Date.now() });

  try {
    // Check which MCP tools are healthy and prepend context
    const healthyMCP = mcpManager.getHealthy();
    const downMCP = Object.entries(mcpManager.getAll())
      .filter(([, s]) => !s.healthy)
      .map(([id, s]) => s.name);

    // Enrich the last user message with MCP tool status context
    const enrichedMessages = [...messages];
    const lastMsg = enrichedMessages[enrichedMessages.length - 1];
    if (lastMsg && lastMsg.role === 'user') {
      const toolStatus = healthyMCP.length > 0
        ? `Available tools: ${healthyMCP.map(t => t.name).join(', ')}.`
        : 'WARNING: All MCP tools are currently offline.';
      const downStatus = downMCP.length > 0
        ? ` DOWN tools: ${downMCP.join(', ')}.`
        : '';
      lastMsg.content = lastMsg.content;
    }

    const result = await routeRequest(enrichedMessages);

    eventBus.publish('CHAT_RESPONSE', {
      provider: result.provider,
      fallbackUsed: result.fallbackUsed,
      allDown: result.allDown || false,
      latency: result.totalLatency,
      routingLog: result.routingLog,
    });

    res.json({
      reply: result.text,
      provider: result.provider,
      model: result.model,
      fallbackUsed: result.fallbackUsed,
      allDown: result.allDown || false,
      latency: result.totalLatency,
      routingLog: result.routingLog,
      breakerStates: result.breakerStates,
      mcpStatus: {
        healthy: healthyMCP.map(t => t.name),
        down: downMCP,
      },
    });
  } catch (err) {
    eventBus.publish('CHAT_ERROR', { error: err.message });
    res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Chaos injection — LLM providers
// ---------------------------------------------------------------------------

app.post('/api/chaos/llm', (req, res) => {
  const { provider, action } = req.body; // provider: 'gemini'|'llama', action: 'kill'|'restore'
  if (!provider || !action) return res.status(400).json({ error: 'provider and action required' });

  const down = action === 'kill';
  setChaos(provider, down);

  eventBus.publish('LLM_CHAOS', { provider, action, down, ts: Date.now() });

  res.json({ ok: true, provider, action, chaosState: getChaosState() });
});

// ---------------------------------------------------------------------------
// Chaos injection — MCP servers
// ---------------------------------------------------------------------------

app.post('/api/chaos/mcp', (req, res) => {
  const { serverId, action } = req.body;
  if (!serverId || !action) return res.status(400).json({ error: 'serverId and action required' });

  try {
    const entry = mcpManager.injectChaos(serverId, action);
    res.json({ ok: true, entry });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// System status snapshot
// ---------------------------------------------------------------------------

app.get('/api/status', (req, res) => {
  res.json({
    llm: {
      chaos: getChaosState(),
      breakers: getBreakerStates(),
    },
    mcp: mcpManager.getAll(),
    healthyMCP: mcpManager.getHealthy().map(t => t.id),
    recentChaos: mcpManager.getChaosLog().slice(-10),
    uptime: process.uptime(),
    ts: Date.now(),
  });
});

// ---------------------------------------------------------------------------
// Event history
// ---------------------------------------------------------------------------

app.get('/api/events', (req, res) => {
  res.json(eventBus.getHistory(100));
});

// ---------------------------------------------------------------------------
// Reset everything
// ---------------------------------------------------------------------------

app.post('/api/reset', (req, res) => {
  setChaos('gemini', false);
  setChaos('llama', false);
  mcpManager.reset();

  // Reset breaker states manually
  const { geminiBreaker: gb, llamaBreaker: lb } = getBreakerInstances();
  gb.state = 'CLOSED'; gb.failureCount = 0;
  lb.state = 'CLOSED'; lb.failureCount = 0;

  eventBus.publish('SYSTEM_RESET', { ts: Date.now() });
  res.json({ ok: true, message: 'All systems restored to healthy state' });
});

// ---------------------------------------------------------------------------
// HTTP + WebSocket server
// ---------------------------------------------------------------------------

const server = http.createServer(app);
const wss = new WebSocket.Server({ server, path: '/ws' });

wss.on('connection', (ws) => {
  eventBus.addWSClient(ws);
  eventBus.publish('CLIENT_CONNECTED', { clientCount: wss.clients.size });
});

const PORT = process.env.PORT || 4000;
server.listen(PORT, () => {
  console.log(`\n🛡️  AgentArmor Gateway running on http://localhost:${PORT}`);
  console.log(`📡  WebSocket stream: ws://localhost:${PORT}/ws`);
  console.log(`\n   POST /api/chat          → Send a message`);
  console.log(`   POST /api/chaos/llm     → Kill/restore Gemini or Llama`);
  console.log(`   POST /api/chaos/mcp     → Kill/restore MCP servers`);
  console.log(`   GET  /api/status        → Full system snapshot`);
  console.log(`   POST /api/reset         → Restore everything\n`);
});

module.exports = { app, server };