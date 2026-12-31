import { loadNowPlaying, SpotifyEnv } from '../now-playing';

export async function onRequestGet(context: { env: SpotifyEnv }): Promise<Response> {
  return loadNowPlaying(context.env);
}
