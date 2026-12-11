import { DEFAULT_RELAY_URL } from './config';
import { account } from '../account/AccountApi';

const LEGACY_WAIT_MS = 2500;

export const relayError = (message) => Object.assign(new Error(message.message || 'connect-failed'), { code: message.code ? 'relay.' + message.code : message.type === 'moderation' ? 'mod.' + message.action : undefined });

export class RelayClient {
  ws = null;
  messageListeners = new Set();
  closeListeners = new Set();
  stopped = false;
  renewal = null;
  refreshing = false;
  isAdmin = false;
  legacy = false;

  async connect(options = {}) {
    this.stopped = false;
    const provider = options.tokenProvider || (() => account.getIdToken());
    for (let attempt = 0; attempt < 6; attempt++) {
      if (this.stopped) throw new Error('connect-failed');
      try { await this.open(provider); return; }
      catch (problem) {
        if (this.stopped || (problem instanceof Error && problem.message !== 'connect-failed') || attempt === 5) throw problem;
        await new Promise(resolve => setTimeout(resolve, 2000));
      }
    }
  }

  open(provider) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(DEFAULT_RELAY_URL);
      this.ws = ws;
      let settled = false;
      let legacyTimer = null;
      let timer = setTimeout(() => fail(new Error('connect-failed')), 8000);
      const fail = (problem) => { if (settled) return; settled = true; clearTimeout(timer); clearTimeout(legacyTimer); ws.close(); reject(problem); };
      const authorize = async () => {
        if (this.refreshing || this.stopped || ws.readyState !== WebSocket.OPEN) return;
        this.refreshing = true;
        try {
          const token = await provider();
          if (!this.stopped && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'authorize', token }));
        } catch (problem) {
          if (!settled) fail(problem);
          else { this.messageListeners.forEach(listener => listener({ type: 'error', code: 'auth-invalid', message: problem?.message || '' })); ws.close(); }
        } finally { this.refreshing = false; }
      };
      const acceptLegacy = async () => {
        try { await provider(); } catch (problem) { fail(problem); return; }
        if (settled || this.stopped || ws.readyState !== WebSocket.OPEN) return;
        this.legacy = true;
        settled = true;
        clearTimeout(timer);
        resolve();
      };
      ws.onopen = () => {
        clearTimeout(timer);
        legacyTimer = setTimeout(() => { void acceptLegacy(); }, LEGACY_WAIT_MS);
        timer = setTimeout(() => fail(Object.assign(new Error('timeout'), { code: 'lobby.errTimeout' })), 25000);
      };
      ws.onmessage = event => {
        let message;
        try { message = JSON.parse(event.data); } catch { return; }
        if (message.type === 'hello') { clearTimeout(legacyTimer); void authorize(); return; }
        if (message.type === 'authorized') {
          this.isAdmin = message.isAdmin === true;
          this.legacy = false;
          if (!this.renewal) this.renewal = setInterval(() => { void authorize(); }, 25000);
          if (!settled) { settled = true; clearTimeout(timer); resolve(); }
          return;
        }
        if (!settled && (message.type === 'error' || message.type === 'moderation')) { fail(relayError(message)); return; }
        this.messageListeners.forEach(listener => listener(message));
      };
      ws.onerror = () => fail(new Error('connect-failed'));
      ws.onclose = () => {
        clearTimeout(timer);
        clearTimeout(legacyTimer);
        if (this.renewal) clearInterval(this.renewal);
        this.renewal = null;
        if (!settled) { settled = true; reject(new Error('connect-failed')); }
        else this.closeListeners.forEach(listener => listener());
      };
    });
  }

  onMessage(listener) { this.messageListeners.add(listener); return () => this.messageListeners.delete(listener); }
  onClose(listener) { this.closeListeners.add(listener); return () => this.closeListeners.delete(listener); }
  send(message) { if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(message)); }
  close() { this.stopped = true; if (this.renewal) clearInterval(this.renewal); this.renewal = null; this.ws?.close(); this.ws = null; }
}
