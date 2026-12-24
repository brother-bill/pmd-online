/**
 * scripts/typecheck-specs.mjs checks `tsconfig.spec.json` in parts and leaves
 * the app files to `tsconfig.editor.json`. These prove nothing falls between:
 * every spec is in exactly one part, and what the parts skip is checked by a
 * project the typecheck script runs, under the same options. Run by
 * `pnpm run lint`.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PARTS, checkedElsewhere, partOf, readProject } from './typecheck-specs.mjs';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');
const spec = readProject('tsconfig.spec.json');
const editor = readProject('tsconfig.editor.json');
const typecheck = JSON.parse(readFileSync(join(APP, 'package.json'), 'utf8')).scripts.typecheck;

describe('typecheck-specs parts', () => {
    it('covers every spec file on disk', () => {
        const onDisk = readdirSync(join(APP, 'src'), { recursive: true, withFileTypes: true })
            .filter(entry => entry.isFile() && /\.(spec|test)\.ts$/.test(entry.name))
            .map(entry =>
                join(entry.parentPath, entry.name)
                    .slice(APP.length + 1)
                    .replaceAll('\\', '/'),
            );
        assert.ok(onDisk.length > 0);
        const files = new Set(spec.files);
        assert.deepEqual(
            onDisk.filter(file => !files.has(file)),
            [],
        );
    });

    it('puts every file of tsconfig.spec.json in exactly one part', () => {
        assert.equal(new Set(spec.files).size, spec.files.length);
        assert.equal(new Set(PARTS.map(part => part.name)).size, PARTS.length);
        const named = PARTS.slice(0, -1);
        for (const file of spec.files) {
            const claims = named.filter(part => part.dirs.some(dir => file.startsWith(dir)));
            assert.ok(
                claims.length <= 1,
                `${file} is in ${claims.map(part => part.name).join(' and ')}`,
            );
            assert.equal(partOf(file), claims[0] ?? PARTS.at(-1), file);
        }
        assert.deepEqual(
            PARTS.at(-1).dirs,
            [],
            'the last part takes the rest, so it names no directory',
        );
    });

    it('names no directory that holds no spec', () => {
        for (const dir of PARTS.flatMap(part => part.dirs)) {
            assert.ok(dir.endsWith('/'), `${dir} would also match a sibling with a longer name`);
            assert.ok(
                spec.files.some(file => file.startsWith(dir)),
                `${dir} matches no file of tsconfig.spec.json`,
            );
        }
    });

    it('skips no file of its own, and only files the editor project checks', () => {
        const skipped = checkedElsewhere(spec.files, editor.files);
        assert.ok(skipped.size > 0);
        assert.deepEqual(
            spec.files.filter(file => skipped.has(file)),
            [],
        );
        const editorFiles = new Set(editor.files);
        assert.deepEqual(
            [...skipped].filter(file => !editorFiles.has(file)),
            [],
        );
    });

    it('is run with the editor project, which checks what it skips as strictly', () => {
        const steps = typecheck.split('&&').map(step => step.trim());
        assert.ok(steps.includes('node scripts/typecheck-specs.mjs'));
        assert.ok(
            steps.some(step => step.startsWith('tsc ') && step.endsWith('-p tsconfig.editor.json')),
        );
        const checks = ({ config }) => {
            const { types, outDir, configFilePath, ...options } = config.options;
            return options;
        };
        assert.deepEqual(checks(spec), checks(editor));
    });
});
