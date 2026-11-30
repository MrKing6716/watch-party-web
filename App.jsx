import { useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import LobbyScreen from './src/screens/LobbyScreen';
import RoomScreen from './src/screens/RoomScreen';

export default function App() {
  const [active, setActive] = useState(null);

  return (
    <SafeAreaProvider>
      <SafeAreaView style={{ flex: 1, backgroundColor: '#0f1115' }} edges={['top', 'bottom']}>
        <StatusBar style="light" />
        {active ? (
          <RoomScreen relay={active.relay} session={active.session} onLeave={() => setActive(null)} />
        ) : (
          <LobbyScreen onEnter={(relay, session) => setActive({ relay, session })} />
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
