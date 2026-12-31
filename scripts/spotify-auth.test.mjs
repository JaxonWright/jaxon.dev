import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REDIRECT_URI, SCOPE, authorizeUrl, browserLaunch } from './spotify-auth.mjs';

test('builds a Spotify authorize URL with the loopback redirect and currently-playing scope', () => {
  assert.equal(REDIRECT_URI, 'http://127.0.0.1:8888/callback');
  assert.equal(SCOPE, 'user-read-currently-playing user-read-playback-state playlist-read-private');
  const url = new URL(authorizeUrl('client-id', 'state-value'));
  assert.equal(url.origin + url.pathname, 'https://accounts.spotify.com/authorize');
  assert.equal(url.searchParams.get('client_id'), 'client-id');
  assert.equal(url.searchParams.get('response_type'), 'code');
  assert.equal(url.searchParams.get('redirect_uri'), REDIRECT_URI);
  assert.equal(url.searchParams.get('scope'), SCOPE);
  assert.equal(url.searchParams.get('state'), 'state-value');
  assert.equal(url.searchParams.get('redirect_uri').includes('localhost'), false);
});

test('opens the Windows browser with the authorize URL unchanged', () => {
  const url = authorizeUrl('client-id', 'state-value');
  assert.match(url, /redirect_uri=http%3A%2F%2F127\.0\.0\.1%3A8888%2Fcallback/);
  assert.equal(url.includes('&'), true);
  const launch = browserLaunch('win32', url);
  assert.equal(launch.command, 'rundll32');
  assert.deepEqual(launch.args, ['url.dll,FileProtocolHandler', url]);
  assert.equal(launch.args[1].includes('%%'), false);
  assert.equal(launch.args[1].includes('^&'), false);
});
