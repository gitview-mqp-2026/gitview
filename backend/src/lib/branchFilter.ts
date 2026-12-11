// The repository's default branch is listed first in the branch picker, then iteration branches (iteration1, iteration2,
// Iteration3, iteration_1, ...), and every other branch is shown dimmed below them. Teams name these inconsistently, so the match tolerates case and a separator
// between the word and the number, but nothing may follow the number: personal or sub-branches such as iteration1E or
// iteration1-grace are not iteration branches.
const ITERATION_BRANCH = /^iteration[\s_-]*(\d+)$/i;

export function isIterationBranch(name: string): boolean {
  return ITERATION_BRANCH.test(name);
}

const byName = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }) || (a < b ? -1 : a > b ? 1 : 0);

export function branchCatalog(names: readonly string[], repositoryDefault: string | null) {
  const sorted = [...names].sort(byName);
  const preferred = sorted.filter(isIterationBranch);
  const others = sorted.filter((name) => !isIterationBranch(name));

  // The repository's default branch (usually main) stays the default; without one, open on the latest iteration.
  let defaultBranch = sorted.find((name) => name === repositoryDefault) ?? null;
  if (!defaultBranch) {
    let latest: { name: string; number: number } | null = null;
    for (const name of preferred) {
      const number = Number(ITERATION_BRANCH.exec(name)?.[1]);
      if (!latest || number > latest.number) latest = { name, number };
    }
    defaultBranch = latest?.name ?? sorted[0] ?? null;
  }

  // `branches` is everything: the default branch on top, then iteration branches, then the rest. `preferred` lists the
  // iteration branches; the picker dims everything that is neither preferred nor the default.
  const branches = [...(defaultBranch ? [defaultBranch] : []), ...[...preferred, ...others].filter((name) => name !== defaultBranch)];
  return { branches, preferred, defaultBranch };
}
