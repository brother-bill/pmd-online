import { join, relative } from 'node:path';
import { appSourceFiles, appSourceText } from '../../../../../testing/app-sources';

/**
 * RxDB's replication plugin stays out of the boot chunk (doc 96 §6.1): one
 * module imports it, and nothing imports that module statically.
 */
const root = join((globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '', 'src/app');
const sources = appSourceFiles(root, { extensions: ['.ts'] })
    .filter(file => !/\.(spec|testing)\.ts$/.test(file))
    .map(file => ({ file: relative(root, file), text: appSourceText(file) }));

/** `import ... from '<module>'` and `export ... from`, types aside. */
function staticImporters(module: RegExp): string[] {
    const statement = new RegExp(String.raw`^(?:import|export)\s+(?!type\b)[^;]*?from\s+'[^']*(?:${module.source})'`, 'm');
    return sources.filter(({ text }) => statement.test(text)).map(({ file }) => file);
}

describe('the roster rows chunk', () => {
    it('is the only importer of the replication plugin', () => {
        expect(staticImporters(/rxdb\/plugins\/replication/)).toEqual(['core/services/sync/roster-rows/roster-rows-replication.ts']);
    });

    it('is only ever imported dynamically', () => {
        expect(staticImporters(/roster-rows-replication/)).toEqual([]);
        expect(sources.filter(({ text }) => text.includes("import('./roster-rows-replication')")).map(({ file }) => file)).toEqual([
            'core/services/sync/roster-rows/roster-rows.service.ts',
        ]);
    });
});
