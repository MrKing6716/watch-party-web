import { useEffect, useRef, useState } from 'react';
import { RelayClient } from '../net/RelayClient';
import type { RoomSession, RoomState } from '../types';

interface AdminRoom { code: string; hostName: string; createdAt: number; participants: number; members: { id: string; name: string; isHost: boolean; isAdmin: boolean }[]; video: RoomState }
interface Snapshot { generatedAt: number; online: number; inRooms: number; roomCount: number; rooms: AdminRoom[] }
interface Props { onEnter: (relay: RelayClient, session: RoomSession) => void }

export default function AdminDashboard({ onEnter }: Props) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [joining, setJoining] = useState('');
  const active = useRef(true);
  const refreshing = useRef(false);
  const request = useRef<AbortController | null>(null);
  const pending = useRef<RelayClient | null>(null);

  async function refresh() {
    if (refreshing.current) return;
    refreshing.current = true;
    const controller = new AbortController(); request.current = controller;
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const response = await fetch('/api/admin/rooms', { cache: 'no-store', signal: controller.signal });
      const data = await response.json();
      if (!active.current) return;
      if (!response.ok) { if (response.status === 401 || response.status === 403) setSnapshot(null); throw new Error(data.error || 'Не удалось получить список комнат.'); }
      setSnapshot(data); setError('');
    } catch (problem) { if (active.current) setError(problem instanceof Error && problem.name !== 'AbortError' ? problem.message : 'Сервер не ответил вовремя. Повторяем подключение…'); }
    finally { clearTimeout(timer); refreshing.current = false; if (active.current) setLoading(false); }
  }
  useEffect(() => {
    active.current = true; refresh();
    const timer = setInterval(refresh, 5000);
    return () => { active.current = false; clearInterval(timer); request.current?.abort(); pending.current?.close(); };
  }, []);

  async function join(room: string) {
    if (joining) return;
    setJoining(room); setError('');
    const relay = new RelayClient(); pending.current = relay;
    try {
      // Establish the relay first so the ticket cannot expire while Render wakes up.
      await relay.connect();
      if (!active.current) { relay.close(); return; }
      const response = await fetch('/api/admin/join', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ room }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Не удалось подтвердить вход.');
      if (!active.current) { relay.close(); return; }
      const session = await new Promise<RoomSession>((resolve, reject) => {
        const timer = setTimeout(() => { unsubscribe(); reject(new Error('Комната не ответила. Обновите список и попробуйте снова.')); }, 10000);
        const unsubscribe = relay.onMessage(message => {
          if (message.type === 'joined') {
            clearTimeout(timer); unsubscribe();
            if (!message.isAdmin) { reject(new Error('Сервер не подтвердил права администратора.')); return; }
            resolve({ roomCode: message.room, isHost: false, isAdmin: true, myName: '🛡 Администратор', initialNames: message.names, initialState: message.state });
          } else if (message.type === 'error') { clearTimeout(timer); unsubscribe(); reject(new Error(message.message)); }
        });
        relay.send({ type: 'admin-join', room, ticket: data.ticket });
      });
      if (!active.current) { relay.close(); return; }
      pending.current = null; onEnter(relay, session);
    } catch (problem) {
      relay.close(); pending.current = null;
      if (active.current) { setJoining(''); setError(problem instanceof Error && problem.message !== 'connect-failed' ? problem.message : 'Не удалось подключиться к серверу комнат.'); }
    }
  }
  const filtered = snapshot?.rooms.filter(room => `${room.code} ${room.hostName} ${room.members.map(member => member.name).join(' ')}`.toLowerCase().includes(query.toLowerCase())) || [];
  return <main className="admin-dashboard">
    <div className="admin-title"><div><p className="eyebrow">Только для владельца</p><h1>Панель администратора</h1><p>Общий онлайн и активные комнаты кинотеатра.</p></div><button className="admin-button" onClick={refresh}>Обновить</button></div>
    <div className="admin-stats" aria-live="polite">
      <div><span>Онлайн</span><strong>{snapshot?.online ?? '—'}</strong><small>Подключения без администратора</small></div>
      <div><span>Смотрят в комнатах</span><strong>{snapshot?.inRooms ?? '—'}</strong><small>Участники активных просмотров</small></div>
      <div><span>Активные комнаты</span><strong>{snapshot?.roomCount ?? '—'}</strong><small>Обновление каждые 5 секунд</small></div>
    </div>
    {error && <p className="entry-error" role="alert">{error}{snapshot && ' Ниже показаны последние полученные данные.'}</p>}
    <div className="admin-list-heading"><h2>Комнаты</h2><label><span className="sr-only">Поиск комнаты или участника</span><input placeholder="Код, ведущий или участник" value={query} onChange={event => setQuery(event.target.value)} /></label></div>
    {loading && !snapshot && <p className="admin-empty" role="status">Подключаемся к серверу комнат…</p>}
    {!loading && snapshot && !filtered.length && <div className="admin-empty">{query ? 'По этому запросу комнат нет.' : 'Пока никто не создал комнату. Новые комнаты появятся здесь автоматически.'}</div>}
    <div className="admin-rooms">{filtered.map(room => <article className="admin-room" key={room.code}>
      <div className="admin-room-top"><span className="admin-room-code">{room.code}</span><span>{room.participants} участн.</span></div>
      <h3>Ведущий: {room.hostName}</h3>
      <p className="admin-members">{room.members.map(member => member.name).join(', ')}</p>
      <p className="admin-film">{room.video.url ? `${room.video.kind === 'youtube' ? 'YouTube' : room.video.kind === 'direct' ? 'Видео' : 'Сайт'} · ${room.video.playing ? 'идёт просмотр' : 'пауза / ожидание'}` : 'Видео ещё не выбрано'}</p>
      {room.video.url && <p className="admin-source" title={room.video.url}>{room.video.url}</p>}
      <button className="primary-button" disabled={!!joining} onClick={() => join(room.code)}>{joining === room.code ? 'Подключаемся…' : 'Войти для проверки'}</button>
    </article>)}</div>
    <footer className="admin-footer">Вход администратора виден участникам. Вы сможете смотреть и писать в чат; управление видео остаётся у ведущего.<br />{snapshot && `Данные на ${new Date(snapshot.generatedAt).toLocaleTimeString('ru-RU')}. Один человек с двух устройств учитывается как два подключения.`}</footer>
  </main>;
}
