// shared/dotenv.ts: .env parsing that wins over the ambient environment.
//
// Node's --env-file never overrides a variable that is already set in the environment. A stale export from an
// earlier shell therefore silently beats .env, which is exactly how test-5's gateway kept serving the OLD
// Redeemer address after a redeploy: the shell had REDEEMER from before, `addr('REDEEMER')` read the stale one,
// and the spend reverted TargetNotWhitelisted against an address nobody meant to call.
import { existsSync, readFileSync } from 'node:fs';

/** Parse KEY=value lines: skips comments and blanks, strips matching quotes, drops trailing ` #` comments. */
export function parseEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split('\n')) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line.replace(/\r$/, ''));
    if (!m) continue;                       // comments, blank lines and stray words
    const [, key, raw] = m;
    let value = raw.trim();
    const quoted = (value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"));
    value = quoted ? value.slice(1, -1) : value.replace(/\s+#.*$/, '').trim();
    out[key] = value;
  }
  return out;
}

/**
 * Load `.env` into `env`, overriding what is already there. Empty values are skipped so a placeholder line
 * cannot blank a real setting. Returns how many variables were applied.
 */
export function loadEnvFile(path = '.env', env: NodeJS.ProcessEnv = process.env): number {
  const parsed = parseEnv(existsSync(path) ? readFileSync(path, 'utf8') : '');
  let applied = 0;
  for (const [k, v] of Object.entries(parsed)) if (v !== '') { env[k] = v; applied++; }
  return applied;
}
