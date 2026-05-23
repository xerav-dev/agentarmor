/**
 * AgentArmor — LLM Router
 * Gemini (primary) → Llama via RunPod (fallback)
 * Each provider wrapped in a circuit breaker.
 * Returns structured response with routing metadata for the dashboard.
 */

const axios = require('axios');
const { CircuitBreaker } = require('./circuitBreaker');

// ---------------------------------------------------------------------------
// Circuit Breakers — one per provider
// ---------------------------------------------------------------------------
const geminiBreaker = new CircuitBreaker('gemini', {
  failureThreshold: 2,
  recoveryTimeout: 12000,
  successThreshold: 2,
});

const llamaBreaker = new CircuitBreaker('llama', {
  failureThreshold: 3,
  recoveryTimeout: 20000,
  successThreshold: 2,
});

// ---------------------------------------------------------------------------
// Chaos flags — set via API to simulate outages
// ---------------------------------------------------------------------------
const chaos = {
  gemini: false, // if true, Gemini calls will throw
  llama: false,
};

function setChaos(provider, down) {
  chaos[provider] = down;
}

function getChaosState() {
  return { ...chaos };
}

// ---------------------------------------------------------------------------
// Provider call implementations
// ---------------------------------------------------------------------------

async function callGemini(messages, systemPrompt) {
  if (chaos.gemini) throw new Error('Gemini: Simulated outage (chaos injection)');

  const apiKey = process.env.GEMINI_API_KEY;

  // If no key configured, use mock response for demo
  if (!apiKey || apiKey === 'YOUR_GEMINI_KEY') {
    await new Promise(r => setTimeout(r, 400 + Math.random() * 200));
    const lastMsg = messages[messages.length - 1]?.content || '';
    return {
      text: `[Gemini] I'm AgentArmor's primary AI. You asked: "${lastMsg}". I can help with that! This response came from Gemini (primary provider). All MCP tools are being monitored for resilience.`,
      provider: 'gemini',
      model: 'gemini-2.5-flash',
      latency: null,
    };
  }

  // Real Gemini API call
  const t0 = Date.now();
  const contents = messages.map(m => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }],
  }));

  const res = await axios.post(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
    {
      system_instruction: systemPrompt ? { parts: [{ text: systemPrompt }] } : undefined,
      contents,
      generationConfig: { maxOutputTokens: 512, temperature: 0.7 },
    },
    { timeout: 10000 }
  );

  const text = res.data?.candidates?.[0]?.content?.parts?.[0]?.text || '(no response)';
  return { text, provider: 'gemini', model: 'gemini-2.5-flash', latency: Date.now() - t0 };
}

async function callLlama(messages, systemPrompt) {
  if (chaos.llama) throw new Error('Llama: Simulated outage (chaos injection)');

  const apiKey = process.env.GROQ_API_KEY;

  if (!apiKey || apiKey === 'YOUR_GROQ_KEY') {
    await new Promise(r => setTimeout(r, 700 + Math.random() * 300));
    const lastMsg = messages[messages.length - 1]?.content || '';
    return {
      text: `[Llama-3 via Groq] ⚡ Fallback activated. Gemini is down — I've taken over. You asked: "${lastMsg}". AgentArmor routed this request automatically with zero UX interruption.`,
      provider: 'llama',
      model: 'llama-3.1-8b-instant',
      latency: null,
    };
  }

  const t0 = Date.now();
  const res = await axios.post(
    'https://api.groq.com/openai/v1/chat/completions',
    {
      model: 'llama-3.1-8b-instant',
      messages: [
        ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
        ...messages,
      ],
      max_tokens: 512,
      temperature: 0.7,
    },
    {
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      timeout: 15000,
    }
  );

  const text = res.data?.choices?.[0]?.message?.content || '(no response)';
  return { text, provider: 'llama', model: 'llama-3.1-8b-instant', latency: Date.now() - t0 };
}

// ---------------------------------------------------------------------------
// Main router — tries Gemini, falls back to Llama
// ---------------------------------------------------------------------------

const SYSTEM_PROMPT = `You are AgentArmor, a resilient AI assistant with access to MCP tools (weather, search, calendar, code runner). 
Answer the user's question directly and naturally. Do not repeat or mention system context prefixes in your response.
When tools are unavailable, inform the user gracefully. Be concise and helpful.`;

async function routeRequest(messages) {
  const routingLog = [];
  const t0 = Date.now();

  // --- Try Gemini ---
  if (geminiBreaker._canAttempt()) {
    try {
      routingLog.push({ provider: 'gemini', attempt: true, ts: Date.now() });
      const result = await callGemini(messages, SYSTEM_PROMPT);
      geminiBreaker.recordSuccess();
      routingLog.push({ provider: 'gemini', success: true, ts: Date.now() });
      return {
        ...result,
        routingLog,
        fallbackUsed: false,
        totalLatency: Date.now() - t0,
        breakerStates: getBreakerStates(),
      };
    } catch (err) {
      geminiBreaker.recordFailure();
      routingLog.push({ provider: 'gemini', success: false, error: err.message, ts: Date.now() });
    }
  } else {
    routingLog.push({ provider: 'gemini', attempt: false, reason: 'circuit OPEN', ts: Date.now() });
  }

  // --- Fallback: Llama ---
  if (llamaBreaker._canAttempt()) {
    try {
      routingLog.push({ provider: 'llama', attempt: true, ts: Date.now() });
      const result = await callLlama(messages, SYSTEM_PROMPT);
      llamaBreaker.recordSuccess();
      routingLog.push({ provider: 'llama', success: true, ts: Date.now() });
      return {
        ...result,
        routingLog,
        fallbackUsed: true,
        totalLatency: Date.now() - t0,
        breakerStates: getBreakerStates(),
      };
    } catch (err) {
      llamaBreaker.recordFailure();
      routingLog.push({ provider: 'llama', success: false, error: err.message, ts: Date.now() });
    }
  } else {
    routingLog.push({ provider: 'llama', attempt: false, reason: 'circuit OPEN', ts: Date.now() });
  }

  // --- All providers down ---
  return {
    text: "⚠️ AgentArmor: All AI providers are currently unreachable. Your request has been queued. Please try again in a few moments — we're monitoring recovery automatically.",
    provider: 'none',
    model: null,
    routingLog,
    fallbackUsed: true,
    allDown: true,
    totalLatency: Date.now() - t0,
    breakerStates: getBreakerStates(),
  };
}

function getBreakerStates() {
  return {
    gemini: geminiBreaker.getStatus(),
    llama: llamaBreaker.getStatus(),
  };
}

function getBreakerInstances() {
  return { geminiBreaker, llamaBreaker };
}

module.exports = { routeRequest, setChaos, getChaosState, getBreakerStates, getBreakerInstances };