import { createRoot } from 'react-dom/client';
import { App } from './ui/App.tsx';
import './ui/styles.css';

// Spotify only accepts the numeric address, and the two names don't share sign-ins or saved songs.
if (location.hostname === 'localhost') location.replace(location.href.replace('//localhost', '//127.0.0.1'));
else createRoot(document.getElementById('root')!).render(<App />);
