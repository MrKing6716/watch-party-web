import { useEffect, useState } from 'react';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import LobbyScreen from './src/screens/LobbyScreen';
import RoomScreen from './src/screens/RoomScreen';
import AdminDashboard from './src/screens/AdminDashboard.web';
import AccountScreen from './src/account/AccountScreen.web';
import HistoryScreen from './src/history/HistoryScreen.web';
import { PATHS } from './src/SiteHeader.web';
import './web.css';

const pageFromPath = () => location.pathname.startsWith('/history') ? 'history' : location.pathname.startsWith('/account') ? 'account' : 'cinema';

export default function App() {
  const [active, setActive] = useState(null);
  const [adminMode, setAdminMode] = useState(location.pathname.startsWith('/admin'));
  const [page, setPage] = useState(pageFromPath);
  const [isAdmin, setIsAdmin] = useState(false);
  const [checking, setChecking] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/admin/session', { cache: 'no-store', signal: controller.signal }).then(response => response.json()).then(data => setIsAdmin(data.isAdmin === true)).catch(() => {}).finally(() => setChecking(false));
    return () => controller.abort();
  }, []);
  useEffect(() => {
    const onPop = () => { if (!active) { setPage(pageFromPath()); setAdminMode(location.pathname.startsWith('/admin')); } };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [active]);
  function navigate(next) {
    setPage(next); setAdminMode(false);
    if (location.pathname !== PATHS[next]) history.pushState(null, '', PATHS[next]);
    window.scrollTo(0, 0);
  }
  function showPanel() { active?.relay.close(); setActive(null); setAdminMode(true); history.pushState(null, '', '/admin'); }
  function showCinema() { active?.relay.close(); setActive(null); navigate('cinema'); }
  return <SafeAreaProvider><SafeAreaView style={{ flex: 1, backgroundColor: '#0f1115' }}>
    {isAdmin && <nav className="admin-nav" aria-label="Управление сайтом"><span>🛡 Администратор</span><button onClick={showPanel}>{active?.session.isAdmin ? '← К списку комнат' : 'Панель управления'}</button><button onClick={showCinema}>Кинотеатр</button></nav>}
    {active ? <RoomScreen relay={active.relay} session={active.session} onLeave={() => setActive(null)} />
      : adminMode ? (checking ? <p className="admin-empty">Проверяем доступ…</p> : isAdmin ? <AdminDashboard onEnter={(relay, session) => setActive({ relay, session })} /> : <div className="admin-empty"><p>Панель доступна только владельцу сайта.</p><a href="/signin-with-chatgpt?return_to=%2Fadmin" target="_top">Войти через ChatGPT</a></div>)
      : page === 'account' ? <AccountScreen onNavigate={navigate} />
      : page === 'history' ? <HistoryScreen onNavigate={navigate} />
      : <LobbyScreen onNavigate={navigate} onEnter={(relay, session) => setActive({ relay, session })} />}
  </SafeAreaView></SafeAreaProvider>;
}
