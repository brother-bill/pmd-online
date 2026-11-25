import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { DungeonSpawnTablesService, type DungeonSpawnTables } from './dungeon-spawn-tables.service';

/**
 * The spawn tables load on demand (#4924): 181 KB the title screen never
 * needs, kept out of the boot closure `scripts/boot-js.mjs` caps.
 */

/** A stand-in import: fails `failures` times, then answers `tables`. */
class FlakyTables extends DungeonSpawnTablesService {
    calls = 0;
    constructor(
        private failures: number,
        private readonly answer: DungeonSpawnTables,
    ) {
        super();
    }
    protected override importTables(): Promise<DungeonSpawnTables> {
        this.calls++;
        if (this.failures > 0) {
            this.failures--;
            return Promise.reject(new Error('chunk failed'));
        }
        return Promise.resolve(this.answer);
    }
}

const TABLES: DungeonSpawnTables = { 'tiny-woods': [{ species: 'Pidgey', weight: 10 }] };

describe('DungeonSpawnTablesService', () => {
    it('loads the generated tables once and publishes them on `tables`', async () => {
        const service = TestBed.inject(DungeonSpawnTablesService);
        expect(service.tables()).toBeNull();
        const first = service.load();
        expect(service.load()).toBe(first);
        const tables = await first;
        expect(tables['tiny-woods']?.length).toBeGreaterThan(0);
        expect(service.tables()).toBe(tables);
        await expect(service.load()).resolves.toBe(tables);
    });

    it('does not keep a failed load: the next call retries', async () => {
        const service = new FlakyTables(1, TABLES);
        await expect(service.load()).rejects.toThrow('chunk failed');
        expect(service.tables()).toBeNull();
        await expect(service.load()).resolves.toBe(TABLES);
        expect(service.calls).toBe(2);
        expect(service.tables()).toBe(TABLES);
        await service.load();
        expect(service.calls).toBe(2);
    });
});

// Specs are bundled for the browser but execute in Node (vitest/jsdom), so
// reach process via globalThis — a bare `process` fails the bundle step.
const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const ROOT = nodeProcess?.cwd() ?? '';
const APP = join(ROOT, 'src/app');

/**
 * Reachable only through the lazy Restaurant scene, so their static imports
 * never reach the boot closure.
 */
const STATIC_IMPORTERS_ALLOWED: ReadonlySet<string> = new Set([
    'src/app/features/restaurant/scenes/restaurant.scene.ts',
    'src/app/features/restaurant/services/restaurant-lobby.ts',
]);

function sourceFiles(dir: string, out: string[] = []): string[] {
    for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) sourceFiles(path, out);
        else if (name.endsWith('.ts') && !name.endsWith('.spec.ts')) out.push(path);
    }
    return out;
}

/**
 * A value import or re-export of the generated module (`import type` is
 * erased, so it costs nothing). A dynamic `import('…')` has no `from`.
 */
const STATIC_IMPORT = /^\s*(?:import|export)\s+(?!type\s)[^;]*?\bfrom\s+['"][^'"]*\/dungeon-spawn-tables\.generated['"]/m;

describe('the spawn tables stay off the boot path', () => {
    it('no source file imports the generated module statically, but the lazy restaurant', () => {
        const files = sourceFiles(APP);
        expect(files.length).toBeGreaterThan(100);
        const offenders = files
            .filter(file => STATIC_IMPORT.test(readFileSync(file, 'utf8')))
            .map(file => relative(ROOT, file).split('\\').join('/'))
            .filter(file => !STATIC_IMPORTERS_ALLOWED.has(file));
        expect(offenders).toEqual([]);
    });

    it('the allow-list is still true (a file that stopped importing comes off it)', () => {
        for (const file of STATIC_IMPORTERS_ALLOWED) {
            expect(STATIC_IMPORT.test(readFileSync(join(ROOT, file), 'utf8')), file).toBe(true);
        }
    });
});
