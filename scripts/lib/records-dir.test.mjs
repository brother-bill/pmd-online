import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { APP_ROOT, LOCAL_RECORDS, WORKSPACE_RECORDS, recordsDir, recordsRoot } from './records-dir.cjs';

const here = fileURLToPath(new URL('.', import.meta.url));

test('the app root is two folders above scripts/lib', () => {
    assert.equal(APP_ROOT, resolve(here, '..', '..'));
    assert.equal(WORKSPACE_RECORDS, resolve(APP_ROOT, '..', '..', 'records', 'pmd-online'));
    assert.equal(LOCAL_RECORDS, join(APP_ROOT, 'tmp', 'records'));
});

test('PMD_RECORDS_DIR wins, resolved against the current directory', () => {
    assert.equal(recordsRoot({ PMD_RECORDS_DIR: '/x/records' }, () => true), '/x/records');
    assert.equal(recordsRoot({ PMD_RECORDS_DIR: 'rel' }, () => true), resolve('rel'));
});

test('the workspace records folder when it exists, else tmp/records in the app', () => {
    assert.equal(recordsRoot({}, (p) => p === WORKSPACE_RECORDS), WORKSPACE_RECORDS);
    assert.equal(recordsRoot({}, () => false), LOCAL_RECORDS);
    assert.equal(recordsRoot({ PMD_RECORDS_DIR: '' }, () => false), LOCAL_RECORDS);
});

test('the fallback is gitignored, so a standalone checkout never commits a capture', () => {
    const ignore = readFileSync(join(APP_ROOT, '.gitignore'), 'utf8').split('\n').map((line) => line.trim());
    assert.ok(ignore.includes('/tmp'), '.gitignore lists /tmp');
});

test('recordsDir joins under the root, and the command prints it', () => {
    const env = { ...process.env, PMD_RECORDS_DIR: '/x/records' };
    const printed = execFileSync(process.execPath, [join(here, 'records-dir.cjs'), 'review', 'menu-chrome'], { env, encoding: 'utf8' });
    assert.equal(printed, '/x/records/review/menu-chrome\n');
    assert.ok(recordsDir('review', 'a').endsWith(join('review', 'a')));
});
