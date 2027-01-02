/**
 * Waits until the packages have passed `ci`, exactly as they are in this commit. Mostly they have already, on the branch
 * that changed them, because `ci` runs for every push. Then a change of the app alone does not wait the 20 minutes again.
 */
import { execFileSync } from 'node:child_process';

const { GITHUB_REPOSITORY, GITHUB_SHA, GITHUB_TOKEN } = process.env;
const CI = '.github/workflows/ci.yml';
const DEADLINE = Date.now() + 45 * 60_000;

async function ask(path) {
  const response = await fetch(`https://api.github.com/repos/${GITHUB_REPOSITORY}/${path}`, {
    headers: { Authorization: `Bearer ${GITHUB_TOKEN}`, Accept: 'application/vnd.github+json' },
  });
  // A commit of a branch that is gone.
  if ([404, 422].includes(response.status)) return undefined;
  if (!response.ok) throw new Error(`GitHub answered ${path} with HTTP ${response.status}.`);
  return response.json();
}

const shaOf = (path) => execFileSync('git', ['rev-parse', `HEAD:${path}`], { encoding: 'utf8' }).trim();
// Only pushes: a pull request from a fork can bring its own `ci`.
const runsOf = async (query) => (await ask(`actions/workflows/ci.yml/runs?event=push&${query}`)).workflow_runs;

/** The same packages, and the same checks: a branch can change `ci` too. */
async function isSame(commit) {
  const tree = await ask(`git/trees/${commit}`);
  if (tree?.tree.find(({ path }) => path === 'packages')?.sha !== shaOf('packages')) return false;
  return (await ask(`contents/${CI}?ref=${commit}`))?.sha === shaOf(CI);
}

for (const { head_sha: commit, html_url: url } of await runsOf('status=success&per_page=30')) {
  if (!(await isSame(commit))) continue;
  console.log(`These packages passed ci at ${commit}: ${url}`);
  process.exit(0);
}

console.log('These packages have not passed ci yet. Waiting for the run of this commit.');
for (;;) {
  const [run] = await runsOf(`head_sha=${GITHUB_SHA}&per_page=1`);
  if (run?.conclusion === 'success') break;
  if (run?.conclusion) throw new Error(`ci ended with "${run.conclusion}", so the live version stays: ${run.html_url}`);
  if (Date.now() > DEADLINE) throw new Error('ci did not end within 45 minutes, so the live version stays.');
  await new Promise((resolve) => setTimeout(resolve, 30_000));
}
console.log('They passed.');
