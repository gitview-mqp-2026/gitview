import { db } from '../prisma/db.js';
import { commitTagRows, commitTagsByHash, normalizeFileCategory, type FileCategory } from './fileLabels.js';
import { fileChangesForCommits } from './teamContribution.js';

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
const BATCH_SIZE = 500;

export async function lockTeamTags(tx: Transaction, teamID: number) {
  await tx.execute(db.raw.sql`
    SELECT "teamID" FROM public.repository WHERE "teamID" = ${teamID} FOR NO KEY UPDATE
  `.affectedCount().build());
}

export async function refreshTeamCommitTags(
  tx: Transaction,
  teamID: number,
  hashes: readonly string[],
  changes?: readonly { commitHash: string; filePath: string }[],
) {
  if (hashes.length === 0) return;

  const models = tx.orm.public;
  const fileLabels = await models.RepositoryFileLabel.where({ teamID }).all();
  const directoryLabels = await models.RepositoryDirectoryLabel.where({ teamID }).all();
  const fileChanges = changes ?? (fileLabels.length || directoryLabels.length ? await fileChangesForCommits(hashes, models) : []);
  const tagsByHash = commitTagsByHash(fileLabels, directoryLabels, fileChanges);
  const stored = await models.CommitTag.where((link) => link.commitHash.in([...hashes])).all();
  const categories = new Set([...tagsByHash.values()].flat());
  if (stored.length === 0 && categories.size === 0) return;

  const loadTagIds = async () => {
    const ids = new Map<FileCategory, number>();
    for (const tag of await models.Tag.orderBy((row) => row.tagID.asc()).all()) {
      const category = normalizeFileCategory(tag.categoryName);
      if (category && !ids.has(category)) ids.set(category, tag.tagID);
    }
    return ids;
  };
  let ids = await loadTagIds();
  if ([...categories].some((category) => !ids.has(category))) {
    // Categories are shared across teams and the existing schema has no uniqueness constraint for their names.
    await tx.execute(db.raw.sql`LOCK TABLE public.tag IN SHARE ROW EXCLUSIVE MODE`.affectedCount().build());
    ids = await loadTagIds();
    for (const category of categories) {
      if (!ids.has(category)) {
        const tag = await models.Tag.create({ categoryName: category });
        ids.set(category, tag.tagID);
      }
    }
  }

  const desired = commitTagRows(tagsByHash, ids);
  const key = (link: { commitHash: string; tagID: number }) => `${link.commitHash}:${link.tagID}`;
  const desiredKeys = new Set(desired.map(key));
  const existingKeys = new Set(stored.map(key));
  const removed = stored.filter((link) => !desiredKeys.has(key(link)));
  const added = desired.filter((link) => !existingKeys.has(key(link)));
  if (removed.length) {
    await tx.execute(db.raw.sql`
      DELETE FROM public."commitTag" AS stored
      USING jsonb_to_recordset(${JSON.stringify(removed)}::jsonb) AS link("commitHash" text, "tagID" int)
      WHERE stored."commitHash" = link."commitHash" AND stored."tagID" = link."tagID"
    `.affectedCount().build());
  }
  if (added.length) {
    await tx.execute(db.raw.sql`
      INSERT INTO public."commitTag" ("commitHash", "tagID")
      SELECT link."commitHash", link."tagID"
      FROM jsonb_to_recordset(${JSON.stringify(added)}::jsonb) AS link("commitHash" text, "tagID" int)
      ON CONFLICT DO NOTHING
    `.affectedCount().build());
  }
}

export async function refreshTagsForLabel(tx: Transaction, teamID: number, path: string, directory: boolean) {
  let after = '';
  // Recompute all categories on affected commits. A directory label change can expose another inherited label.
  while (true) {
    const hashes: string[] = [];
    for await (const row of tx.query(db.raw.sql`
      SELECT c."commitHash"
      FROM public."commit" c
      JOIN public.student s ON s."userID" = c."studentID"
      WHERE s."teamID" = ${teamID} AND c."commitHash" > ${after}
        AND EXISTS (
          SELECT 1 FROM public."fileChange" fc WHERE fc."commitHash" = c."commitHash"
            AND (CASE WHEN ${directory} THEN starts_with(fc."filePath", ${path + '/'}) ELSE fc."filePath" = ${path} END)
        )
      ORDER BY c."commitHash" LIMIT ${BATCH_SIZE}
    `.returnsRow({ commitHash: 'pg/text@1' }).build())) hashes.push(row.commitHash);
    await refreshTeamCommitTags(tx, teamID, hashes);
    if (hashes.length < BATCH_SIZE) break;
    after = hashes[hashes.length - 1];
  }
}

export async function refreshTransferredCommitTags(tx: Transaction, teamID: number, hashes: readonly string[]) {
  for (let start = 0; start < hashes.length; start += BATCH_SIZE) {
    await refreshTeamCommitTags(tx, teamID, hashes.slice(start, start + BATCH_SIZE));
  }
}

export async function backfillTeamCommitTags(teamID: number) {
  let after = '';
  let total = 0;
  while (true) {
    const batch = await db.transaction(async (tx) => {
      await lockTeamTags(tx, teamID);
      const students = await tx.orm.public.Student.where({ teamID }).select('userID').all();
      if (!students.length) return [];
      const studentIDs = students.map((student) => student.userID);
      const commits = await tx.orm.public.Commit.where((commit) => commit.studentID.in(studentIDs))
        .where((commit) => commit.commitHash.gt(after)).orderBy((commit) => commit.commitHash.asc())
        .select('commitHash').limit(BATCH_SIZE).all();
      const hashes = commits.map((commit) => commit.commitHash);
      await refreshTeamCommitTags(tx, teamID, hashes);
      return hashes;
    });
    total += batch.length;
    if (batch.length < BATCH_SIZE) return total;
    after = batch[batch.length - 1];
  }
}
