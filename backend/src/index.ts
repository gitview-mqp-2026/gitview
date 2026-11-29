import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { db } from './prisma/db.js';
import { AnalyzeError, RepoUrlError } from './lib/analyze.js';
import { commitTagRows, commitTagsByHash, FILE_CATEGORIES, normalizeFileCategory, parseFileLabelInput, parseFilePath, parseTeamId, type FileCategory } from './lib/fileLabels.js';
import { deleteStudent, editStudent, exportRosterCsv, importRosterCsv, mergeStudents } from './lib/roster.js';
import { directoryPaths, filePaths, readRepositoryTree, RepositoryTreeError } from './lib/repositoryTree.js';
import { countPullRequestsMerged, memberStats } from './lib/stats.js';
import { contributionDetail, contributionSummary, coverageDetail } from './lib/contribution.js';
import { courseContribution, teamContribution, teamLabelCoverage } from './lib/teamContribution.js';
import { parseCourseId, parseWeightsInput } from './lib/courseWeights.js';
import { getCourseWeights, resetCourseWeights, saveCourseWeights } from './lib/courseWeightsStore.js';
import { analyzeCourseRepo, CourseError, createCourse, ingestStatus, startCourseIngest, syncCourse } from './lib/courses.js';
import { GithubAppError, installUrl, installationToken, listOrganizationMembers } from './lib/githubApp.js';
import { activeAlertRows, buildTeamAlerts, type TeamAlert } from './lib/alerts.js';

const app = express();
app.use(cors());
app.use(express.json());

// Commits written by a team's students, newest first.
async function commitsForTeam(teamID: number) {
  const students = await db.orm.public.Student.where({ teamID }).all();
  const studentIds = students.map((student) => student.userID);
  const commits = studentIds.length === 0
    ? []
    : await db.orm.public.Commit
      .where((commit) => commit.studentID.in(studentIds))
      .orderBy((commit) => commit.dateTime.desc())
      .all();
  return { students, commits };
}

async function replaceStoredAlerts(studentIds: number[], alerts: readonly TeamAlert[]) {
  if (studentIds.length === 0) return;

  await db.transaction(async (tx) => {
    const stored = await tx.orm.public.Alert.where((alert) => alert.studentID.in(studentIds)).all();
    for (const alert of stored) {
      if (alert.alertType === 'inactivity' || alert.alertType === 'deadline') {
        await tx.orm.public.Alert.where({ alertID: alert.alertID }).delete();
      }
    }
    for (const alert of activeAlertRows(alerts)) {
      await tx.orm.public.Alert.create(alert);
    }
  });
}

async function replaceStoredCommitTags(
  commitHashes: string[],
  tagsByHash: ReturnType<typeof commitTagsByHash>,
) {
  if (commitHashes.length === 0) return;

  await db.transaction(async (tx) => {
    const storedLinks = await tx.orm.public.CommitTag
      .where((link) => link.commitHash.in(commitHashes))
      .all();
    for (const link of storedLinks) {
      await tx.orm.public.CommitTag.where({ commitHash: link.commitHash, tagID: link.tagID }).delete();
    }

    const tagIdByCategory = new Map<FileCategory, number>();
    for (const tag of await tx.orm.public.Tag.all()) {
      const category = normalizeFileCategory(tag.categoryName);
      if (category) tagIdByCategory.set(category, tag.tagID);
    }
    for (const category of new Set([...tagsByHash.values()].flat())) {
      if (!tagIdByCategory.has(category)) {
        const tag = await tx.orm.public.Tag.create({ categoryName: category });
        tagIdByCategory.set(category, tag.tagID);
      }
    }
    for (const link of commitTagRows(tagsByHash, tagIdByCategory)) {
      await tx.orm.public.CommitTag.upsert({ create: link, update: link });
    }
  });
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

// Comments and issues closed aren't in git history; they stay 0 until a source (e.g. the GitHub API) is wired in.
app.get('/repositories/:teamId/stats', async (req, res) => {
  try {
    const teamID = Number(req.params.teamId);
    const repo = Number.isInteger(teamID) ? await db.orm.public.Repository.where({ teamID }).first() : null;
    if (!repo) {
      res.status(404).json({ error: 'Repository not found' });
      return;
    }
    const { students, commits } = await commitsForTeam(teamID);
    const studentIds = students.map((student) => student.userID);
    const users = studentIds.length === 0
      ? []
      : await db.orm.public.User.where((user) => user.userID.in(studentIds)).all();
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
    const alerts = buildTeamAlerts(teamMembers, commits);
    // Alerts change with time, so refresh their materialized rows whenever team stats are read.
    await replaceStoredAlerts(studentIds, alerts);
    res.json({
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
      alerts,
    });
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
    if (!(await db.orm.public.Repository.where({ teamID }).first())) {
      res.status(404).json({ error: 'Repository not found' });
      return;
    }

    const { students, commits } = await commitsForTeam(teamID);
    const [users, fileChanges, contribution] = await Promise.all([
      db.orm.public.User.all(),
      commits.length === 0
        ? Promise.resolve([])
        : db.orm.public.FileChange.where((change) => change.commitHash.in(commits.map((c) => c.commitHash))).all(),
      teamContribution(teamID),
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
      readRepositoryTree(repo.url),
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

    const tree = await readRepositoryTree(repo.url);
    if (!filePaths(tree.nodes).has(input.path)) {
      res.status(404).json({ error: 'File not found on the repository default branch.' });
      return;
    }

    await db.orm.public.RepositoryFileLabel.upsert({
      create: { teamID, ...input },
      update: { category: input.category },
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

    const labels = db.orm.public.RepositoryFileLabel.where({ teamID, path });
    if (await labels.first()) await labels.delete();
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

    const tree = await readRepositoryTree(repo.url);
    if (!directoryPaths(tree.nodes).has(input.path)) {
      res.status(404).json({ error: 'Directory not found on the repository default branch.' });
      return;
    }

    await db.orm.public.RepositoryDirectoryLabel.upsert({
      create: { teamID, ...input },
      update: { category: input.category },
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

    const labels = db.orm.public.RepositoryDirectoryLabel.where({ teamID, path });
    if (await labels.first()) await labels.delete();
    res.status(204).end();
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Something went wrong removing that directory label.' });
  }
});

// Optional ?teamId= narrows to commits written by that team's students; ?studentId= (with teamId) to one student.
app.get('/commits', async (req, res) => {
  try {
    if (!req.query.teamId) {
      res.json(await db.orm.public.Commit.orderBy((c) => c.dateTime.desc()).all());
      return;
    }

    const teamID = Number(req.query.teamId);
    const studentID = req.query.studentId === undefined ? null : Number(req.query.studentId);
    const commits = (await commitsForTeam(teamID)).commits.filter((c) => studentID === null || c.studentID === studentID);
    const commitHashes = new Set(commits.map((commit) => commit.commitHash));
    const [labels, directoryLabels, fileChanges] = await Promise.all([
      db.orm.public.RepositoryFileLabel.where({ teamID }).all(),
      db.orm.public.RepositoryDirectoryLabel.where({ teamID }).all(),
      commitHashes.size === 0
        ? Promise.resolve([])
        : db.orm.public.FileChange.where((change) => change.commitHash.in([...commitHashes])).all(),
    ]);
    const tagsByHash = commitTagsByHash(labels, directoryLabels, fileChanges);
    await replaceStoredCommitTags([...commitHashes], tagsByHash);
    res.json(commits.map((commit) => ({ ...commit, tags: tagsByHash.get(commit.commitHash) ?? [] })));
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

app.get('/commits/:hash/files', async (req, res) => {
  try {
    res.json(await db.orm.public.FileChange.where({ commitHash: req.params.hash }).all());
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

// Maps the errors the course/GitHub code throws onto HTTP statuses; anything else is a 500.
function sendError(res: express.Response, err: unknown) {
  if (err instanceof CourseError || err instanceof GithubAppError || err instanceof AnalyzeError || err instanceof RepoUrlError) {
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

// retrieves all members of a GitHub organization connected to a course
app.get('/courses/:courseId/github-members', async (req, res) => {
  try {
    const courseID = Number(req.params.courseId);
    const course = await db.orm.public.Course.where({ courseID }).first();

    if (!course) {
      res.status(404).json({ error: 'Course not found' });
      return;
    }

    if (!course.githubOrg || !course.installationId) {
      res.status(400).json({ error: 'Course is not connected to a GitHub organization.' });
      return;
    }

    const token = await installationToken(course.installationId);
    const members = await listOrganizationMembers(course.githubOrg, token);

    console.log('GitHub roster debug:', {
      organization: course.githubOrg,
      installationId: course.installationId,
      memberCount: members.length,
      members,
    });

    res.json(members);
  } catch (err) {
    sendError(res, err);
  }
});

const PORT = process.env.PORT ?? 3001;
app.listen(PORT, () => console.log(`API running on :${PORT}`));
