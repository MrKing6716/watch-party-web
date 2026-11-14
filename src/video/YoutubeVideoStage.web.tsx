import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { extractYoutubeId } from '../utils/detectVideoKind';
import type { VideoStageHandle, VideoStageProps } from './types';

interface Player { playVideo(): void; pauseVideo(): void; seekTo(time: number, allow: boolean): void; getCurrentTime(): number; getPlayerState(): number; destroy(): void; unMute(): void }
interface YoutubeApi { Player: new (node: HTMLElement, options: Record<string, unknown>) => Player }
const youtubeWindow = () => window as unknown as { YT?: YoutubeApi; onYouTubeIframeAPIReady?: () => void };
let loading: Promise<YoutubeApi> | null = null;
function loadApi(): Promise<YoutubeApi> {
  if (youtubeWindow().YT?.Player) return Promise.resolve(youtubeWindow().YT!);
  if (loading) return loading;
  loading = new Promise<YoutubeApi>((resolve, reject) => {
    const script = document.createElement('script');
    const timer = setTimeout(() => { script.remove(); reject(new Error('YouTube не ответил. Проверьте подключение.')); }, 20000);
    youtubeWindow().onYouTubeIframeAPIReady = () => { clearTimeout(timer); resolve(youtubeWindow().YT!); };
    script.src = 'https://www.youtube.com/iframe_api'; script.async = true;
    script.onerror = () => { clearTimeout(timer); script.remove(); reject(new Error('Не удалось подключиться к YouTube.')); };
    document.head.appendChild(script);
  }).catch(problem => { loading = null; throw problem; });
  return loading;
}

const YoutubeVideoStage = forwardRef<VideoStageHandle, VideoStageProps>(({ url, isHost, onHostEvent }, ref) => {
  const mount = useRef<HTMLDivElement>(null);
  const player = useRef<Player | null>(null);
  const ready = useRef(false);
  const callback = useRef(onHostEvent); callback.current = onHostEvent;
  const latest = useRef<{ time: number; playing: boolean; receivedAt: number } | null>(null);
  const [error, setError] = useState('');
  const [needsClick, setNeedsClick] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const apply = () => {
    const instance = player.current, state = latest.current;
    if (!ready.current || !instance || !state) return;
    const target = state.time + (state.playing ? Math.max(0, Date.now() - state.receivedAt) / 1000 : 0);
    if (Math.abs(instance.getCurrentTime() - target) > 1.2) instance.seekTo(target, true);
    if (state.playing) instance.playVideo(); else instance.pauseVideo();
  };
  useImperativeHandle(ref, () => ({ applySync(_action, time, playing) { if (!Number.isFinite(time) || time < 0) return; latest.current = { time, playing, receivedAt: Date.now() }; apply(); } }));

  useEffect(() => {
    let disposed = false;
    ready.current = false; setError(''); setNeedsClick(false);
    loadApi().then(api => {
      if (disposed || !mount.current) return;
      const node = document.createElement('div'); mount.current.replaceChildren(node);
      player.current = new api.Player(node, {
        width: '100%', height: '100%', videoId: extractYoutubeId(url), host: 'https://www.youtube-nocookie.com',
        playerVars: { playsinline: 1, controls: 1, rel: 0, origin: location.origin },
        events: {
          onReady: () => { if (disposed) return; ready.current = true; if (isHost) player.current?.playVideo(); else apply(); },
          onStateChange: ({ data }: { data: number }) => {
            if (disposed) return;
            if (data === 1) setNeedsClick(false);
            if (isHost && (data === 1 || data === 2 || data === 0)) callback.current?.(data === 1 ? 'play' : 'pause', player.current?.getCurrentTime() || 0, data === 1);
          },
          onAutoplayBlocked: () => { if (!disposed) setNeedsClick(true); },
          onError: () => { if (!disposed) setError('YouTube не разрешил воспроизведение этого видео. Проверьте ссылку или выберите другой ролик.'); },
        },
      });
    }).catch(problem => { if (!disposed) setError(problem.message); });
    const interval = setInterval(() => { const instance = player.current; if (isHost && ready.current && instance) callback.current?.('timeupdate', instance.getCurrentTime(), instance.getPlayerState() === 1); }, 2000);
    return () => { disposed = true; clearInterval(interval); ready.current = false; player.current?.destroy(); player.current = null; };
  }, [url, isHost, attempt]);

  return <div className="player-container">
    <div ref={mount} className="youtube-mount" aria-label="Плеер YouTube" />
    {needsClick && !error && <div className="player-message"><p>Нажмите, чтобы начать просмотр со звуком.</p><button className="player-action" onClick={() => { player.current?.unMute(); player.current?.playVideo(); if (!isHost) apply(); setNeedsClick(false); }}>Начать просмотр</button></div>}
    {error && <div className="player-message" role="alert"><p>{error}</p><button className="player-action" onClick={() => setAttempt(v => v + 1)}>Повторить</button><a href={url} target="_blank" rel="noopener noreferrer">Открыть на YouTube ↗</a></div>}
  </div>;
});
export default YoutubeVideoStage;
