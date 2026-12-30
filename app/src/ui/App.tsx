import { useEffect, useState } from 'react';
import type { Config } from '../../shared/protocol.ts';
import { config as load } from '../session.ts';
import { SpotifyAuth } from '../sources/spotify.ts';
import { Messages, State, ThemeButton } from './bits.tsx';
import { navigate } from './hooks.ts';
import { Render } from './Render.tsx';
import { Room } from './Room.tsx';
import { Side } from './Side.tsx';
import { Start } from './Start.tsx';

function Callback({ config }: { config: Config }) {
  const [error, fail] = useState('');
  useEffect(() => { new SpotifyAuth(config.spotifyClientId).finish(new URLSearchParams(location.search)).then((back) => navigate(back.startsWith('/') && !back.startsWith('//') ? back : '/', true), (e) => fail((e as Error).message)); }, []);
  return <main id="main" style={{ minHeight: '100dvh', display: 'grid', placeContent: 'center' }}>{error ? <State level={1} icon="triangle-alert" title="Spotify didn't connect" focus acts={[{ label: 'Go back', run: () => navigate('/') }]}>{error}</State> : <State level={1} icon="loader-circle" title="Connecting Spotify">One moment.</State>}</main>;
}

export function App() {
  const [path, set] = useState(location.pathname), [config, setConfig] = useState<Config | null>(null);
  useEffect(() => { const f = () => set(location.pathname); addEventListener('popstate', f); void load().then(setConfig); return () => removeEventListener('popstate', f); }, []);
  const room = /^\/r\/([\w-]+)(\/(?:ipod|render|settings))?\/?$/.exec(path);
  useEffect(() => { if (!room) document.title = path === '/render' ? 'Jukebox render, Jukebox DTP' : 'Jukebox DTP'; }, [path]);
  return <><a className="skip" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}>Skip to the music</a>
    {room ? <Room key={room[1]} id={room[1]!} page={room[2] ?? ''} config={config} />
      : path === '/callback' ? config && <Callback config={config} />
      : path === '/render' ? <div className="app"><Side s={null} page="/render" /><main id="main" className="panel" tabIndex={-1}><div className="top"><h1 className="grow">Jukebox render</h1><ThemeButton /></div><div className="body"><Render s={null} /></div></main></div>
      : <Start />}
    <Messages /></>;
}
