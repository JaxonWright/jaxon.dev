/** Minimal JSON the widget reads. `track` is null when nothing should be shown. */
export interface NowPlayingTrack {
  nowPlaying: boolean;
  track: string;
  artist: string;
  album: string | null;
  imageUrl: string | null;
  url: string | null;
  playedAt: string | null;
}

export interface NowPlayingResponse {
  track: NowPlayingTrack | null;
}

export interface LastfmEnv {
  LASTFM_USERNAME?: string;
}

export const DEFAULT_LASTFM_USERNAME = 'jxnw';
const CACHE_SECONDS = 30;
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function decodeEntities(value: string): string {
  return value
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)));
}

function stripTags(value: string): string {
  return decodeEntities(value.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function attr(tag: string, name: string): string {
  const match = tag.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i'));
  return decodeEntities((match?.[2] ?? match?.[3] ?? '').trim());
}

function httpsUrl(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('https://')) return trimmed;
  if (trimmed.startsWith('http://')) return `https://${trimmed.slice('http://'.length)}`;
  if (trimmed.startsWith('//')) return `https:${trimmed}`;
  if (trimmed.startsWith('/')) return `https://www.last.fm${trimmed}`;
  return null;
}

function largerArt(url: string): string {
  return url.replace(/\/i\/u\/(?:\d+s|\d+x\d+)\//, '/i/u/300x300/');
}

/** First recent-tracks row Last.fm marks as currently scrobbling. */
export function findNowPlayingRow(html: string): string | null {
  const open = /<tr\b([^>]*)>/gi;
  let match: RegExpExecArray | null;
  while ((match = open.exec(html))) {
    if (!/\bchartlist-row--now-scrobbling\b/.test(match[1])) continue;
    const end = html.indexOf('</tr>', match.index);
    if (end < 0) return null;
    return html.slice(match.index, end + 5);
  }
  return null;
}

function cellHtml(row: string, className: string): string {
  const re = new RegExp(`<td\\b[^>]*\\b${className}\\b[^>]*>([\\s\\S]*?)<\\/td>`, 'i');
  return row.match(re)?.[1] ?? '';
}

function firstAnchor(html: string): { href: string; title: string; text: string } | null {
  const match = html.match(/<a\b([^>]*)>([\s\S]*?)<\/a>/i);
  if (!match) return null;
  return { href: attr(match[1], 'href'), title: attr(match[1], 'title'), text: stripTags(match[2]) };
}

/** Parse a Last.fm profile or recent-tracks partial. Returns null track unless a now-scrobbling row is present. */
export function parseNowPlayingHtml(html: unknown): NowPlayingResponse {
  try {
    if (typeof html !== 'string' || !html.includes('chartlist-row--now-scrobbling')) return { track: null };
    const row = findNowPlayingRow(html);
    if (!row) return { track: null };

    const nameCell = cellHtml(row, 'chartlist-name');
    const artistCell = cellHtml(row, 'chartlist-artist');
    const imageCell = cellHtml(row, 'chartlist-image');
    const nameLink = firstAnchor(nameCell);
    const artistLink = firstAnchor(artistCell);
    const playTag = row.match(/<a\b[^>]*\bchartlist-play-button\b[^>]*>/i)?.[0] ?? '';

    const track = nameLink?.title || nameLink?.text || attr(playTag, 'data-track-name');
    const artist = artistLink?.title || artistLink?.text || attr(playTag, 'data-artist-name');
    if (!track || !artist) return { track: null };

    const imgTag = imageCell.match(/<img\b[^>]*>/i)?.[0] ?? '';
    const imageUrl = httpsUrl(largerArt(attr(imgTag, 'src')));
    const album = attr(imgTag, 'alt') || null;
    const trackPath = attr(playTag, 'data-track-url') || nameLink?.href || '';
    const url = httpsUrl(trackPath.startsWith('/music/') ? trackPath : (nameLink?.href || ''));

    return {
      track: {
        nowPlaying: true,
        track,
        artist,
        album,
        imageUrl,
        url,
        playedAt: null,
      },
    };
  } catch {
    return { track: null };
  }
}

export function jsonResponse(body: NowPlayingResponse, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': `public, max-age=${CACHE_SECONDS}, s-maxage=${CACHE_SECONDS}`,
    },
  });
}

export function lastfmUsername(env: LastfmEnv): string {
  return env.LASTFM_USERNAME?.trim() || DEFAULT_LASTFM_USERNAME;
}

export async function loadNowPlaying(
  env: LastfmEnv,
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  const user = lastfmUsername(env);
  const url = `https://www.last.fm/user/${encodeURIComponent(user)}`;

  try {
    const res = await fetchImpl(url, {
      headers: {
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'en-US,en;q=0.9',
        'User-Agent': USER_AGENT,
      },
    });
    if (!res.ok) return jsonResponse({ track: null });
    const html = await res.text();
    if (/Rate Limited|Your request was blocked/i.test(html)) return jsonResponse({ track: null });
    return jsonResponse(parseNowPlayingHtml(html));
  } catch {
    return jsonResponse({ track: null });
  }
}
