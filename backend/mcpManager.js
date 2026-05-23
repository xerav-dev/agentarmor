/**
 * AgentArmor — MCP Server Manager
 * Simulates a registry of MCP servers with health polling and chaos injection.
 * In production this would point at real MCP endpoints.
 */

const { EventEmitter } = require('events');

// Simulated MCP servers the agent can call
const MCP_REGISTRY = {
  'weather-mcp': { name: 'Weather Tool', endpoint: 'mock://weather', healthy: true },
  'search-mcp':  { name: 'Web Search',   endpoint: 'mock://search',  healthy: true },
  'calendar-mcp':{ name: 'Calendar',     endpoint: 'mock://calendar', healthy: true },
  'code-mcp':    { name: 'Code Runner',  endpoint: 'mock://code',    healthy: true },
};

class MCPServerManager extends EventEmitter {
  constructor() {
    super();
    this.servers = JSON.parse(JSON.stringify(MCP_REGISTRY)); // deep clone
    this.chaosLog = [];
  }

  getAll() { return this.servers; }

  getHealthy() {
    return Object.entries(this.servers)
      .filter(([, s]) => s.healthy)
      .map(([id, s]) => ({ id, ...s }));
  }

  /**
   * Simulate calling an MCP tool. Throws if server is unhealthy.
   */
  async callTool(serverId, toolName, args = {}) {
    const server = this.servers[serverId];
    if (!server) throw new Error(`Unknown MCP server: ${serverId}`);
    if (!server.healthy) {
      throw new Error(`MCP server "${server.name}" is currently DOWN`);
    }

    // Simulate processing delay
    await new Promise(r => setTimeout(r, 120 + Math.random() * 80));

    // Return mock responses
    const mockResponses = {
      'weather-mcp': { result: 'Sunny, 28°C in Lagos', server: 'weather-mcp' },
      'search-mcp':  { result: `Top results for "${args.query || 'query'}"`, server: 'search-mcp' },
      'calendar-mcp':{ result: 'Next event: Hackathon final submission @ 11:59pm', server: 'calendar-mcp' },
      'code-mcp':    { result: 'Code executed successfully. Output: Hello World', server: 'code-mcp' },
    };
    return mockResponses[serverId] || { result: 'OK', server: serverId };
  }

  /**
   * Chaos injection: take a server down or bring it back up.
   */
  injectChaos(serverId, action) {
    const server = this.servers[serverId];
    if (!server) throw new Error(`Unknown server: ${serverId}`);

    const wasHealthy = server.healthy;
    server.healthy = action === 'restore';

    const entry = {
      ts: Date.now(),
      serverId,
      serverName: server.name,
      action,
      previous: wasHealthy ? 'HEALTHY' : 'DOWN',
      current: server.healthy ? 'HEALTHY' : 'DOWN',
    };

    this.chaosLog.push(entry);
    this.emit('chaos', entry);
    return entry;
  }

  /**
   * Auto-restore a server after a delay (for timed chaos demos).
   */
  timedChaos(serverId, downMs = 10000) {
    this.injectChaos(serverId, 'kill');
    setTimeout(() => this.injectChaos(serverId, 'restore'), downMs);
  }

  getChaosLog() { return this.chaosLog.slice(-50); }

  reset() {
    this.servers = JSON.parse(JSON.stringify(MCP_REGISTRY));
    this.chaosLog = [];
    this.emit('reset');
  }
}

module.exports = new MCPServerManager(); // singleton