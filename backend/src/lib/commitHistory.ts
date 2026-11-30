import { db } from '../prisma/db.js';
import { isBotAuthor } from './ingest.js';
import { readGitLog } from './gitLog.js';

export const COMMIT_PAGE_SIZE = 10;

export function parseCommitPage(value: unknown): number | null {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return null;
  const page = Number(value);
  return page > 0 && Number.isSafeInteger(page * COMMIT_PAGE_SIZE) ? page : null;
}

export async function indexedCommitPage(teamID: number, branchName: string | null, studentID: number | null, page: number) {
  const runtime = await db.runtime();
  const branch = branchName ?? '';
  const student = studentID ?? 0;
  const hashes: string[] = [];
  let total = 0;
  let mergeTotal = 0;
  for await (const row of runtime.query(db.raw.sql`
    WITH scoped AS (
      SELECT c."commitHash", c."dateTime", c."isMerge"
      FROM public."commit" c
      JOIN public.student s ON s."userID" = c."studentID"
      WHERE (${student}::int = 0 OR c."studentID" = ${student})
        AND (
          (${branch}::text = '' AND s."teamID" = ${teamID})
          OR EXISTS (
            SELECT 1 FROM public."commitBranch" b
            WHERE b."commitHash" = c."commitHash" AND b."teamID" = ${teamID} AND b."branchName" = ${branch}
          )
        )
    )
    SELECT COALESCE(p."commitHash", '') AS "commitHash", totals.*
    FROM (
      SELECT COUNT(*)::int AS total, (COUNT(*) FILTER (WHERE "isMerge" <> 0))::int AS "mergeTotal" FROM scoped
    ) totals
    LEFT JOIN (
      SELECT "commitHash", "dateTime" FROM scoped
      ORDER BY "dateTime" DESC, "commitHash"
      LIMIT ${COMMIT_PAGE_SIZE} OFFSET ${String((page - 1) * COMMIT_PAGE_SIZE)}::bigint
    ) p ON true
    ORDER BY p."dateTime" DESC, p."commitHash"
  `.returnsRow({ commitHash: 'pg/text@1', total: 'pg/int4@1', mergeTotal: 'pg/int4@1' }).build())) {
    if (row.commitHash) hashes.push(row.commitHash);
    total = row.total;
    mergeTotal = row.mergeTotal;
  }
  const commits = hashes.length ? await db.orm.public.Commit.where((commit) => commit.commitHash.in(hashes)).all() : [];
  const byHash = new Map(commits.map((commit) => [commit.commitHash, commit]));
  return { rows: hashes.flatMap((hash) => byHash.get(hash) ?? []), total, mergeTotal };
}

export function mirrorCommitPage(repoPath: string, tipHash: string, page: number, studentHashes?: ReadonlySet<string>) {
  const history = readGitLog(repoPath, undefined, [tipHash], 'metadata')
    .filter((commit) => !isBotAuthor(commit.author, commit.authorEmail) && (!studentHashes || studentHashes.has(commit.commitHash)));
  history.sort((a, b) => b.committedAtMs - a.committedAtMs || a.commitHash.localeCompare(b.commitHash));
  const offset = (page - 1) * COMMIT_PAGE_SIZE;
  const selected = history.slice(offset, offset + COMMIT_PAGE_SIZE);
  const changes = new Map(readGitLog(repoPath, undefined, selected.map((commit) => commit.commitHash), 'selected')
    .map((commit) => [commit.commitHash, commit.fileChanges]));
  return {
    rows: selected.map((commit) => ({ ...commit, fileChanges: changes.get(commit.commitHash) ?? [] })),
    total: history.length,
    mergeTotal: history.filter((commit) => commit.parentHashes.length > 1).length,
  };
}
