import { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import { ActivityIndicator, Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { WebView } from 'react-native-webview';
import type { VideoStageHandle, VideoStageProps } from './types';
import { PLAYER_FOCUS_SCRIPT } from './playerFocusScript';

type PlayerStatus = 'searching' | 'player' | 'manual' | 'not-found' | 'page';

const STATUS_TEXT: Record<PlayerStatus, string> = {
  searching: 'Ищем плеер на странице…',
  player: 'Плеер сайта · каждый управляет сам',
  manual: 'Нажмите ▶ в плеере · каждый управляет сам',
  'not-found': 'Плеер не найден. Выберите его на странице.',
  page: 'Страница фильма · каждый управляет сам',
};

const OtherWebViewStage = forwardRef<VideoStageHandle, VideoStageProps>(({ url }, ref) => {
  const webViewRef = useRef<WebView>(null);
  const [loadError, setLoadError] = useState(false);
  const [loadKey, setLoadKey] = useState(0);
  const [status, setStatus] = useState<PlayerStatus>('searching');
  const [showPage, setShowPage] = useState(false);

  useImperativeHandle(ref, () => ({
    applySync() {
      // Third-party players keep their own controls; no synchronization is claimed.
    },
  }));

  function openInBrowser() {
    Linking.openURL(url).catch(() => {});
  }

  function retry() {
    setLoadError(false);
    setShowPage(false);
    setStatus('searching');
    setLoadKey((k) => k + 1);
  }

  function togglePage() {
    const nextShowPage = !showPage;
    setShowPage(nextShowPage);
    setStatus(nextShowPage ? 'page' : 'searching');
    webViewRef.current?.injectJavaScript(
      'window.__watchPartyPlayer && window.__watchPartyPlayer.setMode(' + !nextShowPage + '); true;'
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <View style={styles.notice}>
        <Text style={styles.noticeText}>{STATUS_TEXT[status]}</Text>
        {!loadError && status !== 'searching' && (
          <TouchableOpacity onPress={togglePage} accessibilityRole="button">
            <Text style={styles.openLink}>{showPage ? 'Плеер' : 'Страница'}</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity onPress={openInBrowser} accessibilityRole="button">
          <Text style={styles.openLink}>В браузере</Text>
        </TouchableOpacity>
      </View>
      {loadError ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>Не удалось показать сайт во встроенном окне.</Text>
          <TouchableOpacity onPress={retry} style={styles.retryBtn}>
            <Text style={styles.retryBtnText}>Попробовать снова</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={openInBrowser} style={[styles.retryBtn, styles.retryBtnPrimary]}>
            <Text style={styles.retryBtnText}>Открыть в браузере</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <WebView
          ref={webViewRef}
          key={loadKey}
          source={{ uri: url }}
          style={styles.webview}
          allowsFullscreenVideo
          allowsInlineMediaPlayback
          mediaPlaybackRequiresUserAction={false}
          javaScriptEnabled
          domStorageEnabled
          thirdPartyCookiesEnabled
          sharedCookiesEnabled
          setSupportMultipleWindows={false}
          allowsBackForwardNavigationGestures
          injectedJavaScript={PLAYER_FOCUS_SCRIPT}
          onLoadStart={() => {
            setStatus('searching');
            setShowPage(false);
          }}
          onMessage={(event) => {
            try {
              const message = JSON.parse(event.nativeEvent.data);
              if (message.type === 'watch-party-player' &&
                  Object.prototype.hasOwnProperty.call(STATUS_TEXT, message.status)) {
                setStatus(message.status as PlayerStatus);
              }
            } catch {
              // Ignore unrelated messages sent by the website.
            }
          }}
          startInLoadingState
          renderLoading={() => (
            <View style={styles.loadingBox}>
              <ActivityIndicator color="#5b8cff" size="large" />
            </View>
          )}
          onError={() => setLoadError(true)}
        />
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  notice: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: '#3a2f1f',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  noticeText: { color: '#e8c98a', fontSize: 11, flex: 1 },
  openLink: { color: '#8fb0ff', fontSize: 11.5, fontWeight: '700' },
  webview: { flex: 1, backgroundColor: '#000' },
  loadingBox: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', backgroundColor: '#000' },
  errorBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  errorText: { color: '#9aa2b1', fontSize: 13, textAlign: 'center' },
  retryBtn: { backgroundColor: '#262b36', paddingHorizontal: 16, paddingVertical: 10, borderRadius: 8 },
  retryBtnPrimary: { backgroundColor: '#5b8cff' },
  retryBtnText: { color: '#fff', fontSize: 13, fontWeight: '700' },
});

export default OtherWebViewStage;
