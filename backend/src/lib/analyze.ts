import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { promisify } from 'node:util';
import { ingestRepo, type IngestResult } from './ingest.js';
import { readBranchTips } from './gitLog.js';
import { repositoryMirrorPath, REPOS_DIR } from './repositoryMirror.js';
import { assertPublicHost, parseRepoUrl, RepoUrlError } from './repoUrl.js';

export { RepoUrlError };

const run = promisify(execFile);
const CLONE_TIMEOUT_MS = 120_000;

export class AnalyzeError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

// https only, no stored credentials, never prompt. Private repos get a GitHub App installation token
// per call (see authEnv), never a stored credential.
const GIT_FLAGS = [
  '-c', 'protocol.allow=never',
  '-c', 'protocol.https.allow=always',
  '-c', 'credential.helper=',
];

// The token travels in git's environment config, so it is never in the URL, the argv or .git/config.
export function authEnv(token: string): Record<string, string> {
  const basic = Buffer.from(`x-access-token:${token}`).toString('base64');
  return {
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'http.https://github.com/.extraheader',
    GIT_CONFIG_VALUE_0: `Authorization: Basic ${basic}`,
  };
}

async function git(args: string[], token?: string): Promise<string> {
  try {
    const { stdout } = await run('git', [...GIT_FLAGS, ...args], {
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...(token ? authEnv(token) : {}) },
      encoding: 'utf8',
      timeout: CLONE_TIMEOUT_MS,
      killSignal: 'SIGKILL',
      maxBuffer: 1024 * 1024,
    });
    return stdout;
  } catch (err: any) {
    if (err.killed) {
      throw new AnalyzeError(504, 'Cloning took too long. Try a smaller repository.');
    }
    throw new AnalyzeError(
      422,
      token
        ? "Couldn't fetch that repository. Check that the GitHub App is installed on it."
        : "Couldn't clone that repository. Check the URL and that it is public."
    );
  }
}

type BranchTips = ReturnType<typeof readBranchTips>;
type AnalysisResult = IngestResult & { name: string; url: string };
const inFlight = new Map<string, Promise<AnalysisResult>>();

export function advertisedBranchTips(refs: string): BranchTips {
  return [...refs.matchAll(/^([0-9a-f]+)\trefs\/heads\/(.+)$/gm)]
    .map(([, tipHash, name]) => ({ name, tipHash }));
}

export function sameBranchTips(left: BranchTips, right: BranchTips) {
  const byName = new Map(left.map(({ name, tipHash }) => [name, tipHash]));
  return left.length === right.length && right.every(({ name, tipHash }) => byName.get(name) === tipHash);
}

// Pass an installation token to read a private repository the GitHub App can see.
export async function analyzeRepo(
  input: unknown,
  { token, snapshot }: { token?: string; snapshot?: { teamID: number; branches: BranchTips } } = {}
): Promise<AnalysisResult> {
  const url = parseRepoUrl(input);
  await assertPublicHost(url);

  const pending = inFlight.get(url.canonical);
  if (pending) {
    if (snapshot) return pending;
    throw new AnalyzeError(409, 'That repository is already being analyzed.');
  }

  const update = (async () => {
    mkdirSync(REPOS_DIR, { recursive: true });
    const dir = repositoryMirrorPath(url.canonical);

    if (existsSync(dir)) {
      const refs = await git(['ls-remote', '--symref', '--', url.cloneUrl, 'HEAD', ...(snapshot ? ['refs/heads/*'] : [])], token);
      if (!snapshot || !sameBranchTips(readBranchTips(dir), advertisedBranchTips(refs))) {
        await git(['--git-dir', dir, 'fetch', '--quiet', '--atomic', '--prune', url.cloneUrl, '+refs/heads/*:refs/heads/*'], token);
      }
      const defaultBranch = refs.match(/^ref: refs\/heads\/(.+)\tHEAD$/m)?.[1];
      if (defaultBranch) await git(['--git-dir', dir, 'symbolic-ref', 'HEAD', `refs/heads/${defaultBranch}`]);
    } else {
      try {
        await git(['clone', '--bare', '--quiet', '--', url.cloneUrl, dir], token);
      } catch (err) {
        rmSync(dir, { recursive: true, force: true });
        throw err;
      }
    }

    const branches = readBranchTips(dir);
    const result = snapshot && sameBranchTips(snapshot.branches, branches)
      ? { teamID: snapshot.teamID, parsed: 0, ingested: 0, alreadyPresent: 0 }
      : await ingestRepo({ path: dir, name: url.name, url: url.canonical, branches });
    return { ...result, name: url.name, url: url.canonical };
  })();
  inFlight.set(url.canonical, update);

  try {
    return await update;
  } finally {
    inFlight.delete(url.canonical);
  }
}
