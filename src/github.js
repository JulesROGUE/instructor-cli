import spawn from 'cross-spawn';
import { which } from './agents.js';
import { loadConfig } from './config.js';

const API = 'https://api.github.com';

/**
 * Finds a GitHub token, in order:
 *  1. GH_TOKEN / GITHUB_TOKEN environment variables
 *  2. the token saved by `instructor login`
 *  3. the GitHub CLI session (`gh auth token`)
 */
export function findToken({ env = process.env, config = loadConfig() ?? {}, ghToken = ghCliToken } = {}) {
  if (env.GH_TOKEN) return { token: env.GH_TOKEN, source: 'GH_TOKEN' };
  if (env.GITHUB_TOKEN) return { token: env.GITHUB_TOKEN, source: 'GITHUB_TOKEN' };
  if (config.github?.token) return { token: config.github.token, source: 'instructor login' };
  const token = ghToken();
  if (token) return { token, source: 'GitHub CLI (gh)' };
  return null;
}

/** Token of the GitHub CLI session, if `gh` is installed and logged in. */
export function ghCliToken() {
  if (!which('gh')) return null;
  const res = spawn.sync('gh', ['auth', 'token'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  return res.status === 0 ? res.stdout.trim() || null : null;
}

export async function api(token, method, route, body) {
  const res = await fetch(`${API}${route}`, {
    method,
    headers: {
      'User-Agent': 'instructor-cli',
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      Authorization: `Bearer ${token}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const hint =
      res.status === 401
        ? ' — invalid or expired token: run "instructor login"'
        : res.status === 403 || res.status === 404
          ? ' — the token may lack the "gist" permission'
          : '';
    throw new Error(`GitHub ${method} ${route} → HTTP ${res.status}${data.message ? ` (${data.message})` : ''}${hint}`);
  }
  return data;
}

/** Token or a clear error telling how to connect. */
export function requireToken() {
  const found = findToken();
  if (!found) throw new Error('not connected to GitHub. Run "instructor login" (or "gh auth login").');
  return found;
}
