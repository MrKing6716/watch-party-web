import { useEffect, useRef, useState } from 'react';
import { RelayClient } from '../net/RelayClient';
import type { RoomSession } from '../types';
import { errorText, t, useLang } from '../i18n';
import LanguageSwitcher from '../LanguageSwitcher.web';

interface Props { onEnter: (relay: RelayClient, session: RoomSession) => void }
export default function LobbyScreen({ onEnter }: Props) {
  useLang();
  const [name, setName] = useState(() => { try { return localStorage.getItem('wp:name') || ''; } catch { return ''; } });
  const [roomCode, setRoomCode] = useState(() => new URLSearchParams(location.search).get('room')?.slice(0, 8).toUpperCase() || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef<RelayClient | null>(null);
  const disposed = useRef(false);
  useEffect(() => { disposed.current = false; return () => { disposed.current = true; pending.current?.close(); }; }, []);

  async function enter(join: boolean) {
    if (busy) return;
    const code = roomCode.trim().toUpperCase();
    if (join && !/^[A-Z0-9]{4,8}$/.test(code)) { setError(t('lobby.errCode')); return; }
    const finalName = name.trim() || (join ? t('role.guest') : t('role.host'));
    setError(''); setBusy(true);
    try { localStorage.setItem('wp:name', finalName); } catch { /* Optional persistence. */ }
    const relay = new RelayClient();
    pending.current = relay;
    try {
      await relay.connect();
      if (disposed.current) { relay.close(); return; }
      const session = await new Promise<RoomSession>((resolve, reject) => {
        const timer = setTimeout(() => { unsubscribe(); reject(new Error(t('lobby.errTimeout'))); }, 12000);
        const unsubscribe = relay.onMessage((message) => {
          if (message.type === 'created' || message.type === 'joined') {
            clearTimeout(timer); unsubscribe();
            resolve({ roomCode: message.room, isHost: message.type === 'created', myName: finalName, initialNames: message.names,
              initialState: message.type === 'joined' ? message.state : { url: '', kind: null, playing: false, time: 0 } });
          } else if (message.type === 'error') { clearTimeout(timer); unsubscribe(); reject(new Error(message.message)); }
        });
        relay.send(join ? { type: 'join', room: code, name: finalName } : { type: 'create', name: finalName });
      });
      if (disposed.current) { relay.close(); return; }
      pending.current = null;
      onEnter(relay, session);
    } catch (problem) {
      relay.close(); pending.current = null;
      if (!disposed.current) { setError(errorText(problem, 'lobby.errConnect')); setBusy(false); }
    }
  }

  return <main className="lobby">
    <header className="brand"><span className="brand-mark" aria-hidden="true">▶</span>{t('brand')}<span className="web-badge">{t('lobby.badge')}</span><LanguageSwitcher /></header>
    <div className="lobby-grid">
      <section>
        <p className="eyebrow">{t('lobby.eyebrow')}</p>
        <h1>{t('lobby.h1.1')}<br />{t('lobby.h1.2')}<br /><span>{t('lobby.h1.3')}</span></h1>
        <p className="lead">{t('lobby.lead')}</p>
        <ol className="steps"><li><b>1</b>{t('lobby.step1')}</li><li><b>2</b>{t('lobby.step2')}</li><li><b>3</b>{t('lobby.step3')}</li></ol>
      </section>
      <section className="entry-card" aria-label={t('lobby.entry')}>
        <h2>{t('lobby.entryTitle')}</h2><p>{t('lobby.entryText1')}<br />{t('lobby.entryText2')}</p>
        <label htmlFor="viewer-name">{t('lobby.name')}</label>
        <input id="viewer-name" placeholder={t('lobby.namePlaceholder')} autoComplete="nickname" maxLength={24} value={name} onChange={e => setName(e.target.value)} disabled={busy} />
        <button className="primary-button" disabled={busy} onClick={() => enter(false)}>{t('lobby.create')}</button>
        <form className="entry-divider" onSubmit={e => { e.preventDefault(); enter(true); }}>
          <label htmlFor="room-code">{t('lobby.codeLabel')}</label>
          <input id="room-code" placeholder={t('lobby.codePlaceholder')} autoComplete="off" maxLength={8} value={roomCode} onChange={e => setRoomCode(e.target.value.toUpperCase())} disabled={busy} />
          <button className="secondary-button" type="submit" disabled={busy}>{t('lobby.join')}</button>
        </form>
        {busy && <p className="entry-status" role="status">{t('lobby.connecting')}</p>}
        {error && <p className="entry-error" role="alert">{error}</p>}
      </section>
    </div>
    <footer className="web-footnote">{t('lobby.footnote')}</footer>
  </main>;
}
