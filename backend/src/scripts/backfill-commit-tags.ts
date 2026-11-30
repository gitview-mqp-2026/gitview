import { db } from '../prisma/db.js';
import { backfillTeamCommitTags } from '../lib/commitTagStore.js';

try {
  const teams = await db.orm.public.Repository.select('teamID').all();
  for (const { teamID } of teams) {
    const count = await backfillTeamCommitTags(teamID);
    console.log(`Team ${teamID}: reconciled ${count} commits`);
  }
} finally {
  await db.close();
}
