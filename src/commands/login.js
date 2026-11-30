import * as p from '@clack/prompts';
import pc from 'picocolors';
import { bail, loadConfig, saveConfig } from '../config.js';
import { api, findToken } from '../github.js';
import { configFile, prettyPath } from '../paths.js';

const TOKEN_URL = 'https://github.com/settings/tokens/new?scopes=gist&description=instructor-cli';

export async function loginCommand(opts) {
  p.intro(pc.bgCyan(pc.black(' instructor login ')));

  const current = findToken();
  if (current && !opts.token) {
    const user = await api(current.token, 'GET', '/user').catch(() => null);
    if (user) {
      p.outro(`Already connected to GitHub as ${pc.cyan(user.login)} (via ${current.source}).`);
      return;
    }
    p.log.warn(`The token from ${current.source} doesn't work anymore.`);
  }

  let token = opts.token;
  if (!token) {
    p.note(
      `Create a token with the ${pc.cyan('gist')} scope:\n${pc.cyan(TOKEN_URL)}\n\n` +
        `${pc.dim('Tip: if you use the GitHub CLI, "gh auth login" works too — nothing to paste.')}`,
      'GitHub token',
    );
    token = bail(await p.password({ message: 'Paste the token', validate: (v) => (!v?.trim() ? 'Required' : undefined) })).trim();
  }

  const user = await api(token, 'GET', '/user');
  const config = loadConfig() ?? {};
  saveConfig({ ...config, github: { token, login: user.login } });
  p.outro(`Connected as ${pc.cyan(user.login)}. Token saved in ${pc.cyan(prettyPath(configFile()))}.`);
}

export function logoutCommand() {
  const config = loadConfig() ?? {};
  if (!config.github) {
    console.log('No token saved by "instructor login".');
  } else {
    delete config.github;
    saveConfig(config);
    console.log('✔ Token removed.');
  }
  const still = findToken();
  if (still) console.log(pc.dim(`Still connected through ${still.source}.`));
}
