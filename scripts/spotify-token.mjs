/** Exchange Spotify app credentials for an access token. Never logs the token or secret. */

const TOKEN_URL = 'https://accounts.spotify.com/api/token';

function basicAuth(clientId, clientSecret) {
  return 'Basic ' + Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
}

/**
 * Refresh-token grant when a user refresh token is present, otherwise client credentials.
 * Returns the access token string. Throws an error with `status` when Spotify rejects the request.
 */
export async function spotifyAccessToken({ clientId, clientSecret, refreshToken, fetchImpl = fetch }) {
  const body = refreshToken
    ? new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken })
    : new URLSearchParams({ grant_type: 'client_credentials' });

  let response;
  try {
    response = await fetchImpl(TOKEN_URL, {
      method: 'POST',
      headers: {
        Authorization: basicAuth(clientId, clientSecret),
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body,
    });
  } catch (err) {
    const wrapped = new Error(`Spotify token request failed: ${err instanceof Error ? err.message : err}`);
    wrapped.cause = err;
    throw wrapped;
  }

  const payload = await response.json().catch(() => ({}));
  if (!response.ok || typeof payload.access_token !== 'string' || !payload.access_token) {
    const detail = payload.error_description || payload.error || `HTTP ${response.status}`;
    const error = new Error(`Failed to get Spotify token: ${detail}`);
    error.status = response.status;
    throw error;
  }
  return payload.access_token;
}
