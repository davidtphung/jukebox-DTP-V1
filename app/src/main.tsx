import './root.ts'; // First: it puts the address right before anything reads it.
import { createRoot } from 'react-dom/client';
import { App } from './ui/App.tsx';
import './ui/styles.css';

// Spotify only accepts the numeric address, and the two names don't share sign-ins or saved songs.
if (location.hostname === 'localhost') location.replace(location.href.replace('//localhost', '//127.0.0.1'));
// A custom domain on GitHub Pages can arrive over http, where browsers switch off the audio worklet, locks and more.
if (import.meta.env.MODE === 'review' && !isSecureContext) location.replace(location.href.replace(/^http:/, 'https:'));
else createRoot(document.getElementById('root')!).render(<App />);
