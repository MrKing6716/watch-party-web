import { useEffect, useRef, useState } from 'react';
import { RelayClient } from '../net/RelayClient';
import type { RoomSession } from '../types';

interface Props { onEnter: (relay: RelayClient, session: RoomSession) => void }
export default function LobbyScreen({ onEnter }: Props) {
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
    if (join && !/^[A-Z0-9]{4,8}$/.test(code)) { setError('Введите код комнаты, который прислал друг.'); return; }
    const finalName = name.trim() || (join ? 'Гость' : 'Хост');
    setError(''); setBusy(true);
    try { localStorage.setItem('wp:name', finalName); } catch { /* Optional persistence. */ }
    const relay = new RelayClient();
    pending.current = relay;
    try {
      await relay.connect();
      if (disposed.current) { relay.close(); return; }
      const session = await new Promise<RoomSession>((resolve, reject) => {
        const timer = setTimeout(() => { unsubscribe(); reject(new Error('Сервер не ответил. Попробуйте ещё раз.')); }, 12000);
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
      if (!disposed.current) { setError(problem instanceof Error && problem.message !== 'connect-failed' ? problem.message : 'Не удалось подключиться. Проверьте интернет и попробуйте ещё раз.'); setBusy(false); }
    }
  }

  return <main className="lobby">
    <header className="brand"><span className="brand-mark" aria-hidden="true">▶</span>Смотрим вместе<span className="web-badge">Веб-версия</span></header>
    <div className="lobby-grid">
      <section>
        <p className="eyebrow">Кинотеатр с друзьями</p>
        <h1>Ваш вечер.<br />Ваш фильм.<br /><span>Все вместе.</span></h1>
        <p className="lead">Включайте видео, приглашайте друзей и обсуждайте любимые моменты в чате рядом с экраном.</p>
        <ol className="steps"><li><b>1</b>Создайте свою комнату</li><li><b>2</b>Отправьте друзьям ссылку или код</li><li><b>3</b>Вставьте ссылку на видео и смотрите</li></ol>
      </section>
      <section className="entry-card" aria-label="Вход в кинотеатр">
        <h2>Начнём просмотр?</h2><p>Комнаты общие с Android-приложением.<br />Устанавливать ничего не нужно.</p>
        <label htmlFor="viewer-name">Ваше имя</label>
        <input id="viewer-name" placeholder="Как вас зовут?" autoComplete="nickname" maxLength={24} value={name} onChange={e => setName(e.target.value)} disabled={busy} />
        <button className="primary-button" disabled={busy} onClick={() => enter(false)}>Создать комнату →</button>
        <form className="entry-divider" onSubmit={e => { e.preventDefault(); enter(true); }}>
          <label htmlFor="room-code">Уже пригласили? Введите код комнаты</label>
          <input id="room-code" placeholder="Например, X7K2Q9" autoComplete="off" maxLength={8} value={roomCode} onChange={e => setRoomCode(e.target.value.toUpperCase())} disabled={busy} />
          <button className="secondary-button" type="submit" disabled={busy}>Присоединиться</button>
        </form>
        {busy && <p className="entry-status" role="status">Подключаемся… Первый запуск сервера может занять до минуты.</p>}
        {error && <p className="entry-error" role="alert">{error}</p>}
      </section>
    </div>
    <footer className="web-footnote">YouTube и прямые ссылки на видео — с синхронизацией. Сторонние сайты открываются во встроенном окне, если разрешают это; управление их плеерами остаётся у каждого участника.</footer>
  </main>;
}
