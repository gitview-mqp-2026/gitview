import assert from 'node:assert/strict';
import { test } from 'node:test';
import { authConfig, identityFromProfile, matchUser, parseEmailList } from './auth.js';

test('authConfig needs both the domain and the audience', () => {
  assert.equal(authConfig({ VITE_AUTH0_DOMAIN: 'x.us.auth0.com' }), null);
  assert.equal(authConfig({ VITE_AUTH0_AUDIENCE: 'https://api' }), null);
  assert.deepEqual(authConfig({ VITE_AUTH0_DOMAIN: ' https://x.us.auth0.com/ ', VITE_AUTH0_AUDIENCE: 'https://api' }), {
    domain: 'x.us.auth0.com',
    audience: 'https://api',
  });
});

test('parseEmailList splits, trims and lowercases', () => {
  assert.deepEqual([...parseEmailList(' A@School.edu, b@school.edu ,, ')], ['a@school.edu', 'b@school.edu']);
  assert.equal(parseEmailList(undefined).size, 0);
});

test('identityFromProfile trusts the nickname only for GitHub logins and the email only when verified', () => {
  assert.deepEqual(
    identityFromProfile({ sub: 'github|203943464', nickname: 'ChristineNGo', email: 'A@WPI.edu', email_verified: true, name: 'C' }),
    { email: 'a@wpi.edu', githubLogin: 'christinengo', name: 'C' },
  );
  assert.equal(identityFromProfile({ sub: 'github|1', nickname: 'x', email: 'a@b.edu', email_verified: false }).email, null);
});

test('matchUser prefers the GitHub username, then falls back to the verified email', () => {
  const users = [
    { userID: 1, email: 'alice@school.edu', username: 'alice-gh' },
    { userID: 2, email: 'Bob@school.edu', username: null },
  ];
  assert.equal(matchUser(users, { email: 'bob@school.edu', githubLogin: 'alice-gh', name: null })?.userID, 1);
  assert.equal(matchUser(users, { email: 'bob@school.edu', githubLogin: 'unknown', name: null })?.userID, 2);
  assert.equal(matchUser(users, { email: null, githubLogin: 'unknown', name: null }), null);
  // two rows with the same username are ambiguous, so only the email can decide
  const twins = [...users, { userID: 3, email: 'c@school.edu', username: 'ALICE-GH' }];
  assert.equal(matchUser(twins, { email: null, githubLogin: 'alice-gh', name: null }), null);
  assert.equal(matchUser(twins, { email: 'c@school.edu', githubLogin: 'alice-gh', name: null })?.userID, 3);
});
