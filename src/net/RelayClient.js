import { DEFAULT_RELAY_URL } from './config';

const CONNECT_ATTEMPTS = 6;
const PER_ATTEMPT_TIMEOUT_MS = 8000;
const RETRY_DELAY_MS = 2000;

export class RelayClient {
  ws = null;
  messageListeners = new Set();
  closeListeners = new Set();

  connect() {
    return new Promise((resolve, reject) => {
      const tryOnce = (attemptsLeft) => {
        let settled = false;
        const ws = new WebSocket(DEFAULT_RELAY_URL);

        const timeoutId = setTimeout(() => {
          if (settled) return;
          settled = true;
          ws.close();
          if (attemptsLeft > 1) setTimeout(() => tryOnce(attemptsLeft - 1), RETRY_DELAY_MS);
          else reject(new Error('connect-failed'));
        }, PER_ATTEMPT_TIMEOUT_MS);

        ws.onopen = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timeoutId);
          this.ws = ws;
          ws.onmessage = (event) => {
            try {
              const msg = JSON.parse(event.data);
              this.messageListeners.forEach((l) => l(msg));
            } catch {
            }
          };
          ws.onclose = () => {
            this.closeListeners.forEach((l) => l());
          };
          resolve();
        };
        ws.onerror = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timeoutId);
          if (attemptsLeft > 1) setTimeout(() => tryOnce(attemptsLeft - 1), RETRY_DELAY_MS);
          else reject(new Error('connect-failed'));
        };
      };

      tryOnce(CONNECT_ATTEMPTS);
    });
  }

  onMessage(listener) {
    this.messageListeners.add(listener);
    return () => this.messageListeners.delete(listener);
  }

  onClose(listener) {
    this.closeListeners.add(listener);
    return () => this.closeListeners.delete(listener);
  }

  send(msg) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  close() {
    this.ws?.close();
    this.ws = null;
  }
}
