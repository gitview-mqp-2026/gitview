import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildStudentView } from './studentView.js';

const at = (iso: string) => ({ epochMilliseconds: Date.parse(iso) });
const commit = (hash: string, studentID: number, iso: string, subject = 'work', isMerge = 0) => ({
  commitHash: hash,
  studentID,
  isMerge,
  commitSubject: subject,
  dateTime: at(iso),
});

const now = Date.parse('2026-11-20T12:00:00Z');

function view() {
  return buildStudentView({
    student: { userID: 1, name: 'Alice Anderson', username: 'alice', email: 'alice@school.edu' },
    course: { courseID: 7, courseName: 'Software Engineering', courseTerm: 'Fall 2026' },
    repository: { teamID: 3, name: 'org/project', url: 'https://github.com/org/project' },
    memberCount: 3,
    teamCommits: [
      commit('a1', 1, '2026-11-01T10:00:00Z'),
      commit('b1', 2, '2026-11-19T10:00:00Z', 'Merge pull request #4 from bob/x', 1),
      commit('b2', 2, '2026-11-19T11:00:00Z', 'secret bob work'),
      commit('c1', 3, '2026-11-18T10:00:00Z'),
    ],
    fileChanges: [
      { commitHash: 'a1', additions: 10, deletions: 2 },
      { commitHash: 'b2', additions: 500, deletions: 100 },
    ],
    contribution: undefined,
    tagsByHash: new Map([['a1', ['Frontend']]]) as never,
    feedback: [
      { feedbackID: 1, comment: 'nice', commitHash: 'a1', authorName: 'Prof' },
      { feedbackID: 2, comment: 'about bob', commitHash: 'b2', authorName: 'Prof' },
    ],
    nowMs: now,
  });
}

test('a student sees their own commits, stats, alerts and feedback', () => {
  const v = view();
  assert.deepEqual(v.commits.map((c) => c.commitHash), ['a1']);
  assert.deepEqual(v.commits[0]!.tags, ['Frontend']);
  assert.equal(v.me.commits, 1);
  assert.equal(v.me.additions, 10);
  assert.equal(v.me.deletions, 2);
  assert.deepEqual(v.feedback.map((f) => f.comment), ['nice']);
  assert.equal(v.alerts[0]?.type, 'inactivity');
  assert.match(v.alerts[0]!.message, /^You - no commits in 19 days/);
});

test('teammates only appear as team totals', () => {
  const v = view();
  assert.equal(v.team.members, 3);
  assert.equal(v.team.commits, 3); // merge commits are not counted
  assert.equal(v.team.prsMerged, 1);
  const json = JSON.stringify(v);
  for (const leaked of ['b1', 'b2', 'c1', 'secret bob work', 'about bob', 'bob/x']) {
    assert.ok(!json.includes(leaked), `${leaked} leaked into the student view`);
  }
});
