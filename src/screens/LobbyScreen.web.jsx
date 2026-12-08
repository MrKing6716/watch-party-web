import { useEffect, useRef, useState } from 'react';
import { RelayClient, relayError } from '../net/RelayClient';
import { errorText, t, useLang } from '../i18n';
import SiteHeader from '../SiteHeader.web';
import { account, onAccountChange } from '../account/AccountApi';

export default function LobbyScreen({ onEnter, onNavigate }) {
  useLang();
  const [name, setName] = useState(() => { try { return localStorage.getItem('wp:name') || ''; } catch { return ''; } });
  const [roomCode, setRoomCode] = useState(() => new URLSearchParams(location.search).get('room')?.slice(0, 8).toUpperCase() || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [lockedNick, setLockedNick] = useState('');
  const pending = useRef(null);
  const disposed = useRef(false);
  useEffect(() => { disposed.current = false; return () => { disposed.current = true; pending.current?.close(); }; }, []);
  useEffect(() => {
    let alive = true;
    const applyNickname = (found) => {
      if (!alive) return;
      setLockedNick(found?.nickname || '');
      if (found?.nickname) setName(found.nickname);
    };
    const recheck = () => account.current().then(applyNickname).catch(() => {});
    account.current().then(found => { applyNickname(found); if (found) return account.refreshProfile().then(applyNickname, recheck); }).catch(() => {});
    const stop = onAccountChange(recheck);
    return () => { alive = false; stop(); };
  }, []);

  async function enter(join) {
    if (busy) return;
    const code = roomCode.trim().toUpperCase();
    if (join && !/^[A-Z0-9]{4,8}$/.test(code)) { setError(t('lobby.errCode')); return; }
    if (!lockedNick && name.trim()) {
      setError(''); setBusy(true);
      let taken = false;
      try { taken = await account.isNameTaken(name); } catch { taken = false; }
      if (disposed.current) return;
      if (taken) { setBusy(false); setError(t('lobby.nameTaken')); return; }
    }
    const finalName = lockedNick || name.trim() || (join ? t('role.guest') : t('role.host'));
    setError(''); setBusy(true);
    if (!lockedNick) { try { localStorage.setItem('wp:name', finalName); } catch { } }
    const relay = new RelayClient();
    pending.current = relay;
    try {
      await relay.connect();
      if (disposed.current) { relay.close(); return; }
      const session = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => { unsubscribe(); reject(new Error(t('lobby.errTimeout'))); }, 12000);
        const unsubscribe = relay.onMessage((message) => {
          if (message.type === 'created' || message.type === 'joined') {
            clearTimeout(timer); unsubscribe();
            resolve({ roomCode: message.room, isHost: message.type === 'created', myName: finalName, initialNames: message.names,
              initialState: message.type === 'joined' ? message.state : { url: '', kind: null, playing: false, time: 0 } });
          } else if (message.type === 'error' || message.type === 'moderation') { clearTimeout(timer); unsubscribe(); reject(relayError(message)); }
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
    <SiteHeader page="cinema" onNavigate={onNavigate} />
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
        <input id="viewer-name" placeholder={t('lobby.namePlaceholder')} autoComplete="nickname" maxLength={24} value={name} onChange={e => setName(e.target.value)} disabled={busy || !!lockedNick} aria-describedby={lockedNick ? 'name-locked' : undefined} />
        {lockedNick && <p className="name-hint" id="name-locked">{t('lobby.nameLocked')}</p>}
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
