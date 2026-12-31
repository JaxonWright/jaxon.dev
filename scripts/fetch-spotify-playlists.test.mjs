import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { loadPlaylists, mapPlaylists } from './fetch-spotify-playlists.mjs';

const script = resolve(import.meta.dirname, 'fetch-spotify-playlists.mjs');

function playlist(id, name, extra = {}) {
  return {
    id,
    name,
    description: extra.description ?? '',
    public: extra.public ?? true,
    external_urls: { spotify: `https://open.spotify.com/playlist/${id}` },
    images: extra.images ?? [{ url: `https://i.scdn.co/image/${id}` }],
    tracks: 'tracks' in extra ? extra.tracks : { total: extra.trackCount ?? 3 },
    items: extra.items,
  };
}

function runWithMock(file, mockSource) {
  const dir = mkdtempSync(join(tmpdir(), 'playlist-mock-'));
  const mock = join(dir, 'mock-fetch.mjs');
  writeFileSync(mock, mockSource);
  return spawnSync(process.execPath, ['--import', pathToFileURL(mock).href, script], {
    env: {
      ...process.env,
      PLAYLISTS_OUT: file,
      SPOTIFY_CLIENT_ID: 'client-id',
      SPOTIFY_CLIENT_SECRET: 'client-secret',
      SPOTIFY_REFRESH_TOKEN: 'refresh-token',
    },
    encoding: 'utf8',
  });
}

test('maps public playlists and drops private ones without changing the output shape', () => {
  const mapped = mapPlaylists([
    playlist('pub', 'Prime Rock', { description: 'R&amp;B', trackCount: 12 }),
    playlist('priv', 'Secret', { public: false }),
    playlist('items', 'Counted', { tracks: undefined, items: { total: 8 } }),
    playlist('1wLtKUWZY7t2BXFz7XLa9P', 'B A N G E R S - ThePrimeagen', { tracks: undefined, items: undefined }),
  ]);
  assert.deepEqual(mapped, [
    {
      id: 'pub',
      name: 'Prime Rock',
      description: 'R&B',
      url: 'https://open.spotify.com/playlist/pub',
      imageUrl: 'https://i.scdn.co/image/pub',
      trackCount: 12,
    },
    {
      id: 'items',
      name: 'Counted',
      description: '',
      url: 'https://open.spotify.com/playlist/items',
      imageUrl: 'https://i.scdn.co/image/items',
      trackCount: 8,
    },
    {
      id: '1wLtKUWZY7t2BXFz7XLa9P',
      name: 'B A N G E R S - ThePrimeagen',
      description: '',
      url: 'https://open.spotify.com/playlist/1wLtKUWZY7t2BXFz7XLa9P',
      imageUrl: 'https://i.scdn.co/image/1wLtKUWZY7t2BXFz7XLa9P',
      trackCount: 265,
    },
  ]);
});

test('uses the refresh-token grant when a refresh token is set', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), init });
    if (String(url) === 'https://accounts.spotify.com/api/token') {
      return new Response(JSON.stringify({ access_token: 'user-token' }), { status: 200 });
    }
    return new Response(JSON.stringify({
      items: [playlist('pub', 'Prime Rock')],
      next: null,
    }), { status: 200 });
  };

  const playlists = await loadPlaylists({
    clientId: 'client-id',
    clientSecret: 'client-secret',
    refreshToken: 'refresh-token',
    userId: '1265176482',
    fetchImpl,
  });

  assert.equal(calls.length, 2);
  assert.equal(String(calls[0].init.body), 'grant_type=refresh_token&refresh_token=refresh-token');
  assert.equal(calls[0].init.headers.Authorization, 'Basic ' + Buffer.from('client-id:client-secret').toString('base64'));
  assert.match(calls[1].url, /^https:\/\/api\.spotify\.com\/v1\/me\/playlists\?/);
  assert.equal(calls[1].init.headers.Authorization, 'Bearer user-token');
  assert.equal(playlists[0].name, 'Prime Rock');
});

test('falls back to client credentials when no refresh token is set', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), init });
    if (String(url).includes('/api/token')) {
      return new Response(JSON.stringify({ access_token: 'app-token' }), { status: 200 });
    }
    return new Response(JSON.stringify({ items: [playlist('pub', 'Prime Rock')], next: null }), { status: 200 });
  };

  await loadPlaylists({
    clientId: 'client-id',
    clientSecret: 'client-secret',
    refreshToken: '',
    userId: 'custom-user',
    fetchImpl,
  });

  assert.equal(String(calls[0].init.body), 'grant_type=client_credentials');
  assert.match(calls[1].url, /^https:\/\/api\.spotify\.com\/v1\/users\/custom-user\/playlists\?/);
  assert.equal(calls[1].init.headers.Authorization, 'Bearer app-token');
});

test('a 403 keeps the existing playlists file and does not fail the build', () => {
  const dir = mkdtempSync(join(tmpdir(), 'playlists-'));
  const file = join(dir, 'playlist-data.ts');
  const original = 'export const SPOTIFY_PLAYLISTS = ["kept"];\n';
  writeFileSync(file, original);

  const result = runWithMock(file, `
    globalThis.fetch = async (url) => {
      if (String(url).includes('/api/token')) {
        return new Response(JSON.stringify({ access_token: 'user-token' }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: { status: 403, message: 'Forbidden' } }), { status: 403 });
    };
  `);

  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stderr + result.stdout, /keeping the existing playlists file/);
  assert.equal(readFileSync(file, 'utf8'), original);
});

test('a 403 with no generated file writes the committed playlist snapshot', () => {
  const dir = mkdtempSync(join(tmpdir(), 'playlists-'));
  const file = join(dir, 'playlist-data.ts');

  const result = runWithMock(file, `
    globalThis.fetch = async (url) => {
      if (String(url).includes('/api/token')) {
        return new Response(JSON.stringify({ access_token: 'user-token' }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: { status: 403, message: 'Forbidden' } }), { status: 403 });
    };
  `);

  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stderr + result.stdout, /using the committed playlist snapshot/);
  const written = readFileSync(file, 'utf8');
  assert.match(written, /prime electronic shiznap/);
  assert.equal(written.includes('SPOTIFY_PLAYLISTS: SpotifyPlaylist[] = []'), false);
});

test('a network error keeps the existing playlists file and does not fail the build', () => {
  const dir = mkdtempSync(join(tmpdir(), 'playlists-'));
  const file = join(dir, 'playlist-data.ts');
  const original = 'export const SPOTIFY_PLAYLISTS = ["kept"];\n';
  writeFileSync(file, original);

  const result = runWithMock(file, `
    globalThis.fetch = async () => { throw new Error('offline'); };
  `);

  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stderr + result.stdout, /keeping the existing playlists file/);
  assert.equal(readFileSync(file, 'utf8'), original);
});
