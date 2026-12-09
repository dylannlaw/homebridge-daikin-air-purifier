import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

// What users install: the compiled plugin, its settings form and the docs npm shows. Nothing else.
const ALLOWED = [/^dist\//, /^config\.schema\.json$/, /^package\.json$/, /^README\.md$/, /^CHANGELOG\.md$/, /^LICENSE$/];

describe('published package', () => {
  test('contains only the plugin, whatever else is in the working folder', () => {
    const [pack] = JSON.parse(execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { cwd: root, encoding: 'utf8' }));
    const files = pack.files.map((file) => file.path);
    assert.ok(files.includes('dist/index.js'), 'the plugin entry point is published');
    assert.deepEqual(files.filter((file) => !ALLOWED.some((pattern) => pattern.test(file))), []);
  });
});
