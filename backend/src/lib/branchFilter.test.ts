import assert from 'node:assert/strict';
import test from 'node:test';
import { branchCatalog, isIterationBranch } from './branchFilter.js';

test('matches iteration<number> regardless of case or separator', () => {
  for (const name of ['iteration1', 'Iteration2', 'ITERATION3', 'iteration10', 'iteration_1', 'iteration-2', 'iteration 3']) {
    assert.equal(isIterationBranch(name), true, name);
  }
});

test('rejects iteration branches with anything after the number', () => {
  for (const name of ['iteration1E', 'iteration2A', 'iteration1hadjar', 'iteration1Ivan', 'iteration1-grace', 'iteration2_maria', 'iteration3-actual', 'Iteration2BB', 'iteration_1E', 'iteration1.5', 'iteration1-']) {
    assert.equal(isIterationBranch(name), false, name);
  }
});

test('rejects branches that are missing a number or do not start with "iteration"', () => {
  for (const name of ['iteration', 'iteration-final', 'main', 'master', 'BBIteration2', 'Nate_iteration2', 'it1-es-dev', 'jsig_i3', 'PT3', 'feat/iteration1']) {
    assert.equal(isIterationBranch(name), false, name);
  }
});

test('lists the default branch first, then iteration branches, then the rest, each group in natural order', () => {
  const catalog = branchCatalog(['sso', 'iteration10', 'iteration2', 'main', 'iteration1', 'iteration2-bob', 'BBIteration3'], 'main');
  assert.deepEqual(catalog.preferred, ['iteration1', 'iteration2', 'iteration10']);
  assert.deepEqual(catalog.branches, ['main', 'iteration1', 'iteration2', 'iteration10', 'BBIteration3', 'iteration2-bob', 'sso']);
  assert.equal(catalog.defaultBranch, 'main');
});

test('lists an iteration default branch once, on top', () => {
  const catalog = branchCatalog(['iteration1', 'iteration2', 'main'], 'iteration2');
  assert.deepEqual(catalog.branches, ['iteration2', 'iteration1', 'main']);
});

test('keeps the repository default branch as the default, even though it is not an iteration branch', () => {
  assert.equal(branchCatalog(['iteration1', 'iteration2', 'main'], 'main').defaultBranch, 'main');
});

test('falls back to the latest iteration when the repository default is unknown', () => {
  const catalog = branchCatalog(['dev', 'iteration2', 'iteration10', 'iteration1'], null);
  assert.equal(catalog.defaultBranch, 'iteration10');
});

test('falls back to the first branch when there is no default and no iteration branch', () => {
  assert.equal(branchCatalog(['iteration2-bob', 'iteration1-amy'], null).defaultBranch, 'iteration1-amy');
});

test('has no preferred branches when a repository has no iteration branches', () => {
  assert.deepEqual(branchCatalog(['main'], 'main'), { branches: ['main'], preferred: [], defaultBranch: 'main' });
  assert.deepEqual(branchCatalog(['work', 'dev'], 'main'), { branches: ['dev', 'work'], preferred: [], defaultBranch: 'dev' });
});

test('has no default for a repository with no branches', () => {
  assert.deepEqual(branchCatalog([], null), { branches: [], preferred: [], defaultBranch: null });
});
