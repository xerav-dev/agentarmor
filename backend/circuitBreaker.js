/**
 * AgentArmor — Circuit Breaker
 * Tracks per-provider failure state: CLOSED → OPEN → HALF_OPEN → CLOSED
 */

const STATES = { CLOSED: 'CLOSED', OPEN: 'OPEN', HALF_OPEN: 'HALF_OPEN' };

class CircuitBreaker {
  constructor(name, opts = {}) {
    this.name = name;
    this.state = STATES.CLOSED;
    this.failureCount = 0;
    this.successCount = 0;
    this.lastFailureTime = null;

    // Config
    this.failureThreshold = opts.failureThreshold ?? 3;   // failures before OPEN
    this.recoveryTimeout = opts.recoveryTimeout ?? 15000; // ms before HALF_OPEN retry
    this.successThreshold = opts.successThreshold ?? 2;   // successes to re-CLOSE

    this.listeners = [];
  }

  onStateChange(fn) { this.listeners.push(fn); }

  _emit(event) { this.listeners.forEach(fn => fn({ breaker: this.name, ...event })); }

  getStatus() {
    return {
      name: this.name,
      state: this.state,
      failureCount: this.failureCount,
      successCount: this.successCount,
      lastFailureTime: this.lastFailureTime,
      canAttempt: this._canAttempt(),
    };
  }

  _canAttempt() {
    if (this.state === STATES.CLOSED) return true;
    if (this.state === STATES.OPEN) {
      const elapsed = Date.now() - this.lastFailureTime;
      if (elapsed >= this.recoveryTimeout) {
        this._transition(STATES.HALF_OPEN);
        return true;
      }
      return false;
    }
    if (this.state === STATES.HALF_OPEN) return true;
    return false;
  }

  _transition(newState) {
    const prev = this.state;
    this.state = newState;
    if (newState === STATES.HALF_OPEN) this.successCount = 0;
    this._emit({ event: 'STATE_CHANGE', from: prev, to: newState, ts: Date.now() });
  }

  recordSuccess() {
    if (this.state === STATES.HALF_OPEN) {
      this.successCount++;
      if (this.successCount >= this.successThreshold) {
        this.failureCount = 0;
        this._transition(STATES.CLOSED);
      }
    } else if (this.state === STATES.CLOSED) {
      this.failureCount = Math.max(0, this.failureCount - 1);
    }
  }

  recordFailure() {
    this.failureCount++;
    this.lastFailureTime = Date.now();
    this._emit({ event: 'FAILURE', failureCount: this.failureCount, ts: Date.now() });
    if (this.state === STATES.HALF_OPEN || this.failureCount >= this.failureThreshold) {
      this._transition(STATES.OPEN);
    }
  }
}

module.exports = { CircuitBreaker, STATES };