#!/usr/bin/env node

import { readFileSync, existsSync, writeFileSync } from 'fs';
import { resolve, relative } from 'path';
import { pathToFileURL } from 'url';
import { htmlToText } from './html-text.mjs';
import { spotifyAccessToken } from './spotify-token.mjs';

const envPath = resolve(import.meta.dirname, '..', '.env');
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, 'utf-8').split('\n')) {
    const trimmed = line.trim();
    if (trimmed && !trimmed.startsWith('#')) {
      const eq = trimmed.indexOf('=');
      if (eq > 0) process.env[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
    }
  }
}

const SPOTIFY_CLIENT_ID = process.env.SPOTIFY_CLIENT_ID;
const SPOTIFY_CLIENT_SECRET = process.env.SPOTIFY_CLIENT_SECRET;
const SPOTIFY_REFRESH_TOKEN = process.env.SPOTIFY_REFRESH_TOKEN;
const SPOTIFY_USER_ID = process.env.SPOTIFY_USER_ID || '1265176482';
const FILE = process.env.PLAYLISTS_OUT
  ? resolve(process.env.PLAYLISTS_OUT)
  : resolve(import.meta.dirname, '..', 'src', 'app', 'services', 'playlist-data.ts');
const SNAPSHOT = resolve(import.meta.dirname, '..', 'src', 'app', 'services', 'playlists.snapshot.json');
/** Only make sure the file exists (tests, dev server): never refetch, never fail. Builds refresh, and keep the previous file if Spotify fails. */
const IF_MISSING = process.argv.includes('--if-missing');

export function writePlaylists(playlists, file = FILE) {
  const content =
`// IMPORTANT: THIS FILE IS AUTO GENERATED! DO NOT MANUALLY EDIT OR CHECKIN!
// Run \`npm run fetch:playlists\` to regenerate from Spotify.
import { SpotifyPlaylist } from './playlist';

export const SPOTIFY_PLAYLISTS: SpotifyPlaylist[] = ${JSON.stringify(playlists, null, 2)};
`;
  writeFileSync(file, content, 'utf-8');
  console.log(`Wrote ${playlists.length} playlists to ${relative(resolve(import.meta.dirname, '..'), file)}`);
}

function snapshotCounts() {
  try {
    const snapshot = JSON.parse(readFileSync(SNAPSHOT, 'utf8'));
    return new Map(snapshot.filter(p => p?.id && typeof p.trackCount === 'number').map(p => [p.id, p.trackCount]));
  } catch {
    return new Map();
  }
}

/** Public playlists only. Client-credentials responses are already public; a user token can also return private ones. */
export function mapPlaylists(items, counts = snapshotCounts()) {
  return items
    .filter(p => p && p.public !== false)
    .map(p => {
      const liveCount = p.tracks?.total ?? p.items?.total;
      return {
        id: p.id,
        name: htmlToText(p.name),
        description: htmlToText(p.description || ''),
        url: p.external_urls.spotify,
        imageUrl: p.images?.[0]?.url || '',
        // Development Mode can omit track totals for followed playlists. Keep the snapshot count instead of writing 0.
        trackCount: typeof liveCount === 'number' ? liveCount : (counts.get(p.id) ?? 0),
      };
    });
}

export async function fetchUserPlaylists(accessToken, { userId = SPOTIFY_USER_ID, userToken = false, fetchImpl = fetch } = {}) {
  const allPlaylists = [];
  let offset = 0;
  const limit = 50;
  // Personal-tier apps cannot call GET /users/{id}/playlists. A user token lists the library at /me/playlists.
  const base = userToken
    ? 'https://api.spotify.com/v1/me/playlists'
    : `https://api.spotify.com/v1/users/${userId}/playlists`;

  for (;;) {
    const url = `${base}?limit=${limit}&offset=${offset}`;
    let response;
    try {
      response = await fetchImpl(url, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
    } catch (err) {
      const wrapped = new Error(`Failed to fetch playlists: ${err instanceof Error ? err.message : err}`);
      wrapped.cause = err;
      throw wrapped;
    }

    if (!response.ok) {
      const error = new Error(`Failed to fetch playlists: ${await response.text()}`);
      error.status = response.status;
      throw error;
    }

    const page = await response.json();
    const items = Array.isArray(page.items) ? page.items : [];
    allPlaylists.push(...items);
    if (!page.next || items.length === 0) break;
    offset += limit;
  }

  return allPlaylists;
}

export async function loadPlaylists({
  clientId = SPOTIFY_CLIENT_ID,
  clientSecret = SPOTIFY_CLIENT_SECRET,
  refreshToken = SPOTIFY_REFRESH_TOKEN,
  userId = SPOTIFY_USER_ID,
  fetchImpl = fetch,
} = {}) {
  const accessToken = await spotifyAccessToken({
    clientId,
    clientSecret,
    refreshToken: refreshToken?.trim() || '',
    fetchImpl,
  });
  const items = await fetchUserPlaylists(accessToken, {
    userId,
    userToken: Boolean(refreshToken?.trim()),
    fetchImpl,
  });
  return mapPlaylists(items);
}

function keepExistingOrSnapshot(file, reason) {
  if (existsSync(file)) {
    console.warn(`⚠ Spotify playlist fetch failed (${reason}); keeping the existing playlists file.`);
    return;
  }
  if (existsSync(SNAPSHOT)) {
    writePlaylists(JSON.parse(readFileSync(SNAPSHOT, 'utf8')), file);
    console.warn(`⚠ Spotify playlist fetch failed (${reason}); using the committed playlist snapshot.`);
    return;
  }
  writePlaylists([], file);
  console.warn(`⚠ Spotify playlist fetch failed (${reason}); writing an empty list.`);
}

async function main() {
  if (IF_MISSING && existsSync(FILE)) process.exit(0);

  if (!SPOTIFY_CLIENT_ID || !SPOTIFY_CLIENT_SECRET) {
    console.warn(
      '⚠ Skipping Spotify playlist fetch: SPOTIFY_CLIENT_ID or SPOTIFY_CLIENT_SECRET not set.\n' +
      '  Set them in .env or environment to fetch live playlists:\n' +
      '  SPOTIFY_CLIENT_ID=your_id SPOTIFY_CLIENT_SECRET=your_secret\n'
    );
    // Keep a previously fetched list; otherwise use the snapshot so the app still compiles with playlists.
    if (!existsSync(FILE)) keepExistingOrSnapshot(FILE, 'Spotify credentials are not set');
    process.exit(0);
  }

  try {
    if (SPOTIFY_REFRESH_TOKEN?.trim()) {
      console.log('Fetching Spotify playlists with a user token.');
    }
    const playlists = await loadPlaylists();
    writePlaylists(playlists);
  } catch (err) {
    // A 401, 403, or network error must not fail the Pages build. Keep the last generated file when there is one.
    keepExistingOrSnapshot(FILE, err instanceof Error ? err.message : String(err));
    process.exit(0);
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  main().catch(err => {
    if (IF_MISSING) {
      keepExistingOrSnapshot(FILE, err instanceof Error ? err.message : String(err));
      process.exit(0);
    }
    console.error(err);
    process.exit(1);
  });
}
