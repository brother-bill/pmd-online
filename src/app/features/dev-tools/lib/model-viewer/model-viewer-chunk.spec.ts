import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The model viewer opens with names only (owner ask 2026-11-20): no GLB and
 * no three.js chunk until a row is chosen. That holds while
 *
 * 1. nothing the dialog loads statically reaches `three` or the model
 *    library, so opening it fetches the dialog's chunk and no renderer;
 * 2. the stage (`model-viewer-stage.ts`, which is three.js and
 *    `PmdModelLibrary`) is only ever a dynamic `import()`, made once by the
 *    dialog's stage loader and once by the material audit's session
 *    (`material-audit-session.ts`, which the test API opens on demand);
 * 3. the dialog is itself only a dynamic import (`openModelViewer`), so the
 *    hub and the Furniture in 3D panel carry neither.
 *
 * GLTF, DRACO and KTX2 staying dynamic inside the library is
 * `pmd-model-library-chunk.spec.ts`'s. Here the static import graph is
 * walked from each entry, `import type` and `export type` left out (they
 * vanish at build).
 */

const APP_ROOT = ['.', 'apps/pmd-online']
    .map(path => join(process.cwd(), path))
    .find(root => existsSync(join(root, 'src/app/features/dev-tools/lib/model-viewer/model-viewer.ts')))!;
const SRC = join(APP_ROOT, 'src');
const DEV = join(SRC, 'app/features/dev-tools');
const DIALOG = join(DEV, 'ui/dialog/model-viewer-dialog/model-viewer-dialog.component.ts');
const STAGE = join(DEV, 'lib/model-viewer/model-viewer-stage.ts');
const OPENER = join(DEV, 'services/open-model-viewer.ts');
const AUDIT_SESSION = join(DEV, 'services/material-audit-session.ts');
const LIBRARY = join(SRC, 'app/shared/lib/three/pmd-model-library.ts');

/** A runtime import or re-export's specifier, `import type` / `export type` excluded. */
const STATIC = /(?:^|\n)\s*(?:import|export)\s+(?!type\s)(?:[^'"`;]*?\s+from\s+)?['"]([^'"]+)['"]/g;
const DYNAMIC = /import\(\s*['"]([^'"]+)['"]\s*\)/g;

function resolveLocal(from: string, specifier: string): string | null {
    if (!specifier.startsWith('.')) return null;
    const base = resolve(dirname(from), specifier);
    for (const candidate of [`${base}.ts`, join(base, 'index.ts'), base]) {
        if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
    }
    return null;
}

function specifiers(source: string, pattern: RegExp): string[] {
    return [...source.matchAll(pattern)].map(match => match[1]);
}

/** Every file and bare package the entry loads statically, transitively. */
function staticGraph(entry: string): { files: Set<string>; packages: Set<string> } {
    const files = new Set<string>();
    const packages = new Set<string>();
    const queue = [entry];
    while (queue.length) {
        const file = queue.pop()!;
        if (files.has(file)) continue;
        files.add(file);
        for (const specifier of specifiers(readFileSync(file, 'utf-8'), STATIC)) {
            const local = resolveLocal(file, specifier);
            if (local) queue.push(local);
            else if (!specifier.startsWith('.')) packages.add(specifier);
        }
    }
    return { files, packages };
}

function sources(dir: string): string[] {
    return readdirSync(dir).flatMap(name => {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) return sources(path);
        return path.endsWith('.ts') && !path.endsWith('.spec.ts') ? [path] : [];
    });
}

const isThree = (specifier: string) => specifier === 'three' || specifier.startsWith('three/');

describe('the model viewer chunk', () => {
    it('the dialog loads no three.js and no model library statically', () => {
        const { files, packages } = staticGraph(DIALOG);
        expect([...packages].filter(isThree)).toEqual([]);
        expect(files.has(LIBRARY)).toBe(false);
        expect(files.has(STAGE)).toBe(false);
        // The walk really walked: the dialog reaches the catalog and the registry.
        expect([...files].some(file => file.endsWith('model-viewer/model-viewer.ts'))).toBe(true);
        expect([...files].some(file => file.endsWith('config/model-registry.ts'))).toBe(true);
    });

    it('the stage is three.js and the model library, so the split is real', () => {
        const { files, packages } = staticGraph(STAGE);
        expect([...packages].some(isThree)).toBe(true);
        expect(files.has(LIBRARY)).toBe(true);
    });

    it('the stage is only ever a dynamic import, made by the dialog and the material audit session', () => {
        const offenders: string[] = [];
        const dynamic = new Map<string, number>();
        for (const path of sources(SRC)) {
            const source = readFileSync(path, 'utf-8');
            for (const specifier of specifiers(source, STATIC)) {
                if (resolveLocal(path, specifier) === STAGE) offenders.push(`${relative(APP_ROOT, path)}: a static import of the stage`);
            }
            for (const specifier of specifiers(source, DYNAMIC)) {
                if (resolveLocal(path, specifier) !== STAGE) continue;
                if (path === DIALOG || path === AUDIT_SESSION) dynamic.set(path, (dynamic.get(path) ?? 0) + 1);
                else offenders.push(`${relative(APP_ROOT, path)}: loads the stage outside the dialog`);
            }
        }
        expect(offenders).toEqual([]);
        expect(dynamic).toEqual(new Map([[DIALOG, 1], [AUDIT_SESSION, 1]]));
    });

    it('the material audit session loads no three.js until it opens', () => {
        const { files, packages } = staticGraph(AUDIT_SESSION);
        expect([...packages].filter(isThree)).toEqual([]);
        expect(files.has(STAGE)).toBe(false);
        expect(files.has(LIBRARY)).toBe(false);
    });

    it('the dialog is a dynamic import, so the hub and the Furniture in 3D panel carry neither it nor the stage', () => {
        for (const entry of [OPENER, join(DEV, 'ui/debug-menu/debug-menu.component.ts'), join(DEV, 'ui/debug-menu/debug-furniture-3d-panel.component.ts')]) {
            const { files } = staticGraph(entry);
            expect(files.has(DIALOG), relative(APP_ROOT, entry)).toBe(false);
            expect(files.has(STAGE), relative(APP_ROOT, entry)).toBe(false);
        }
        expect(specifiers(readFileSync(OPENER, 'utf-8'), DYNAMIC).map(specifier => resolveLocal(OPENER, specifier))).toEqual([DIALOG]);
    });
});
