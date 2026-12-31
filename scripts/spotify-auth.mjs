#!/usr/bin/env node

/**
 * One-time helper: authorize the existing Spotify app and print a refresh token
 * for the now-playing Pages Function. Register this exact redirect URI first:
 *   http://127.0.0.1:8888/callback
 * Spotify rejects `localhost`; the loopback IP is required.
 */

import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const REDIRECT_URI = 'http://127.0.0.1:8888/callback';
export const SCOPE = 'user-read-currently-playing user-read-playback-state playlist-read-private';
const PORT = 8888;
const AUTH_TIMEOUT_MS = 5 * 60 * 1000;

export function authorizeUrl(clientId, state) {
  const url = new URL('https://accounts.spotify.com/authorize');
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('redirect_uri', REDIRECT_URI);
  url.searchParams.set('scope', SCOPE);
  url.searchParams.set('state', state);
  return url.href;
}

function loadDotEnv() {
  const envPath = resolve(import.meta.dirname, '..', '.env');
  if (!existsSync(envPath)) return;
  for (const line of readFileSync(envPath, 'utf-8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq > 0 && process.env[trimmed.slice(0, eq).trim()] === undefined) {
      process.env[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
    }
  }
}

/** Escape cmd metacharacters so `start` keeps the authorize URL's query string intact. */
export function windowsStartArgument(url) {
  // Percent signs first: cmd treats `%name%` as a variable, and the authorize URL is percent-encoded.
  return url.replace(/%/g, '%%').replace(/[&^|<>]/g, '^$&');
}

function openBrowser(url) {
  const command = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
  const args = process.platform === 'win32'
    ? ['/d', '/s', '/c', 'start', '""', windowsStartArgument(url)]
    : [url];
  try {
    const child = spawn(command, args, {
      stdio: 'ignore',
      detached: true,
      windowsVerbatimArguments: process.platform === 'win32',
    });
    child.on('error', () => {});
    child.unref();
  } catch {
    // The printed URL is enough when no browser opener is available.
  }
}

function page(title, body) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body><p>${body}</p></body></html>`;
}

async function exchangeCode(clientId, clientSecret, code) {
  const response = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + Buffer.from(`${clientId}:${clientSecret}`).toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT_URI,
    }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || typeof payload.refresh_token !== 'string' || !payload.refresh_token) {
    const detail = payload.error_description || payload.error || `HTTP ${response.status}`;
    throw new Error(`Spotify token exchange failed: ${detail}`);
  }
  return payload.refresh_token;
}

function waitForCallback(expectedState) {
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url || '/', REDIRECT_URI);
      if (url.pathname !== '/callback') {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }

      const error = url.searchParams.get('error');
      const code = url.searchParams.get('code');
      const state = url.searchParams.get('state');
      const finish = (status, title, body, result) => {
        res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(page(title, body), () => {
          server.close();
          if (result instanceof Error) reject(result);
          else resolve(result);
        });
      };

      if (state !== expectedState) {
        finish(400, 'Spotify authorization failed', 'State mismatch. You can close this tab.', new Error('Spotify authorization state mismatch'));
        return;
      }
      if (error) {
        finish(400, 'Spotify authorization failed', 'Authorization was not granted. You can close this tab.', new Error(`Spotify authorization failed: ${error}`));
        return;
      }
      if (!code) {
        finish(400, 'Spotify authorization failed', 'No authorization code was returned. You can close this tab.', new Error('Spotify authorization returned no code'));
        return;
      }
      finish(200, 'Spotify authorization complete', 'Authorization complete. You can close this tab and return to the terminal.', code);
    });

    const timer = setTimeout(() => {
      server.close();
      reject(new Error('Timed out waiting for Spotify to redirect back to the local callback.'));
    }, AUTH_TIMEOUT_MS);

    server.on('error', err => {
      clearTimeout(timer);
      reject(err);
    });
    server.on('close', () => clearTimeout(timer));
    server.listen(PORT, '127.0.0.1');
  });
}

async function main() {
  loadDotEnv();
  const clientId = process.env.SPOTIFY_CLIENT_ID?.trim();
  const clientSecret = process.env.SPOTIFY_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    console.error('Set SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET in the environment or a .env file.');
    process.exit(1);
  }

  const state = randomBytes(16).toString('hex');
  const url = authorizeUrl(clientId, state);
  console.log('Add this redirect URI to the existing Spotify app if it is not already registered:');
  console.log(`  ${REDIRECT_URI}`);
  console.log('Open this URL and approve access:');
  console.log(`  ${url}`);
  openBrowser(url);

  const code = await waitForCallback(state);
  const refreshToken = await exchangeCode(clientId, clientSecret, code);
  console.log('\nRefresh token (store this as the encrypted Pages secret SPOTIFY_REFRESH_TOKEN):');
  console.log(refreshToken);
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  main().catch(err => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
