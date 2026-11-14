export interface DesktopPlayerEvent {
  id: string;
  type: 'status' | 'media';
  status?: 'loading' | 'ready' | 'error';
  message?: string;
  time?: number;
  playing?: boolean;
}

export interface DesktopBridge {
  open(options: { id: string; url: string; isHost: boolean }): Promise<{ id: string }>;
  bounds(id: string, rect: { x: number; y: number; width: number; height: number }): void;
  close(id: string): void;
  command(id: string, command: 'reload' | 'back' | 'page' | 'player'): Promise<void>;
  sync(id: string, state: { time: number; playing: boolean }): void;
  onEvent(callback: (event: DesktopPlayerEvent) => void): () => void;
}

declare global {
  interface Window { watchPartyDesktop?: DesktopBridge; }
}

export function getDesktopBridge(): DesktopBridge | undefined {
  return typeof window === 'undefined' ? undefined : window.watchPartyDesktop;
}
