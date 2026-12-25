import { execFileSync } from 'node:child_process';
import pkg from '../../package.json' with { type: 'json' };

function commit(): string {
  // Render names the commit it deploys; elsewhere ask Git, which a downloaded copy may not have.
  if (process.env.RENDER_GIT_COMMIT) return process.env.RENDER_GIT_COMMIT;
  try { return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return ''; }
}
const sha = commit().slice(0, 7);
export const VERSION = sha ? `${pkg.version} (${sha})` : pkg.version;
