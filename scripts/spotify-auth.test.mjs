import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REDIRECT_URI, SCOPE, authorizeUrl, windowsStartArgument } from './spotify-auth.mjs';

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

test('escapes authorize URL ampersands before Windows start opens the browser', () => {
  const url = authorizeUrl('client-id', 'state-value');
  const escaped = windowsStartArgument(url);
  assert.equal(escaped.replace(/\^&/g, '').includes('&'), false);
  assert.match(escaped, /\^&response_type=code/);
  assert.match(escaped, /\^&redirect_uri=/);
  assert.match(escaped, /\^&scope=/);
  assert.match(escaped, /\^&state=state-value/);
});

test('doubles percent signs so Windows cmd does not expand the authorize URL', () => {
  const url = authorizeUrl('client-id', 'state-value');
  assert.match(url, /redirect_uri=http%3A%2F%2F127\.0\.0\.1%3A8888%2Fcallback/);
  const escaped = windowsStartArgument(url);
  assert.equal(escaped.replace(/%%/g, '').includes('%'), false);
  assert.match(escaped, /redirect_uri=http%%3A%%2F%%2F127\.0\.0\.1%%3A8888%%2Fcallback/);
});
