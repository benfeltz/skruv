import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// When the app is uploaded to TestFlight (.github/workflows/app.yml), and as which version.
const script = fileURLToPath(new URL('../app/scripts/release-version.sh', import.meta.url));
const run = (...args: string[]) => {
  const { status, stdout } = spawnSync('sh', [script, ...args], { encoding: 'utf8' });
  return status === 0 ? stdout.trim() : null;
};
const project = run()!;

describe('the TestFlight upload', () => {
  const on = readFileSync(new URL('../.github/workflows/app.yml', import.meta.url), 'utf8').split('\npermissions:')[0]!;

  it('runs on a published release or by hand, never on a merge', () => {
    expect(on).toMatch(/\n {2}release:\n {4}types: \[published\]/);
    expect(on).toMatch(/\n {2}workflow_dispatch:/);
    expect(on).not.toMatch(/\n {2}(push|pull_request):/);
  });
});

describe('release-version.sh', () => {
  it("takes the Xcode project's version with no tag, or the one asked for", () => {
    expect(project).toMatch(/^\d+(\.\d+){0,2}$/);
    expect(run('', '9.8.7')).toBe('9.8.7');
  });

  it.each(['', '-beta.1', '-fix.2'])("accepts a tag of the project's version ending in %j", (ending) => {
    expect(run(`v${project}${ending}`)).toBe(project);
  });

  it.each(['v99.0', 'nightly', `${project}`, `v${project}-beta`, `v${project}; echo`])('refuses the tag %j', (tag) => {
    expect(run(tag)).toBeNull();
  });
});
