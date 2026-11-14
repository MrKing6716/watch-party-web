import { useEffect, useState } from 'react';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import LobbyScreen from './src/screens/LobbyScreen';
import RoomScreen from './src/screens/RoomScreen';
import AdminDashboard from './src/screens/AdminDashboard.web';
import type { RelayClient } from './src/net/RelayClient';
import type { RoomSession } from './src/types';
import './web.css';

export default function App() {
  const [active, setActive] = useState<{ relay: RelayClient; session: RoomSession } | null>(null);
  const [adminMode, setAdminMode] = useState(location.pathname.startsWith('/admin'));
  const [isAdmin, setIsAdmin] = useState(false);
  const [checking, setChecking] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/admin/session', { cache: 'no-store', signal: controller.signal }).then(response => response.json()).then(data => setIsAdmin(data.isAdmin === true)).catch(() => {}).finally(() => setChecking(false));
    return () => controller.abort();
  }, []);
  function showPanel() { active?.relay.close(); setActive(null); setAdminMode(true); history.pushState(null, '', '/admin'); }
  function showCinema() { active?.relay.close(); setActive(null); setAdminMode(false); history.pushState(null, '', '/'); }
  return <SafeAreaProvider><SafeAreaView style={{ flex: 1, backgroundColor: '#0f1115' }}>
    {isAdmin && <nav className="admin-nav" aria-label="Управление сайтом"><span>🛡 Администратор</span><button onClick={showPanel}>{active?.session.isAdmin ? '← К списку комнат' : 'Панель управления'}</button><button onClick={showCinema}>Кинотеатр</button></nav>}
    {active ? <RoomScreen relay={active.relay} session={active.session} onLeave={() => setActive(null)} />
      : adminMode ? (checking ? <p className="admin-empty">Проверяем доступ…</p> : isAdmin ? <AdminDashboard onEnter={(relay, session) => setActive({ relay, session })} /> : <div className="admin-empty"><p>Панель доступна только владельцу сайта.</p><a href="/signin-with-chatgpt?return_to=%2Fadmin" target="_top">Войти через ChatGPT</a></div>)
      : <LobbyScreen onEnter={(relay, session) => setActive({ relay, session })} />}
  </SafeAreaView></SafeAreaProvider>;
}
