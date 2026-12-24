import { execFileSync } from 'node:child_process';
import { findAttributedCommits } from './attribution.ts';

const { BASE_SHA, HEAD_SHA } = process.env;
if (!BASE_SHA || !HEAD_SHA) throw new Error('BASE_SHA and HEAD_SHA are required');

const log = execFileSync('git', ['log', '--format=%H%x00%B%x01', `${BASE_SHA}..${HEAD_SHA}`], {
  encoding: 'utf8',
});
const bad = findAttributedCommits(log);

if (bad.length > 0) {
  console.error(`Attribution lines found in: ${bad.join(', ')}`);
  process.exitCode = 1;
} else {
  console.log('No attribution lines found.');
}
