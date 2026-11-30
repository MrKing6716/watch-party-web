import { useEffect, useState } from 'react';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import LobbyScreen from './src/screens/LobbyScreen';
import RoomScreen from './src/screens/RoomScreen';
import AccountScreen from './src/account/AccountScreen.web';
import HistoryScreen from './src/history/HistoryScreen.web';
import { PATHS } from './src/SiteHeader.web';
import './web.css';

const pageFromPath = () => location.pathname.startsWith('/history') ? 'history' : location.pathname.startsWith('/account') ? 'account' : 'cinema';

export default function App() {
  const [active, setActive] = useState(null);
  const [page, setPage] = useState(pageFromPath);
  useEffect(() => {
    const onPop = () => { if (!active) setPage(pageFromPath()); };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [active]);
  function navigate(next) {
    setPage(next);
    if (location.pathname !== PATHS[next]) history.pushState(null, '', PATHS[next]);
    window.scrollTo(0, 0);
  }
  return <SafeAreaProvider><SafeAreaView style={{ flex: 1, backgroundColor: '#0f1115' }}>
    {active ? <RoomScreen relay={active.relay} session={active.session} onLeave={() => setActive(null)} />
      : page === 'account' ? <AccountScreen onNavigate={navigate} />
      : page === 'history' ? <HistoryScreen onNavigate={navigate} />
      : <LobbyScreen onNavigate={navigate} onEnter={(relay, session) => setActive({ relay, session })} />}
  </SafeAreaView></SafeAreaProvider>;
}
