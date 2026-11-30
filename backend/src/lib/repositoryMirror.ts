import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readBranchTips } from './gitLog.js';

const REPOS_DIR = fileURLToPath(new URL('../../.repos/', import.meta.url));

export function repositoryMirrorPath(canonicalUrl: string): string {
  const id = createHash('sha1').update(canonicalUrl).digest('hex').slice(0, 16);
  return join(REPOS_DIR, `${id}.git`);
}

export function readMirrorBranchTips(canonicalUrl: string) {
  const gitDir = repositoryMirrorPath(canonicalUrl);
  return existsSync(gitDir) ? readBranchTips(gitDir) : [];
}

export { REPOS_DIR };
