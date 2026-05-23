import { useState, useEffect, useRef, useCallback } from 'react';

const API = 'http://localhost:4000';
const WS_URL = 'ws://localhost:4000/ws';

// ─── Helpers ────────────────────────────────────────────────────────────────

const ts = () => {
  if (typeof window === 'undefined') return '';
  return new Date().toLocaleTimeString('en-US', { hour12: false });
};

function StatusDot({ state }) {
  const colors = { CLOSED: '#22c55e', OPEN: '#ef4444', HALF_OPEN: '#f59e0b', healthy: '#22c55e', down: '#ef4444' };
  const color = colors[state] || '#555570';
  return (
    <span style={{
      display: 'inline-block', width: 8, height: 8, borderRadius: '50%',
      background: color, boxShadow: `0 0 6px ${color}`, flexShrink: 0,
    }} />
  );
}

function ProviderBadge({ name, isFallback }) {
  const colors = { gemini: '#4285f4', llama: '#a8ff3c', none: '#555570' };
  const color = colors[name] || '#888';
  return (
    <span style={{
      fontFamily: 'Space Mono, monospace', fontSize: 10, padding: '2px 8px',
      background: `${color}18`, border: `1px solid ${color}40`,
      borderRadius: 2, color, letterSpacing: '0.1em', textTransform: 'uppercase',
    }}>
      {name}{isFallback ? ' ⚡fallback' : ''}
    </span>
  );
}

// ─── Main Component ──────────────────────────────────────────────────────────

export default function AgentArmor() {
  const [messages, setMessages] = useState([
    { role: 'assistant', content: 'AgentArmor online. All systems nominal. Try asking me anything — then use the chaos panel to trigger a provider failure and watch me reroute in real time.', provider: 'gemini', ts: '' }
]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState(null);
  const [events, setEvents] = useState([]);
  const [wsConnected, setWsConnected] = useState(false);
  const [activeTab, setActiveTab] = useState('events'); // 'events' | 'routing'
  const [lastRouting, setLastRouting] = useState(null);

  const messagesEndRef = useRef(null);
  const wsRef = useRef(null);
  const inputRef = useRef(null);

  // ── WebSocket ──
  useEffect(() => {
    function connect() {
      const ws = new WebSocket(WS_URL);
      wsRef.current = ws;

      ws.onopen = () => setWsConnected(true);
      ws.onclose = () => { setWsConnected(false); setTimeout(connect, 3000); };

      ws.onmessage = (e) => {
        const msg = JSON.parse(e.data);
        if (msg.type === 'HISTORY') {
          setEvents(msg.data.reverse());
        } else {
          setEvents(prev => [msg, ...prev].slice(0, 80));
        }
      };
    }
    connect();
    return () => wsRef.current?.close();
    setMessages(prev => prev.map((m, i) => i === 0 ? { ...m, ts: ts() } : m));
}, []);
  // ── Fetch status ──
  const fetchStatus = useCallback(async () => {
    try {
      const r = await fetch(`${API}/api/status`);
      setStatus(await r.json());
    } catch (_) {}
  }, []);

  useEffect(() => {
    fetchStatus();
    const t = setInterval(fetchStatus, 2000);
    return () => clearInterval(t);
  }, [fetchStatus]);

  // ── Auto-scroll chat ──
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // ── Send message ──
  const sendMessage = async () => {
    const text = input.trim();
    if (!text || loading) return;
    setInput('');
    setLoading(true);

    const userMsg = { role: 'user', content: text, ts: ts() };
    setMessages(prev => [...prev, userMsg]);

    try {
      const history = [...messages, userMsg].map(m => ({ role: m.role, content: m.content }));
      const r = await fetch(`${API}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: history }),
      });
      const data = await r.json();
      setLastRouting(data);
      setMessages(prev => [...prev, {
        role: 'assistant',
        content: data.reply || data.error,
        provider: data.provider,
        fallbackUsed: data.fallbackUsed,
        allDown: data.allDown,
        latency: data.latency,
        ts: ts(),
      }]);
    } catch (err) {
      setMessages(prev => [...prev, { role: 'assistant', content: '⚠️ Gateway unreachable. Is the backend running?', provider: 'none', ts: ts() }]);
    }
    setLoading(false);
    inputRef.current?.focus();
  };

  // ── Chaos actions ──
  const chaosLLM = async (provider, action) => {
    await fetch(`${API}/api/chaos/llm`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider, action }),
    });
    fetchStatus();
  };

  const chaosMCP = async (serverId, action) => {
    await fetch(`${API}/api/chaos/mcp`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ serverId, action }),
    });
    fetchStatus();
  };

  const resetAll = async () => {
    await fetch(`${API}/api/reset`, { method: 'POST' });
    fetchStatus();
  };

  // ── Keyboard ──
  const onKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
  };

  const breakers = status?.llm?.breakers || {};
  const mcpServers = status?.mcp || {};
  const chaos = status?.llm?.chaos || {};

  const eventTypeColor = {
    CHAT_REQUEST: '#4285f4', CHAT_RESPONSE: '#22c55e', CHAT_ERROR: '#ef4444',
    LLM_CHAOS: '#ff3c3c', MCP_CHAOS: '#f59e0b', BREAKER_STATE: '#c084fc',
    SYSTEM_RESET: '#00e5ff', CLIENT_CONNECTED: '#555570',
  };

  // ── Styles (inline for portability) ──
  const S = {
    layout: { display: 'grid', gridTemplateColumns: '1fr 340px', gridTemplateRows: '56px 1fr', height: '100vh', gap: 0 },
    header: { gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: 16, padding: '0 24px', borderBottom: '1px solid #1a1a2e', background: '#080810' },
    logo: { fontWeight: 800, fontSize: 18, letterSpacing: '-0.02em', color: '#e8e8f0' },
    logoAccent: { color: '#ff3c3c' },
    wsDot: { width: 7, height: 7, borderRadius: '50%', background: wsConnected ? '#22c55e' : '#ef4444', boxShadow: `0 0 6px ${wsConnected ? '#22c55e' : '#ef4444'}`, display: 'inline-block', marginLeft: 'auto' },
    wsLabel: { fontFamily: 'Space Mono', fontSize: 10, color: wsConnected ? '#22c55e' : '#555570', letterSpacing: '0.1em' },

    // Chat panel
    chatPanel: { display: 'flex', flexDirection: 'column', borderRight: '1px solid #1a1a2e', overflow: 'hidden' },
    messagesArea: { flex: 1, overflowY: 'auto', padding: '20px 20px 8px', display: 'flex', flexDirection: 'column', gap: 16 },
    msg: (role) => ({
      display: 'flex', flexDirection: 'column', gap: 4,
      alignItems: role === 'user' ? 'flex-end' : 'flex-start',
      maxWidth: '85%', alignSelf: role === 'user' ? 'flex-end' : 'flex-start',
    }),
    bubble: (role, fallback, allDown) => ({
      padding: '10px 14px', borderRadius: role === 'user' ? '12px 12px 2px 12px' : '2px 12px 12px 12px',
      background: role === 'user' ? '#1a1a35' : allDown ? '#2d0a0a' : fallback ? '#0a1a0a' : '#0f0f1a',
      border: `1px solid ${role === 'user' ? '#2a2a45' : allDown ? '#5a1010' : fallback ? '#1a4a1a' : '#1a1a2e'}`,
      color: '#c8c8d8', fontSize: 14, lineHeight: 1.6,
      fontFamily: role === 'user' ? 'Syne, sans-serif' : 'Syne, sans-serif',
    }),
    msgMeta: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 10, fontFamily: 'Space Mono', color: '#444460' },

    // Input area
    inputArea: { padding: '12px 20px', borderTop: '1px solid #1a1a2e', display: 'flex', gap: 10, alignItems: 'flex-end' },
    textarea: {
      flex: 1, background: '#0f0f1a', border: '1px solid #1a1a2e', borderRadius: 6,
      color: '#e8e8f0', padding: '10px 14px', resize: 'none', fontSize: 14,
      outline: 'none', lineHeight: 1.5, minHeight: 44, maxHeight: 120,
      fontFamily: 'Syne, sans-serif',
    },
    sendBtn: {
      background: '#ff3c3c', color: '#fff', border: 'none', borderRadius: 6,
      padding: '10px 18px', fontWeight: 700, fontSize: 13, letterSpacing: '0.03em',
      opacity: loading ? 0.5 : 1, flexShrink: 0,
    },

    // Right panel
    rightPanel: { display: 'flex', flexDirection: 'column', overflow: 'hidden', background: '#080810' },
    section: { borderBottom: '1px solid #1a1a2e', padding: '16px 18px' },
    sectionLabel: { fontFamily: 'Space Mono', fontSize: 10, letterSpacing: '0.2em', textTransform: 'uppercase', color: '#555570', marginBottom: 10 },
    row: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 },
    providerName: { flex: 1, fontSize: 13, fontWeight: 600 },
    stateChip: (state) => {
      const c = { CLOSED: '#22c55e', OPEN: '#ef4444', HALF_OPEN: '#f59e0b' }[state] || '#555';
      return { fontFamily: 'Space Mono', fontSize: 10, padding: '2px 8px', borderRadius: 2, background: `${c}18`, border: `1px solid ${c}40`, color: c, letterSpacing: '0.1em' };
    },
    failCount: { fontFamily: 'Space Mono', fontSize: 10, color: '#555570' },
    chaosBtn: (active, type) => ({
      fontFamily: 'Space Mono', fontSize: 10, padding: '3px 10px', borderRadius: 2,
      border: `1px solid ${active ? '#ef444460' : '#2a2a3e'}`,
      background: active ? '#2d0a0a' : '#111118', color: active ? '#ef4444' : '#555570',
      letterSpacing: '0.05em', cursor: 'pointer',
    }),
    mcpRow: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 },
    mcpName: { flex: 1, fontSize: 12, color: '#999' },

    // Events / Routing tabs
    tabBar: { display: 'flex', borderBottom: '1px solid #1a1a2e' },
    tab: (active) => ({
      flex: 1, padding: '10px', fontFamily: 'Space Mono', fontSize: 10, letterSpacing: '0.1em',
      textTransform: 'uppercase', background: 'transparent', border: 'none',
      color: active ? '#00e5ff' : '#555570', borderBottom: active ? '1px solid #00e5ff' : '1px solid transparent',
      cursor: 'pointer',
    }),
    eventsArea: { flex: 1, overflowY: 'auto', padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 6 },
    eventItem: (type) => ({
      display: 'flex', gap: 8, alignItems: 'flex-start',
      padding: '6px 10px', borderRadius: 3, background: '#0f0f1a',
      border: `1px solid #1a1a2e`, fontSize: 11,
    }),
    eventType: (type) => ({
      fontFamily: 'Space Mono', fontSize: 9, color: eventTypeColor[type] || '#555',
      letterSpacing: '0.08em', minWidth: 90,
    }),
    eventData: { color: '#888', fontFamily: 'Space Mono', fontSize: 10, flex: 1, wordBreak: 'break-all' },

    resetBtn: {
      margin: '10px 18px', background: 'transparent', border: '1px solid #1a1a2e',
      borderRadius: 4, color: '#555570', padding: '8px', fontFamily: 'Space Mono',
      fontSize: 10, letterSpacing: '0.1em', textTransform: 'uppercase',
      cursor: 'pointer', width: 'calc(100% - 36px)',
    },
  };

  return (
    <div style={S.layout}>
      {/* HEADER */}
      <div style={S.header}>
        <span style={S.logo}>Agent<span style={S.logoAccent}>Armor</span></span>
        <span style={{ fontFamily: 'Space Mono', fontSize: 10, color: '#333348', letterSpacing: '0.2em', textTransform: 'uppercase' }}>
          Resilient AI Agent Gateway
        </span>
        <span style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={S.wsDot} />
          <span style={S.wsLabel}>{wsConnected ? 'LIVE' : 'DISCONNECTED'}</span>
        </span>
      </div>

      {/* CHAT PANEL */}
      <div style={S.chatPanel}>
        <div style={S.messagesArea}>
          {messages.map((m, i) => (
            <div key={i} style={S.msg(m.role)}>
              {m.role === 'assistant' && (
                <div style={S.msgMeta}>
                  {m.provider && <ProviderBadge name={m.provider} isFallback={m.fallbackUsed} />}
                  {m.latency && <span>{m.latency}ms</span>}
                  <span>{m.ts}</span>
                </div>
              )}
              <div style={S.bubble(m.role, m.fallbackUsed, m.allDown)}>
                {m.allDown && <span style={{ color: '#ef4444', fontWeight: 700 }}>⚠️ ALL PROVIDERS DOWN — </span>}
                {m.fallbackUsed && !m.allDown && <span style={{ color: '#a8ff3c', fontWeight: 700, fontSize: 12 }}>⚡ FALLBACK ACTIVE — </span>}
                {m.content}
              </div>
              {m.role === 'user' && <div style={{ ...S.msgMeta, justifyContent: 'flex-end' }}>{m.ts}</div>}
            </div>
          ))}
          {loading && (
            <div style={S.msg('assistant')}>
              <div style={S.bubble('assistant', false, false)}>
                <span style={{ opacity: 0.5 }}>Routing request</span>
                <span style={{ animation: 'pulse 1s infinite', marginLeft: 4 }}>...</span>
              </div>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        <div style={S.inputArea}>
          <textarea
            ref={inputRef}
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Send a message... (Enter to send)"
            style={S.textarea}
            rows={1}
          />
          <button onClick={sendMessage} disabled={loading || !input.trim()} style={S.sendBtn}>
            SEND
          </button>
        </div>
      </div>

      {/* RIGHT PANEL */}
      <div style={S.rightPanel}>

        {/* LLM Breaker Status */}
        <div style={S.section}>
          <div style={S.sectionLabel}>LLM Providers</div>

          {/* Gemini */}
          <div style={S.row}>
            <StatusDot state={breakers.gemini?.state || 'CLOSED'} />
            <span style={S.providerName}>Gemini 2.0 Flash</span>
            <span style={S.stateChip(breakers.gemini?.state || 'CLOSED')}>{breakers.gemini?.state || 'CLOSED'}</span>
          </div>
          <div style={{ ...S.row, marginLeft: 16, marginBottom: 12 }}>
            <span style={S.failCount}>fails: {breakers.gemini?.failureCount || 0}</span>
            <span style={{ flex: 1 }} />
            <button style={S.chaosBtn(chaos.gemini, 'kill')} onClick={() => chaosLLM('gemini', chaos.gemini ? 'restore' : 'kill')}>
              {chaos.gemini ? 'RESTORE' : 'KILL'}
            </button>
          </div>

          {/* Llama */}
          <div style={S.row}>
            <StatusDot state={breakers.llama?.state || 'CLOSED'} />
            <span style={S.providerName}>Llama 3.1 (RunPod)</span>
            <span style={S.stateChip(breakers.llama?.state || 'CLOSED')}>{breakers.llama?.state || 'CLOSED'}</span>
          </div>
          <div style={{ ...S.row, marginLeft: 16 }}>
            <span style={S.failCount}>fails: {breakers.llama?.failureCount || 0}</span>
            <span style={{ flex: 1 }} />
            <button style={S.chaosBtn(chaos.llama, 'kill')} onClick={() => chaosLLM('llama', chaos.llama ? 'restore' : 'kill')}>
              {chaos.llama ? 'RESTORE' : 'KILL'}
            </button>
          </div>
        </div>

        {/* MCP Servers */}
        <div style={S.section}>
          <div style={S.sectionLabel}>MCP Tool Servers</div>
          {Object.entries(mcpServers).map(([id, srv]) => (
            <div key={id} style={S.mcpRow}>
              <StatusDot state={srv.healthy ? 'healthy' : 'down'} />
              <span style={S.mcpName}>{srv.name}</span>
              <button
                style={{ ...S.chaosBtn(!srv.healthy), fontSize: 9, padding: '2px 8px' }}
                onClick={() => chaosMCP(id, srv.healthy ? 'kill' : 'restore')}
              >
                {srv.healthy ? 'KILL' : 'RESTORE'}
              </button>
            </div>
          ))}
        </div>

        {/* Tabs: Events / Routing */}
        <div style={S.tabBar}>
          <button style={S.tab(activeTab === 'events')} onClick={() => setActiveTab('events')}>Events</button>
          <button style={S.tab(activeTab === 'routing')} onClick={() => setActiveTab('routing')}>Last Route</button>
        </div>

        {activeTab === 'events' && (
          <div style={S.eventsArea}>
            {events.length === 0 && <span style={{ color: '#333348', fontFamily: 'Space Mono', fontSize: 10, padding: 8 }}>Waiting for events...</span>}
            {events.map((e, i) => (
              <div key={e.id || i} style={S.eventItem(e.type)}>
                <span style={S.eventType(e.type)}>{e.type}</span>
                <span style={S.eventData}>
                  {e.type === 'CHAT_RESPONSE' && `via ${e.data?.provider}${e.data?.fallbackUsed ? ' (fallback)' : ''} ${e.data?.latency}ms`}
                  {e.type === 'LLM_CHAOS' && `${e.data?.provider} → ${e.data?.action}`}
                  {e.type === 'MCP_CHAOS' && `${e.data?.serverName} → ${e.data?.current}`}
                  {e.type === 'BREAKER_STATE' && `${e.data?.breaker}: ${e.data?.from} → ${e.data?.to}`}
                  {e.type === 'SYSTEM_RESET' && 'all systems restored'}
                  {!['CHAT_RESPONSE','LLM_CHAOS','MCP_CHAOS','BREAKER_STATE','SYSTEM_RESET'].includes(e.type) && JSON.stringify(e.data).slice(0, 60)}
                </span>
              </div>
            ))}
          </div>
        )}

        {activeTab === 'routing' && (
          <div style={S.eventsArea}>
            {!lastRouting && <span style={{ color: '#333348', fontFamily: 'Space Mono', fontSize: 10, padding: 8 }}>Send a message to see routing trace.</span>}
            {lastRouting && (
              <>
                <div style={{ fontFamily: 'Space Mono', fontSize: 10, color: '#555570', letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: 8 }}>Last Request Trace</div>
                {(lastRouting.routingLog || []).map((step, i) => (
                  <div key={i} style={{ padding: '6px 10px', background: '#0f0f1a', border: `1px solid ${step.success === false ? '#3d1010' : step.success ? '#0f2d0f' : '#1a1a2e'}`, borderRadius: 3, marginBottom: 4 }}>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                      <span style={{ fontFamily: 'Space Mono', fontSize: 10, color: step.provider === 'gemini' ? '#4285f4' : '#a8ff3c' }}>{step.provider?.toUpperCase()}</span>
                      {step.attempt && <span style={{ fontFamily: 'Space Mono', fontSize: 9, color: '#555' }}>attempted</span>}
                      {step.success === true && <span style={{ fontFamily: 'Space Mono', fontSize: 9, color: '#22c55e' }}>✓ success</span>}
                      {step.success === false && <span style={{ fontFamily: 'Space Mono', fontSize: 9, color: '#ef4444' }}>✗ failed</span>}
                      {step.reason && <span style={{ fontFamily: 'Space Mono', fontSize: 9, color: '#f59e0b' }}>circuit OPEN</span>}
                    </div>
                    {step.error && <div style={{ fontFamily: 'Space Mono', fontSize: 9, color: '#666', marginTop: 3 }}>{step.error.slice(0, 80)}</div>}
                  </div>
                ))}
                <div style={{ padding: '8px 10px', background: '#0f0f1a', border: '1px solid #1a1a2e', borderRadius: 3, fontFamily: 'Space Mono', fontSize: 10, color: '#555' }}>
                  Total latency: {lastRouting.latency}ms · Provider: {lastRouting.provider} · Fallback: {lastRouting.fallbackUsed ? 'YES ⚡' : 'no'}
                </div>
              </>
            )}
          </div>
        )}

        <button style={S.resetBtn} onClick={resetAll}>↺ Reset All Systems</button>
      </div>
    </div>
  );
}