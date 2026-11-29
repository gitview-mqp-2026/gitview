import { db } from '../prisma/db.js';
import { buildTeamAlerts } from './alerts.js';
import { contributionDetail, type MemberContribution } from './contribution.js';
import { commitTagsByHash, type FileCategory } from './fileLabels.js';
import { countPullRequestsMerged, memberStats } from './stats.js';
import { teamContribution } from './teamContribution.js';

interface CommitRow {
  commitHash: string;
  studentID: number;
  isMerge: number;
  commitSubject: string;
  dateTime: { epochMilliseconds: number };
}

export interface StudentViewInput<C extends CommitRow> {
  student: { userID: number; name: string | null; username: string | null; email: string };
  course: { courseID: number; courseName: string; courseTerm: string } | null;
  repository: { teamID: number; name: string; url: string };
  memberCount: number;
  // commits for the team to compute team totals
  teamCommits: readonly C[];
  fileChanges: readonly { commitHash: string; additions: number; deletions: number }[];
  contribution: MemberContribution | undefined;
  tagsByHash: ReadonlyMap<string, FileCategory[]>;
  feedback: readonly { feedbackID: number; comment: string; commitHash: string; authorName: string | null }[];
  nowMs?: number;
}

// builds the student view response from the database data passed to it, without any database access
export function buildStudentView<C extends CommitRow>(input: StudentViewInput<C>) {
  const { student, teamCommits, nowMs } = input;
  const own = teamCommits.filter((commit) => commit.studentID === student.userID);
  const ownHashes = new Set(own.map((commit) => commit.commitHash));
  const subjectByHash = new Map(own.map((commit) => [commit.commitHash, commit.commitSubject]));

  // filters the team commits to just the student's own commits, and then calls memberStats with that data
  const [me] = memberStats({
    members: [student],
    commits: own,
    fileChanges: input.fileChanges.filter((change) => ownHashes.has(change.commitHash)),
  });

  // compute the team totals for commits and last commit date
  const teamAuthored = teamCommits.filter((commit) => !commit.isMerge);
  const teamLastCommitAt = teamCommits.reduce<number | null>(
    (latest, commit) => (latest === null || commit.dateTime.epochMilliseconds > latest ? commit.dateTime.epochMilliseconds : latest),
    null,
  );

  // build the response object with the student, course, team, and commit data
  return {
    student: { userID: student.userID, name: me!.name, username: student.username, email: student.email },
    course: input.course,
    team: {
      teamID: input.repository.teamID,
      name: input.repository.name,
      url: input.repository.url,
      members: input.memberCount,
      commits: teamAuthored.length,
      prsMerged: countPullRequestsMerged(teamCommits.map((commit) => commit.commitSubject)),
      lastCommitAt: teamLastCommitAt === null ? null : new Date(teamLastCommitAt).toISOString(),
    },
    me: {
      commits: me!.commits,
      prsMerged: me!.prsMerged,
      additions: me!.additions,
      deletions: me!.deletions,
      lastCommitAt: me!.lastCommitAt,
      contribution: contributionDetail(input.contribution),
    },
    commits: own.map((commit) => ({ ...commit, tags: input.tagsByHash.get(commit.commitHash) ?? [] })),
    alerts: buildTeamAlerts([{ userID: student.userID, displayName: 'You' }], own, nowMs).map((alert) => ({
      type: alert.type,
      message: alert.message,
    })),
    feedback: input.feedback
      .filter((item) => ownHashes.has(item.commitHash))
      .map((item) => ({
        feedbackID: item.feedbackID,
        comment: item.comment,
        commitHash: item.commitHash,
        commitSubject: subjectByHash.get(item.commitHash) ?? '',
        author: item.authorName,
      })),
  };
}

export class StudentViewError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

// loads the student view data for a given userID from the database, throws a StudentViewError if not found
export async function loadStudentView(userID: number) {
  const [user, student] = await Promise.all([
    db.orm.public.User.where({ userID }).first(),
    db.orm.public.Student.where({ userID }).first(),
  ]);

  if (!user || !student) {
    throw new StudentViewError('You are not on a team yet.', 404);
  }

  const teamID = student.teamID;
  const [repository, teammates] = await Promise.all([
    db.orm.public.Repository.where({ teamID }).first(),
    db.orm.public.Student.where({ teamID }).all(),
  ]);

  if (!repository) {
    throw new StudentViewError('Your team has no repository yet.', 404);
  }

  // loads the commits for the team, and then filters to just the student's own commits
  const teammateIds = teammates.map((mate) => mate.userID);
  const commits = await db.orm.public.Commit.where((commit) => commit.studentID.in(teammateIds)).orderBy((commit) => commit.dateTime.desc()).all();
  const hashes = commits.map((commit) => commit.commitHash);

  const [course, fileChanges, fileLabels, directoryLabels, contribution, feedback] = await Promise.all([
    repository.courseID ? db.orm.public.Course.where({ courseID: repository.courseID }).first() : Promise.resolve(null),
    hashes.length === 0 ? Promise.resolve([]) : db.orm.public.FileChange.where((change) => change.commitHash.in(hashes)).all(),
    db.orm.public.RepositoryFileLabel.where({ teamID }).all(),
    db.orm.public.RepositoryDirectoryLabel.where({ teamID }).all(),
    teamContribution(teamID),
    hashes.length === 0 ? Promise.resolve([]) : db.orm.public.Feedback.where((item) => item.commitHash.in(hashes)).all(),
  ]);

  // build a map of authorID to authorName for the feedback items, so we can include the author's name in the response
  const authorIds = [...new Set(feedback.map((item) => item.authorID))];
  const authors = authorIds.length === 0 ? [] : await db.orm.public.User.where((u) => u.userID.in(authorIds)).all();
  const authorName = new Map(authors.map((author) => [author.userID, author.name ?? null]));

  return buildStudentView({
    student: { userID, name: user.name ?? null, username: user.username ?? null, email: user.email },
    course: course ? { courseID: course.courseID, courseName: course.courseName, courseTerm: course.courseTerm } : null,
    repository: { teamID, name: repository.name, url: repository.url },
    memberCount: teammates.length,
    teamCommits: commits,
    fileChanges,
    contribution: contribution.members.get(userID),
    tagsByHash: commitTagsByHash(fileLabels, directoryLabels, fileChanges),
    feedback: feedback.map((item) => ({ ...item, authorName: authorName.get(item.authorID) ?? null })),
  });
}
