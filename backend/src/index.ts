import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { db } from './prisma/db.js';
import { AnalyzeError, RepoUrlError } from './lib/analyze.js';
import { commitTagsByHash, FILE_CATEGORIES, normalizeFileCategory, parseFileLabelInput, parseFilePath, parseTeamId, type FileCategory } from './lib/fileLabels.js';
import { indexedCommitPage, mirrorCommitPage, parseCommitPage } from './lib/commitHistory.js';
import { lockTeamTags, refreshTagsForLabel } from './lib/commitTagStore.js';
import { deleteStudent, editStudent, exportRosterCsv, importRosterCsv, mergeStudents } from './lib/roster.js';
import { directoryPaths, filePaths, readRepositoryDefaultBranch, readRepositoryTree, RepositoryTreeError } from './lib/repositoryTree.js';
import { countPullRequestsMerged, memberStats } from './lib/stats.js';
import { contributionDetail, contributionSummary, coverageDetail } from './lib/contribution.js';
import { courseContribution, fileChangesForCommits, teamContribution, teamLabelCoverage } from './lib/teamContribution.js';
import { parseCourseId, parseWeightsInput } from './lib/courseWeights.js';
import { getCourseWeights, resetCourseWeights, saveCourseWeights } from './lib/courseWeightsStore.js';
import { analyzeCourseRepo, CourseError, createCourse, ingestStatus, refreshTeamRepository, startCourseIngest, syncCourse } from './lib/courses.js';
import { GithubAppError, installUrl } from './lib/githubApp.js';
import { buildTeamAlerts, reconcileAlertRows } from './lib/alerts.js';
import { alertSettingsForCourse, DEFAULT_ALERT_SETTINGS, parseAlertSettings } from './lib/alertSettings.js';
import { readGitLog, type ParsedCommit } from './lib/gitLog.js';
import { isBotAuthor } from './lib/ingest.js';
import { readMirrorBranchTips, repositoryMirrorPath } from './lib/repositoryMirror.js';
import { assertAuthReady, authErrorHandler, instructorOnly, loadViewer, ownTeamOnly, requireLogin } from './lib/auth.js';
import { loadStudentView, StudentViewError } from './lib/studentView.js';

assertAuthReady();
const app = express();
app.use(cors());
app.use(express.json());

// every route needs a login (user is loaded from the Bearer token, or from x-dev-user in dev mode)
app.use(requireLogin(), loadViewer());

app.get('/me', (_req, res) => {
  res.json(res.locals.user);
});

// instructor-only: courses, roster, settings, all-repos list, adding repos, and editing labels
app.use(['/courses', '/github-app'], instructorOnly);
app.get('/repositories', instructorOnly);
app.post('/repositories/analyze', instructorOnly);
app.put(['/repositories/:teamId/file-labels', '/repositories/:teamId/directory-labels'], instructorOnly);
app.delete(['/repositories/:teamId/file-labels', '/repositories/:teamId/directory-labels'], instructorOnly);

// team data: students only see their own team
app.use('/repositories/:teamId', (req, res, next) => (req.params.teamId === 'analyze' ? next() : ownTeamOnly(req, res, next)));
app.use('/commits', (req, res, next) => {
  if (res.locals.user?.role === 'instructor') return next();
  // students can only see commits for their own team
  if (req.path === '/' && Number(req.query.teamId) !== res.locals.user?.teamID) {
    return res.status(403).json({ error: 'You can only see commits for your own team.' });
  }
  next();
});
// students can only open their own page
app.use('/students/:userId', (req, res, next) => {
  const user = res.locals.user;
  if (user?.role === 'instructor' || user?.userID === Number(req.params.userId)) return next();
  res.status(403).json({ error: 'You can only open your own page.' });
});

const COMMIT_CHUNK_SIZE = 5000;

// Activity across every branch in the repository, newest first.
async function commitsForTeam(teamID: number, tx?: Parameters<Parameters<typeof db.transaction>[0]>[0]) {
  const models = (tx ?? db).orm.public;
  const students = await models.Student.where({ teamID }).all();
  const studentIds = students.map((student) => student.userID);
  if (studentIds.length === 0) return { students, commits: [] };

  const runtime = tx ?? await db.runtime();
  const foreignHashes = new Set<string>();
  // Unindexed commits include legacy history and work from branches that were later deleted.
  for await (const row of runtime.query(db.raw.sql`
    SELECT c."commitHash"
    FROM public."commit" c
    JOIN public.student s ON s."userID" = c."studentID"
    WHERE s."teamID" = ${teamID}
      AND EXISTS (SELECT 1 FROM public."commitBranch" b WHERE b."commitHash" = c."commitHash")
      AND NOT EXISTS (
        SELECT 1 FROM public."commitBranch" b
        WHERE b."teamID" = ${teamID} AND b."commitHash" = c."commitHash"
      )
  `.returnsRow({ commitHash: 'pg/text@1' }).build())) foreignHashes.add(row.commitHash);
  const commits = await models.Commit
      .where((commit) => commit.studentID.in(studentIds))
      .orderBy((commit) => commit.dateTime.desc())
      .all();
  return { students, commits: commits.filter((commit) => !foreignHashes.has(commit.commitHash)) };
}

// Newest first, with a commit count and last-commit time for the Home widgets.
app.get('/repositories', async (req, res) => {
  try {
    const courseID = Number(req.query.courseId);
    const [repos, students, commits] = await Promise.all([
      req.query.courseId ? db.orm.public.Repository.where({ courseID }).all() : db.orm.public.Repository.all(),
      db.orm.public.Student.all(),
      db.orm.public.Commit.orderBy((c) => c.dateTime.desc()).all(),
    ]);
    const teamByStudent = new Map(students.map((s) => [s.userID, s.teamID]));
    const counts = new Map<number, { commitCount: number; lastCommitAt: unknown }>();
    for (const c of commits) {
      const team = teamByStudent.get(c.studentID);
      if (team === undefined) continue;
      const entry = counts.get(team) ?? { commitCount: 0, lastCommitAt: c.dateTime };
      entry.commitCount += 1;
      counts.set(team, entry);
    }
    res.json(
      repos
        .sort((a, b) => b.teamID - a.teamID)
        .map((r) => ({ ...r, commitCount: counts.get(r.teamID)?.commitCount ?? 0, lastCommitAt: counts.get(r.teamID)?.lastCommitAt ?? null }))
    );
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

// Clones a public repo, ingests its log, and saves it under the course that requested it.
app.post('/repositories/analyze', async (req, res) => {
  try {
    res.json(await analyzeCourseRepo(Number(req.body?.courseId), req.body?.url));
  } catch (err) {
    sendError(res, err);
  }
});

app.post('/repositories/:teamId/refresh', async (req, res) => {
  try {
    const teamID = parseTeamId(req.params.teamId);
    if (teamID === null) throw new CourseError(404, 'Repository not found.');
    res.json(await refreshTeamRepository(teamID));
  } catch (err) {
    sendError(res, err);
  }
});

// Comments and issues closed aren't in git history; they stay 0 until a source (e.g. the GitHub API) is wired in.
app.get('/repositories/:teamId/stats', async (req, res) => {
  try {
    const teamID = parseTeamId(req.params.teamId);
    if (teamID === null) {
      res.status(404).json({ error: 'Repository not found' });
      return;
    }
    const stats = await db.transaction(async (tx) => {
      // Lock before reading alert evidence so overlapping stats requests reconcile in order.
      await tx.execute(db.raw.sql`
        SELECT "teamID" FROM public.repository WHERE "teamID" = ${teamID} FOR NO KEY UPDATE
      `.affectedCount().build());
      const models = tx.orm.public;
      const repo = await models.Repository.where({ teamID }).first();
      if (!repo) return null;

      const { students, commits } = await commitsForTeam(teamID, tx);
      const studentIds = students.map((student) => student.userID);
      const [users, { contribution }, stored, course] = await Promise.all([
        studentIds.length === 0 ? [] : models.User.where((user) => user.userID.in(studentIds)).all(),
        teamContribution(teamID, repo.courseID ?? null, { members: students, commits }, models),
        studentIds.length === 0 ? [] : models.Alert.where((alert) => alert.studentID.in(studentIds))
          .orderBy((alert) => alert.alertID.desc()).all(),
        repo.courseID == null ? null : models.Course.where({ courseID: repo.courseID }).first(),
      ]);
      const usersById = new Map(users.map((user) => [user.userID, user]));
      const teamMembers = students
        .map((student) => {
          const user = usersById.get(student.userID);
          const name = user?.name?.trim() || null;
          const username = user?.username?.trim() || null;
          return {
            userID: student.userID,
            name,
            username,
            displayName: name ?? (username ? `@${username}` : `Student ${student.userID}`),
          };
        })
        .sort((a, b) => a.userID - b.userID);
      const alertSettings = course ? alertSettingsForCourse(course) : DEFAULT_ALERT_SETTINGS;
      const alerts = buildTeamAlerts(teamMembers, commits, { contribution, settings: alertSettings });
      const changes = reconcileAlertRows(stored, alerts, commits, alertSettings);
      for (const alertID of changes.archive) {
        await models.Alert.where({ alertID }).update({ alertStatus: 'archived' });
      }
      for (const { alertID, commitHash } of changes.update) {
        await models.Alert.where({ alertID }).update({ commitHash });
      }
      for (const alert of changes.create) {
        await models.Alert.create(alert);
      }

      return {
        teamID,
        courseID: repo.courseID ?? null,
        name: repo.name,
        url: repo.url,
        members: teamMembers.length,
        teamMembers,
        commits: commits.length,
        prsMerged: countPullRequestsMerged(commits.map((c) => c.commitSubject)),
        comments: 0,
        issuesClosed: 0,
        alertSettings,
        alerts,
        archivedAlerts: changes.archivedAlerts,
      };
    });
    if (!stats) {
      res.status(404).json({ error: 'Repository not found' });
      return;
    }
    res.json(stats);
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

// One row per team member with their own totals; merge commits are excluded from commit and line counts.
app.get('/repositories/:teamId/members', async (req, res) => {
  try {
    const teamID = parseTeamId(req.params.teamId);
    if (!teamID) {
      res.status(400).json({ error: 'Invalid repository id.' });
      return;
    }
    const repo = await db.orm.public.Repository.where({ teamID }).first();
    if (!repo) {
      res.status(404).json({ error: 'Repository not found' });
      return;
    }

    const { students, commits } = await commitsForTeam(teamID);
    const [users, { contribution, fileChanges }] = await Promise.all([
      db.orm.public.User.all(),
      teamContribution(teamID, repo.courseID ?? null, { members: students, commits }),
    ]);
    const usersById = new Map(users.map((u) => [u.userID, u]));
    const members = students.flatMap((s) => {
      const user = usersById.get(s.userID);
      return user ? [{ userID: user.userID, name: user.name, username: user.username, email: user.email }] : [];
    });
    res.json(
      memberStats({ members, commits, fileChanges })
        .map((member) => ({ ...member, contribution: contributionDetail(contribution.members.get(member.userID)) }))
        .sort((a, b) => b.commits - a.commits || a.name.localeCompare(b.name)),
    );
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Something went wrong loading team members.' });
  }
});

async function repositoryBranchTips({ teamID, url }: { teamID: number; url: string }) {
  const stored = await db.orm.public.RepositoryBranch.where({ teamID }).all();
  const indexed = stored.length > 0;
  return { indexed, tips: indexed ? stored : readMirrorBranchTips(url) };
}

async function selectedBranch(repo: Parameters<typeof repositoryBranchTips>[0], input: unknown) {
  if (input === undefined) return undefined;
  if (typeof input !== 'string' || !input) throw new RepositoryTreeError(400, 'Select a branch by name.');
  const { indexed, tips } = await repositoryBranchTips(repo);
  const tip = tips.find((branch) => branch.name === input);
  if (!tip) throw new RepositoryTreeError(404, 'Branch not found. Analyze the repository again to refresh its branches.');
  return { indexed, tip };
}

app.get('/repositories/:teamId/branches', async (req, res) => {
  try {
    const teamID = parseTeamId(req.params.teamId);
    if (teamID === null) throw new RepositoryTreeError(400, 'Invalid repository id.');
    const repo = await db.orm.public.Repository.where({ teamID }).first();
    if (!repo) throw new RepositoryTreeError(404, 'Repository not found.');

    const { indexed, tips } = await repositoryBranchTips(repo);
    const branches = tips.map((branch) => branch.name).sort((a, b) => a.localeCompare(b));
    const defaultBranch = branches.length > 0 ? await readRepositoryDefaultBranch(repo.url) : null;
    res.json({ indexed, branches, defaultBranch: branches.find((branch) => branch === defaultBranch) ?? branches[0] ?? null });
  } catch (err) {
    sendError(res, err);
  }
});

app.get('/repositories/:teamId/tree', async (req, res) => {
  try {
    const teamID = parseTeamId(req.params.teamId);
    if (!teamID) {
      res.status(400).json({ error: 'Invalid repository id.' });
      return;
    }

    const repo = await db.orm.public.Repository.where({ teamID }).first();
    if (!repo) {
      res.status(404).json({ error: 'Repository not found' });
      return;
    }

    const [tree, labels, directoryLabels] = await Promise.all([
      selectedBranch(repo, req.query.branch).then((branch) => readRepositoryTree(repo.url, branch?.tip)),
      db.orm.public.RepositoryFileLabel.where({ teamID }).all(),
      db.orm.public.RepositoryDirectoryLabel.where({ teamID }).all(),
    ]);
    const presentPaths = filePaths(tree.nodes);
    const presentDirectoryPaths = directoryPaths(tree.nodes);
    res.json({
      ...tree,
      categories: FILE_CATEGORIES,
      labels: labels.map((label) => ({
        path: label.path,
        category: normalizeFileCategory(label.category) ?? label.category,
        present: presentPaths.has(label.path),
      })),
      directoryLabels: directoryLabels.map((label) => ({
        path: label.path,
        category: normalizeFileCategory(label.category) ?? label.category,
        present: presentDirectoryPaths.has(label.path),
      })),
    });
  } catch (err) {
    if (err instanceof RepositoryTreeError) {
      res.status(err.status).json({ error: err.message });
    } else {
      console.error(err);
      res.status(500).json({ error: 'Something went wrong loading that repository tree.' });
    }
  }
});

// How much of the team's work is covered by a file or directory label, and the folders holding the most
// unlabeled work. Scores only count labeled files, so this tells an instructor what labeling would unlock.
app.get('/repositories/:teamId/label-coverage', async (req, res) => {
  try {
    const teamID = parseTeamId(req.params.teamId);
    if (!teamID) {
      res.status(400).json({ error: 'Invalid repository id.' });
      return;
    }
    if (!(await db.orm.public.Repository.where({ teamID }).first())) {
      res.status(404).json({ error: 'Repository not found' });
      return;
    }
    res.json(coverageDetail(await teamLabelCoverage(teamID)));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Something went wrong loading label coverage.' });
  }
});

app.put('/repositories/:teamId/file-labels', async (req, res) => {
  try {
    const teamID = parseTeamId(req.params.teamId);
    const input = parseFileLabelInput(req.body);
    if (!teamID || !input) {
      res.status(400).json({ error: 'Enter a valid file path and category.' });
      return;
    }

    const repo = await db.orm.public.Repository.where({ teamID }).first();
    if (!repo) {
      res.status(404).json({ error: 'Repository not found' });
      return;
    }

    const tree = await readRepositoryTree(repo.url, (await selectedBranch(repo, req.query.branch))?.tip);
    if (!filePaths(tree.nodes).has(input.path)) {
      res.status(404).json({ error: 'File not found on the selected branch.' });
      return;
    }

    await db.transaction(async (tx) => {
      await lockTeamTags(tx, teamID);
      await tx.orm.public.RepositoryFileLabel.upsert({
        create: { teamID, ...input },
        update: { category: input.category },
      });
      await refreshTagsForLabel(tx, teamID, input.path, false);
    });
    res.json({ ...input, present: true });
  } catch (err) {
    if (err instanceof RepositoryTreeError) {
      res.status(err.status).json({ error: err.message });
    } else {
      console.error(err);
      res.status(500).json({ error: 'Something went wrong saving that file label.' });
    }
  }
});

app.delete('/repositories/:teamId/file-labels', async (req, res) => {
  try {
    const teamID = parseTeamId(req.params.teamId);
    const path = parseFilePath(req.query.path);
    if (!teamID || !path) {
      res.status(400).json({ error: 'Enter a valid file path.' });
      return;
    }

    const repo = await db.orm.public.Repository.where({ teamID }).first();
    if (!repo) {
      res.status(404).json({ error: 'Repository not found' });
      return;
    }

    await db.transaction(async (tx) => {
      await lockTeamTags(tx, teamID);
      await tx.orm.public.RepositoryFileLabel.where({ teamID, path }).deleteAndCount();
      await refreshTagsForLabel(tx, teamID, path, false);
    });
    res.status(204).end();
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Something went wrong removing that file label.' });
  }
});

app.put('/repositories/:teamId/directory-labels', async (req, res) => {
  try {
    const teamID = parseTeamId(req.params.teamId);
    const input = parseFileLabelInput(req.body);
    if (!teamID || !input) {
      res.status(400).json({ error: 'Enter a valid directory path and category.' });
      return;
    }

    const repo = await db.orm.public.Repository.where({ teamID }).first();
    if (!repo) {
      res.status(404).json({ error: 'Repository not found' });
      return;
    }

    const tree = await readRepositoryTree(repo.url, (await selectedBranch(repo, req.query.branch))?.tip);
    if (!directoryPaths(tree.nodes).has(input.path)) {
      res.status(404).json({ error: 'Directory not found on the selected branch.' });
      return;
    }

    await db.transaction(async (tx) => {
      await lockTeamTags(tx, teamID);
      await tx.orm.public.RepositoryDirectoryLabel.upsert({
        create: { teamID, ...input },
        update: { category: input.category },
      });
      await refreshTagsForLabel(tx, teamID, input.path, true);
    });
    res.json({ ...input, present: true });
  } catch (err) {
    if (err instanceof RepositoryTreeError) {
      res.status(err.status).json({ error: err.message });
    } else {
      console.error(err);
      res.status(500).json({ error: 'Something went wrong saving that directory label.' });
    }
  }
});

app.delete('/repositories/:teamId/directory-labels', async (req, res) => {
  try {
    const teamID = parseTeamId(req.params.teamId);
    const path = parseFilePath(req.query.path);
    if (!teamID || !path) {
      res.status(400).json({ error: 'Enter a valid directory path.' });
      return;
    }

    const repo = await db.orm.public.Repository.where({ teamID }).first();
    if (!repo) {
      res.status(404).json({ error: 'Repository not found' });
      return;
    }

    await db.transaction(async (tx) => {
      await lockTeamTags(tx, teamID);
      await tx.orm.public.RepositoryDirectoryLabel.where({ teamID, path }).deleteAndCount();
      await refreshTagsForLabel(tx, teamID, path, true);
    });
    res.status(204).end();
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Something went wrong removing that directory label.' });
  }
});

async function commitsOnBranch(teamID: number, branchName: string) {
  const memberships = await db.orm.public.CommitBranch.where({ teamID, branchName }).select('commitHash').all();
  const commits: Awaited<ReturnType<typeof commitsForTeam>>['commits'] = [];
  for (let start = 0; start < memberships.length; start += COMMIT_CHUNK_SIZE) {
    const hashes = memberships.slice(start, start + COMMIT_CHUNK_SIZE).map((row) => row.commitHash);
    commits.push(...await db.orm.public.Commit.where((commit) => commit.commitHash.in(hashes)).all());
  }
  return commits.sort((a, b) =>
    b.dateTime.epochMilliseconds - a.dateTime.epochMilliseconds || a.commitHash.localeCompare(b.commitHash),
  );
}

function mirrorCommitRow(commit: ParsedCommit) {
  return {
    commitHash: commit.commitHash,
    commitSubject: commit.subject,
    commitBody: commit.body || null,
    dateTime: new Date(commit.committedAtMs).toISOString(),
    author: commit.author || null,
    committer: commit.committer || null,
    isMerge: Number(commit.parentHashes.length > 1),
    refs: commit.refs || null,
    studentID: null,
  };
}

async function tagsForHistory(teamID: number, hashes: string[], mirrorChanges?: { commitHash: string; filePath: string }[]) {
  if (!hashes.length) return new Map<string, FileCategory[]>();
  const [labels, directoryLabels, fileChanges] = await Promise.all([
    db.orm.public.RepositoryFileLabel.where({ teamID }).all(),
    db.orm.public.RepositoryDirectoryLabel.where({ teamID }).all(),
    mirrorChanges ?? fileChangesForCommits(hashes),
  ]);
  return commitTagsByHash(labels, directoryLabels, fileChanges);
}

// Optional teamId scopes the log. Branch ancestry and student filters are applied within that team.
app.get('/commits', async (req, res) => {
  try {
    if (!req.query.teamId) {
      if (req.query.page !== undefined) throw new RepositoryTreeError(400, 'Select a repository to page commits.');
      if (req.query.branch !== undefined) throw new RepositoryTreeError(400, 'Select a repository to load a branch.');
      res.json(await db.orm.public.Commit.orderBy((c) => c.dateTime.desc()).all());
      return;
    }

    const teamID = parseTeamId(req.query.teamId);
    if (teamID === null) throw new RepositoryTreeError(400, 'Invalid repository id.');
    const repo = req.query.branch === undefined ? null : await db.orm.public.Repository.where({ teamID }).first();
    if (!repo && req.query.branch !== undefined) throw new RepositoryTreeError(404, 'Repository not found.');
    const branch = repo ? await selectedBranch(repo, req.query.branch) : undefined;
    const studentID = req.query.studentId === undefined ? null : Number(req.query.studentId);
    if (req.query.page !== undefined) {
      const page = parseCommitPage(req.query.page);
      if (page === null) throw new RepositoryTreeError(400, 'Enter a positive page number.');
      if (req.query.studentId !== undefined && parseTeamId(req.query.studentId) === null) {
        throw new RepositoryTreeError(400, 'Enter a valid student ID.');
      }

      if (branch && !branch.indexed && repo) {
        const students = await db.orm.public.Student.where({ teamID }).select('userID').all();
        const studentIDs = students.map((student) => student.userID);
        const studentHashes = studentID === null ? undefined : new Set(
          studentIDs.includes(studentID)
            ? (await db.orm.public.Commit.where({ studentID }).select('commitHash').all()).map((commit) => commit.commitHash)
            : [],
        );
        const result = mirrorCommitPage(repositoryMirrorPath(repo.url), branch.tip.tipHash, page, studentHashes);
        const hashes = result.rows.map((commit) => commit.commitHash);
        const stored = hashes.length && studentIDs.length ? await db.orm.public.Commit
          .where((commit) => commit.commitHash.in(hashes)).where((commit) => commit.studentID.in(studentIDs)).all() : [];
        const storedByHash = new Map(stored.map((commit) => [commit.commitHash, commit]));
        const tags = await tagsForHistory(teamID, hashes, result.rows.flatMap((commit) =>
          commit.fileChanges.map(({ filePath }) => ({ commitHash: commit.commitHash, filePath })),
        ));
        res.json({
          ...result,
          rows: result.rows.map((commit) => ({
            ...(storedByHash.get(commit.commitHash) ?? mirrorCommitRow(commit)),
            tags: tags.get(commit.commitHash) ?? [],
          })),
        });
        return;
      }

      const result = await indexedCommitPage(teamID, branch?.tip.name ?? null, studentID, page);
      const tags = await tagsForHistory(teamID, result.rows.map((commit) => commit.commitHash));
      res.json({ ...result, rows: result.rows.map((commit) => ({ ...commit, tags: tags.get(commit.commitHash) ?? [] })) });
      return;
    }
    const indexedCommits = branch?.indexed ? await commitsOnBranch(teamID, branch.tip.name) : (await commitsForTeam(teamID)).commits;
    const mirrorHistory = branch && !branch.indexed && repo
      ? readGitLog(repositoryMirrorPath(repo.url), undefined, [branch.tip.tipHash])
        .filter((commit) => !isBotAuthor(commit.author, commit.authorEmail))
        .sort((a, b) => b.committedAtMs - a.committedAtMs || a.commitHash.localeCompare(b.commitHash))
      : null;
    const indexedByHash = new Map(mirrorHistory ? indexedCommits.map((commit) => [commit.commitHash, commit]) : []);
    const history = mirrorHistory
      ? mirrorHistory.map((commit) => indexedByHash.get(commit.commitHash) ?? mirrorCommitRow(commit))
      : indexedCommits;
    const commits = history.filter((commit) => studentID === null || commit.studentID === studentID);
    const commitHashes = commits.map((commit) => commit.commitHash);
    const tagsByHash = await tagsForHistory(teamID, commitHashes, mirrorHistory?.flatMap((commit) =>
      commit.fileChanges.map(({ filePath }) => ({ commitHash: commit.commitHash, filePath })),
    ));
    res.json(commits.map((commit) => ({ ...commit, tags: tagsByHash.get(commit.commitHash) ?? [] })));
  } catch (err) {
    sendError(res, err);
  }
});

app.get('/commits/:hash/files', async (req, res) => {
  try {
    res.json(await db.orm.public.FileChange.where({ commitHash: req.params.hash }).all());
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

// student view page, includes their stats and commits, plus team totals
app.get('/students/:userId', async (req, res) => {
  const userID = Number(req.params.userId);
  if (!Number.isInteger(userID) || userID <= 0) {
    res.status(400).json({ error: 'Invalid student id.' });
    return;
  }

  try {
    res.json(await loadStudentView(userID));
  } catch (err) {
    if (err instanceof StudentViewError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    console.error(err);
    res.status(500).json({ error: 'Cannot load the student page.' });
  }
});

// Maps the errors the course/GitHub code throws onto HTTP statuses; anything else is a 500.
function sendError(res: express.Response, err: unknown) {
  if (err instanceof CourseError || err instanceof GithubAppError || err instanceof AnalyzeError
    || err instanceof RepoUrlError || err instanceof RepositoryTreeError) {
    res.status('status' in err ? err.status : 400).json({ error: err.message });
    return;
  }
  console.error(err);
  res.status(500).json({ error: 'Something went wrong.' });
}

// Where an org owner installs the GitHub App; the Add Course form links here.
app.get('/github-app', (_req, res) => {
  res.json({ installUrl: installUrl() });
});

// Optional ?instructorId= narrows to one instructor's courses.
app.get('/courses', async (req, res) => {
  try {
    const instructorID = Number(req.query.instructorId);
    const [courses, repos] = await Promise.all([
      req.query.instructorId ? db.orm.public.Course.where({ instructorID }).all() : db.orm.public.Course.all(),
      db.orm.public.Repository.all(),
    ]);
    res.json(courses.map((c) => ({ ...c, repoCount: repos.filter((r) => r.courseID === c.courseID).length })));
  } catch (err) {
    sendError(res, err);
  }
});

app.post('/courses', async (req, res) => {
  try {
    res.status(201).json(await createCourse(req.body ?? {}));
  } catch (err) {
    sendError(res, err);
  }
});

// Links the org's repos (filtered by the course's name pattern) to the course.
app.post('/courses/:courseId/sync', async (req, res) => {
  try {
    res.json(await syncCourse(Number(req.params.courseId)));
  } catch (err) {
    sendError(res, err);
  }
});

// Starts a background ingest of every synced repo; poll the GET for progress.
app.post('/courses/:courseId/ingest', async (req, res) => {
  try {
    res.status(202).json(await startCourseIngest(Number(req.params.courseId)));
  } catch (err) {
    sendError(res, err);
  }
});

app.get('/courses/:courseId/ingest', (req, res) => {
  res.json(ingestStatus(Number(req.params.courseId)) ?? { status: 'idle' });
});

// returns all students assigned to repositories in a course
app.get('/courses/:courseId/roster', async (req, res) => {
  try {
    const courseID = Number(req.params.courseId);
    const course = await db.orm.public.Course.where({ courseID }).first();

    if (!course) {
      res.status(404).json({ error: 'Course not found' });
      return;
    }

    const repositories = await db.orm.public.Repository.where({ courseID }).all();
    const teamIDs = new Set(repositories.map((repo) => repo.teamID));
    const teamNamesById = new Map(
      repositories.map((repo) => [repo.teamID, repo.name])
    );

    const [students, users, contribution] = await Promise.all([
      db.orm.public.Student.all(),
      db.orm.public.User.all(),
      courseContribution(courseID),
    ]);

    const usersById = new Map(users.map((user) => [user.userID, user]));

    const rosterMap = new Map();

    students
      .filter((student) => teamIDs.has(student.teamID))
      .forEach((student) => {
        const user = usersById.get(student.userID);

        if (!rosterMap.has(student.userID)) {
          rosterMap.set(student.userID, {
            ...student,
            // makes sure name is not just the GitHub username
            name:
              user?.name && user.name.trim().toLowerCase() !== (user.username ?? '').toLowerCase()
                ? user.name
                : null,
            email: user?.email ?? null,
            username: user?.username ?? null,
            teamID: student.teamID,
            teamName: teamNamesById.get(student.teamID) ?? null,
            role: 'Student',
            contribution: contributionSummary(contribution.get(student.teamID)?.members.get(student.userID)),
          });
        }
      });

    const roster = Array.from(rosterMap.values())
      .sort((a, b) => (a.name ?? '').localeCompare(b.name ?? ''));

    res.json(roster);
  } catch (err) {
    sendError(res, err);
  }
});

// downloads the roster as a CSV (one row per student)
app.get('/courses/:courseId/roster/export', async (req, res) => {
  try {
    const courseID = Number(req.params.courseId);
    if (!(await db.orm.public.Course.where({ courseID }).first())) {
      res.status(404).json({ error: 'Course not found' });
      return;
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="roster-course-${courseID}.csv"`);
    res.send(await exportRosterCsv(courseID));
      } catch (err) {
    sendError(res, err);
  }
});

// applies imported roster CSV by updating existing students and adding new ones
app.post('/courses/:courseId/roster/import', async (req, res) => {
  try {
    const courseID = Number(req.params.courseId);
    if (!(await db.orm.public.Course.where({ courseID }).first())) {
      res.status(404).json({ error: 'Course not found' });
      return;
    }
    res.json(await importRosterCsv(courseID, req.body?.csv));
      } catch (err) {
    sendError(res, err);
  }
});

// edits a student's name, GitHub username or email
app.patch('/courses/:courseId/roster/:userId', async (req, res) => {
  try {
    await editStudent(Number(req.params.courseId), Number(req.params.userId), req.body ?? {});
    res.json({ ok: true });
  } catch (err) {
    sendError(res, err);
  }
});

// removes a student from the course
app.delete('/courses/:courseId/roster/:userId', async (req, res) => {
  try {
    await deleteStudent(Number(req.params.courseId), Number(req.params.userId));
    res.json({ ok: true });
  } catch (err) {
    sendError(res, err);
  }
});

// merges one student into another
app.post('/courses/:courseId/roster/merge', async (req, res) => {
  try {
    const { keepUserID, mergeUserID } = req.body ?? {};
    await mergeStudents(Number(req.params.courseId), Number(keepUserID), Number(mergeUserID));
    res.json({ ok: true });
      } catch (err) {
    sendError(res, err);
  }
});

// The contribution weights in effect for a course: the instructor's, or the defaults while it has never been
// customized. Like the other routes, these do not check who is calling yet.
app.get('/courses/:courseId/contribution-weights', async (req, res) => {
  try {
    const courseID = parseCourseId(req.params.courseId);
    if (!courseID) {
      res.status(400).json({ error: 'Invalid course id.' });
      return;
    }
    res.json(await getCourseWeights(courseID));
  } catch (err) {
    sendError(res, err);
  }
});

// Replaces the course's weights. All categories are required, each a whole percent, totaling exactly 100.
app.put('/courses/:courseId/contribution-weights', async (req, res) => {
  try {
    const courseID = parseCourseId(req.params.courseId);
    if (!courseID) {
      res.status(400).json({ error: 'Invalid course id.' });
      return;
    }
    const parsed = parseWeightsInput(req.body);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error });
      return;
    }
    res.json(await saveCourseWeights(courseID, parsed.weights));
  } catch (err) {
    sendError(res, err);
  }
});

// Back to the defaults.
app.delete('/courses/:courseId/contribution-weights', async (req, res) => {
  try {
    const courseID = parseCourseId(req.params.courseId);
    if (!courseID) {
      res.status(400).json({ error: 'Invalid course id.' });
      return;
    }
    res.json(await resetCourseWeights(courseID));
  } catch (err) {
    sendError(res, err);
  }
});

app.put('/courses/:courseId/alert-settings', async (req, res) => {
  try {
    const courseID = parseCourseId(req.params.courseId);
    if (!courseID) throw new CourseError(400, 'Invalid course id.');
    const parsed = parseAlertSettings(req.body);
    if ('error' in parsed) throw new CourseError(400, parsed.error);

    const course = db.orm.public.Course.where({ courseID });
    if (!(await course.first())) throw new CourseError(404, 'Course not found');
    await course.update({ ...parsed.settings, deadlineDate: null });
    res.sendStatus(204);
  } catch (err) {
    sendError(res, err);
  }
});

app.use(authErrorHandler);

const PORT = process.env.PORT ?? 3001;
app.listen(PORT, () => console.log(`API running on :${PORT}`));
