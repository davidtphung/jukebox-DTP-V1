import { describe, expect, it } from 'vitest';
import { parseLink } from '../../shared/links.ts';

describe('links', () => {
  it.each([
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3', 'youtube', 'video', 'dQw4w9WgXcQ'],
    ['youtu.be/dQw4w9WgXcQ?si=x', 'youtube', 'video', 'dQw4w9WgXcQ'],
    ['https://music.youtube.com/playlist?list=PL1234567890abc', 'youtube', 'playlist', 'PL1234567890abc'],
    ['https://open.spotify.com/intl-de/track/4uLU6hMCjMI75M1A2tKUQC?si=1', 'spotify', 'track', '4uLU6hMCjMI75M1A2tKUQC'],
    ['spotify:playlist:37i9dQZF1DXcBWIGoYBM5M', 'spotify', 'playlist', '37i9dQZF1DXcBWIGoYBM5M'],
  ])('accepts %s', (url, source, kind, id) => expect(parseLink(url)).toEqual({ source, kind, id }));
  it('remembers the playlist a video was opened from, but not an endless Mix', () => {
    expect(parseLink('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL1234567890abc&index=2')).toEqual({ source: 'youtube', kind: 'video', id: 'dQw4w9WgXcQ', list: 'PL1234567890abc' });
    expect(parseLink('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=RDdQw4w9WgXcQ')).not.toHaveProperty('list');
  });
  it.each([
    'https://evil.com/watch?v=dQw4w9WgXcQ', 'https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ', 'https://youtube.com@evil.com/watch?v=dQw4w9WgXcQ',
    'javascript:alert(1)', 'http://169.254.169.254/', 'https://www.youtube.com/watch?v=<script>', 'https://open.spotify.com/album/4uLU6hMCjMI75M1A2tKUQC',
    'https://www.youtube.com/watch?list=RDabcdefghijk', 'file:///etc/passwd', '', 'hello',
  ])('refuses %s', (url) => expect(parseLink(url)).toHaveProperty('error'));
});
