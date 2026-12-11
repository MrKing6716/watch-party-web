import { useEffect, useRef, useState } from 'react';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import LobbyScreen from './src/screens/LobbyScreen';
import RoomScreen from './src/screens/RoomScreen';
import AccountScreen from './src/account/AccountScreen.web';
import AuthScreen from './src/account/AuthScreen.web';
import NicknameSetup from './src/account/NicknameSetup.web';
import GoogleHandoff from './src/account/GoogleHandoff.web';
import HistoryScreen from './src/history/HistoryScreen.web';
import { account, onAccountChange } from './src/account/AccountApi';
import { PATHS } from './src/SiteHeader.web';
import './web.css';

const pageFromPath = () => location.pathname.startsWith('/history') ? 'history' : location.pathname.startsWith('/account') ? 'account' : 'cinema';
const isHandoff = () => location.pathname.startsWith('/auth/google');

export default function App() {
  const [active, setActive] = useState(null);
  const [page, setPage] = useState(pageFromPath);
  const [user, setUser] = useState(undefined);
  const signedOut = useRef(false);
  useEffect(() => {
    const load = () => { account.current().then(found => setUser(found || null)).catch(() => setUser(null)); };
    load();
    return onAccountChange(load);
  }, []);
  useEffect(() => {
    const onPop = () => { if (!active) setPage(pageFromPath()); };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [active]);
  useEffect(() => { if (user === null && active) { active.relay.close(); setActive(null); } }, [user, active]);
  function navigate(next) {
    setPage(next);
    const room = new URLSearchParams(location.search).get('room');
    if (location.pathname !== PATHS[next]) history.pushState(null, '', PATHS[next] + (room ? '?room=' + encodeURIComponent(room) : ''));
    window.scrollTo(0, 0);
  }
  useEffect(() => {
    if (user === null) signedOut.current = true;
    else if (user && signedOut.current) {
      signedOut.current = false;
      if (pageFromPath() === 'account') navigate('cinema');
    }
  }, [user]);
  if (isHandoff()) return <SafeAreaProvider><SafeAreaView style={{ flex: 1, backgroundColor: '#0f1115' }}><GoogleHandoff /></SafeAreaView></SafeAreaProvider>;
  return <SafeAreaProvider><SafeAreaView style={{ flex: 1, backgroundColor: '#0f1115' }}>
    {user === undefined ? null
      : !user ? (page === 'account' ? <AccountScreen onNavigate={navigate} /> : <AuthScreen onNavigate={navigate} />)
      : !user.nickname ? <NicknameSetup onNavigate={navigate} />
      : active ? <RoomScreen relay={active.relay} session={active.session} onLeave={() => setActive(null)} />
      : page === 'account' ? <AccountScreen onNavigate={navigate} />
      : page === 'history' ? <HistoryScreen onNavigate={navigate} />
      : <LobbyScreen onNavigate={navigate} onEnter={(relay, session) => setActive({ relay, session })} />}
  </SafeAreaView></SafeAreaProvider>;
}
