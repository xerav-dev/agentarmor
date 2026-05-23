/**
 * AgentArmor — Event Bus
 * Central pub/sub for all system events. Feeds the real-time dashboard via WebSocket.
 */

const { EventEmitter } = require('events');

class EventBus extends EventEmitter {
  constructor() {
    super();
    this.history = []; // rolling log of last 200 events
    this.wsClients = new Set();
  }

  publish(type, data) {
    const event = { type, data, ts: Date.now(), id: Math.random().toString(36).slice(2) };
    this.history.push(event);
    if (this.history.length > 200) this.history.shift();

    // Broadcast to all connected WebSocket clients
    const payload = JSON.stringify(event);
    for (const ws of this.wsClients) {
      try {
        if (ws.readyState === 1 /* OPEN */) ws.send(payload);
      } catch (_) { /* client disconnected */ }
    }

    this.emit(type, event);
    return event;
  }

  addWSClient(ws) {
    this.wsClients.add(ws);
    // Send last 30 events on connect so dashboard hydrates immediately
    const recent = this.history.slice(-30);
    ws.send(JSON.stringify({ type: 'HISTORY', data: recent }));
    ws.on('close', () => this.wsClients.delete(ws));
  }

  getHistory(limit = 50) {
    return this.history.slice(-limit);
  }
}

module.exports = new EventBus(); // singleton