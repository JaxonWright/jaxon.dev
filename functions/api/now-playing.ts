import { LastfmEnv, loadNowPlaying } from '../now-playing';

export async function onRequestGet(context: { env: LastfmEnv }): Promise<Response> {
  return loadNowPlaying(context.env);
}
