import { Generations } from '@pkmn/data';
import type { Data, Generation } from '@pkmn/data';
import type { Dex } from '@pkmn/dex';

/** The one 'Future' species the game has (doc 114 §7), let in by name: the dex marks 49 that way. */
const MEGA_ZYGARDE = 'Zygarde-Mega';

/**
 * PMD includes every real species/move regardless of the current generation's
 * game dex. The @pkmn/data default existence filter drops anything not legal
 * in the generation's own games (e.g. Rattata in gen 9 / Scarlet-Violet),
 * which silently broke stats, damage and sprites for non-SV species — the
 * damage calc fell back to flat 3–5 damage. Keep real past-gen data
 * (isNonstandard 'Past'); exclude CAP/custom/future/LGPE-only content.
 */
function pmdExists(d: Data): boolean {
    if (!d.exists) return false;
    if (d.kind === 'Species' && d.name === MEGA_ZYGARDE) return true;
    if ('isNonstandard' in d && d.isNonstandard !== null && d.isNonstandard !== 'Past') {
        return false;
    }
    if (d.kind === 'Ability' && d.id === 'noability') return false;
    return true;
}

// ── The dex is a chunk of its own (audit PMD-04, part 2) ─────────────────
//
// `@pkmn/dex` is ~1.8 MB of JavaScript, the largest single input of the
// whole build, and the title screen never reads it. A static import put it
// on the boot path (`scripts/boot-js.mjs`): this module is imported by most
// of the game, and through it by services the app component builds. So
// the dex is fetched with `loadPmdDex()`, which the preloader starts once
// loading is done (`warmPmdDex`), while the title is up, and which every
// way out of the front door awaits (the main menu's Play, Settings and gift
// prompt, the test API, the wiki route, the Dev tools hub). Everything after
// that reads it synchronously, as before.
//
// A read before the load throws, naming the fix, rather than answering
// with empty data that would look like a species with no stats.
//
// Node (the unit specs, the scripts, the site build) loads modules
// synchronously, so there the first read loads the dex itself
// (`requireDexInNode`). A browser has no such path and never takes it.

type PmdDex = typeof Dex;

/**
 * The CommonJS `require` this module was evaluated with, where there is one:
 * Playwright's spec transpile, `tsc --module commonjs` scripts, and the
 * pmd-contracts catalogue generators, whose sandbox hands every module a
 * `require` that supplies exactly the pinned `@pkmn/dex` (the working directory
 * there is the library's, which has no `@pkmn/dex` of its own). The app is
 * typed without Node, so the one shape used is declared here.
 */
declare const require: ((id: string) => unknown) | undefined;

/** The dex through the module's own `require`, else undefined (a browser bundle). */
function requireDexFromModule(): PmdDex | undefined {
    // Built at run time so the browser bundler never resolves (and bundles)
    // it: in the app the dex arrives only through `loadPmdDex()`'s import().
    const id = ['@pkmn', 'dex'].join('/');
    try {
        if (typeof require !== 'function') return undefined;
        return (require(id) as { Dex?: PmdDex } | undefined)?.Dex;
    } catch {
        // A bundler's require shim refuses dynamic ids: not Node, no dex here.
        return undefined;
    }
}

/** Node's `require`, through `process.getBuiltinModule`: undefined in a browser. */
function requireDexInNode(): PmdDex | undefined {
    const fromModule = requireDexFromModule();
    if (fromModule) return fromModule;
    const proc = (
        globalThis as {
            process?: { getBuiltinModule?: (id: string) => unknown; cwd?: () => string; argv?: readonly string[] };
        }
    ).process;
    const getBuiltin = proc?.getBuiltinModule;
    if (typeof getBuiltin !== 'function') return undefined;
    // The app is typed without Node's declarations: the one member used here.
    const nodeModule = getBuiltin('node:module') as
        | { createRequire(base: string): (id: string) => unknown }
        | undefined;
    if (!nodeModule) return undefined;
    // Resolved from the working directory (the app root, or e2e/ under it),
    // then from the script Node was started with. Never from this file's own
    // module URL: Playwright compiles the modules a spec imports to CommonJS,
    // and reading the module's meta URL makes Node load the file as an ES
    // module there, where `exports` is not defined, so no spec loads.
    const bases = [proc?.cwd ? `${proc.cwd()}/` : undefined, proc?.argv?.[1]];
    for (const base of bases) {
        if (!base) continue;
        try {
            return (nodeModule.createRequire(base)('@pkmn/dex') as { Dex: PmdDex }).Dex;
        } catch {
            // Try the next base.
        }
    }
    return undefined;
}

/** What `createPmdDexHolder` hands out: the module's exports below. */
export interface PmdDexHolder {
    readonly pmdGenerations: { get(gen: string | number): Generation };
    loadPmdDex(): Promise<void>;
    warmPmdDex(): void;
    isPmdDexLoaded(): boolean;
}

/**
 * The dex holder, over how the dex is fetched (`fetchDex`, the chunk) and
 * how Node reads it synchronously (`requireDex`, undefined in a browser).
 * The module builds the one the game uses; a spec builds its own to see a
 * browser's path, which Node otherwise never takes.
 */
export function createPmdDexHolder(
    fetchDex: () => Promise<PmdDex>,
    requireDex: () => PmdDex | undefined,
): PmdDexHolder {
    let generations: Generations | undefined;
    let loading: Promise<void> | undefined;

    const install = (dex: PmdDex): Generations => (generations ??= new Generations(dex, pmdExists));

    /** Installed already, or installable now (Node only). */
    const installedNow = (): Generations | undefined => {
        if (generations) return generations;
        const nodeDex = requireDex();
        return nodeDex ? install(nodeDex) : undefined;
    };

    const loaded = (): Generations => {
        const ready = installedNow();
        if (ready) return ready;
        throw new Error(
            'The Pokémon dex was read before it loaded: await loadPmdDex() ' +
                '(shared/lib/pokemon-data/pmd-generations.ts) before leaving the front door.',
        );
    };

    const loadPmdDex = (): Promise<void> => {
        if (installedNow()) return Promise.resolve();
        loading ??= fetchDex().then(
            dex => {
                install(dex);
            },
            (error: unknown) => {
                loading = undefined;
                throw error;
            },
        );
        return loading;
    };

    return {
        pmdGenerations: { get: gen => loaded().get(gen) },
        loadPmdDex,
        warmPmdDex: () => {
            loadPmdDex().catch(() => undefined);
        },
        isPmdDexLoaded: () => installedNow() !== undefined,
    };
}

const holder = createPmdDexHolder(
    () => import('@pkmn/dex').then(module => module.Dex),
    requireDexInNode,
);

/**
 * Fetch the dex chunk and install it. Idempotent: every caller shares one
 * fetch, and a failed fetch is forgotten so the next call tries again.
 */
export const loadPmdDex: () => Promise<void> = holder.loadPmdDex;

/**
 * Start the fetch without waiting on it (the preloader, once loading is
 * done). Never rejects: the door that needs the dex awaits `loadPmdDex()`
 * itself, which fetches again after a failure.
 */
export const warmPmdDex: () => void = holder.warmPmdDex;

/** Has the dex arrived? A synchronous read is safe once this is true. */
export const isPmdDexLoaded: () => boolean = holder.isPmdDexLoaded;

/**
 * The single shared Generations view for all PMD data lookups. `get` reads
 * the loaded dex (see `loadPmdDex`); nothing else of `Generations` is used.
 */
export const pmdGenerations: { get(gen: string | number): Generation } = holder.pmdGenerations;
