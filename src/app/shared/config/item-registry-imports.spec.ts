import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * pmd-contracts makes the gift and rescue lists the server checks from this
 * registry and the trade rule. It loads both with nothing but `shared/` and
 * `features/` to read from: a package or an environment file anywhere below
 * them stops the lists from being made.
 */
const ENTRIES = ['src/app/shared/config/item-registry.ts', 'src/app/shared/lib/items/item-trade.ts'];

/** Every import, at run time, of a file and of what it imports, that the generators could not load. */
function unloadable(entries: readonly string[]): string[] {
    const seen = new Set<string>();
    const bad: string[] = [];
    const visit = (file: string): void => {
        if (seen.has(file)) return;
        seen.add(file);
        const js = ts.transpileModule(readFileSync(file, 'utf8'), {
            fileName: file,
            compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
        }).outputText;
        for (const [, specifier] of js.matchAll(/\brequire\("([^"]+)"\)/g)) {
            const target = join(dirname(file), `${specifier}.ts`);
            if (specifier.startsWith('.') && /^src\/app\/(?:shared|features)\//.test(target)) visit(target);
            else bad.push(`${file} imports ${specifier}`);
        }
    };
    entries.forEach(visit);
    expect(seen.size).toBeGreaterThan(20);
    return bad;
}

describe('what the item registry imports', () => {
    it('is loadable by pmd-contracts\' list generators', () => {
        expect(unloadable(ENTRIES)).toEqual([]);
    });
});
