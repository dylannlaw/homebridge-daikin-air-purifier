import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tempStorage } from './helpers.mjs';

const script = fileURLToPath(new URL('../.github/scripts/check-version.sh', import.meta.url));

/** A throwaway git repository whose second commit sets package.json's version; returns the script's output. */
function checkVersion(version, lockVersion = version) {
  const dir = tempStorage();
  const git = (...args) => execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.com', ...args], { cwd: dir });
  const write = (v, lock = v) => {
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'fake', version: v }));
    writeFileSync(join(dir, 'package-lock.json'), JSON.stringify({ name: 'fake', version: lock }));
  };
  git('init', '-q');
  write('1.0.0');
  writeFileSync(join(dir, 'CHANGELOG.md'), '# Changelog\n');
  git('add', '.');
  git('commit', '-qm', 'base');
  const base = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();
  write(version, lockVersion);
  git('commit', '-q', '--allow-empty', '-am', 'bump');
  return spawnSync('bash', [script, base], { cwd: dir, encoding: 'utf8' });
}

describe('check-version.sh', () => {
  test('a version from the pull request cannot add GitHub workflow commands to the log', () => {
    const result = checkVersion('1.0.1\n::warning title=injected::from the pull request');
    assert.notEqual(result.status, 0);
    const commands = `${result.stdout}${result.stderr}`.split('\n').filter((line) => line.startsWith('::'));
    assert.ok(commands.length > 0, 'the script reports the bad version');
    for (const line of commands) {
      assert.match(line, /^::error file=package\.json::/);
      assert.doesNotMatch(line, /injected/);
    }
  });

  test('a package-lock.json version cannot add GitHub workflow commands to the log', () => {
    const result = checkVersion('1.0.1', '1.0.1\n::warning title=injected::from the pull request');
    assert.notEqual(result.status, 0);
    const output = `${result.stdout}${result.stderr}`;
    assert.doesNotMatch(output, /injected/);
    assert.match(output, /^::error file=package-lock\.json::/m);
  });

  test('still passes when the version is unchanged and the plugin did not change', () => {
    const result = checkVersion('1.0.0');
    assert.equal(result.status, 0, result.stdout + result.stderr);
  });
});
