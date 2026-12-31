import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REDIRECT_URI, SCOPE, authorizeUrl } from './spotify-auth.mjs';

test('builds a Spotify authorize URL with the loopback redirect and currently-playing scope', () => {
  assert.equal(REDIRECT_URI, 'http://127.0.0.1:8888/callback');
  assert.equal(SCOPE, 'user-read-currently-playing');
  const url = new URL(authorizeUrl('client-id', 'state-value'));
  assert.equal(url.origin + url.pathname, 'https://accounts.spotify.com/authorize');
  assert.equal(url.searchParams.get('client_id'), 'client-id');
  assert.equal(url.searchParams.get('response_type'), 'code');
  assert.equal(url.searchParams.get('redirect_uri'), REDIRECT_URI);
  assert.equal(url.searchParams.get('scope'), SCOPE);
  assert.equal(url.searchParams.get('state'), 'state-value');
  assert.equal(url.searchParams.get('redirect_uri').includes('localhost'), false);
});
