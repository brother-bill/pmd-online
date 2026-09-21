/**
 * Declarative progression gates (doc 21 §2.1): a `Gate` is a pure predicate
 * over player state, evaluated locally against a snapshot of RxDB — never
 * the network (doc 21 §6 OFF-1: there is no `{ kind: 'server' }` and there
 * must never be one).
 *
 * This module is deliberately dependency-free and pure: doc 21's M-B
 * milestone (dungeon unlock decoupling) consumes THIS evaluator rather
 * than writing a second one. Keep it that way — no Angular, no services,
 * no config imports.
 */

export type Gate =
    | { kind: 'beat'; beat: string }
    | { kind: 'cleared'; dungeonId: string; times?: number }
    | { kind: 'region'; regionId: string }
    | { kind: 'key'; keyId: string }
    | { kind: 'token'; tokenId: string; count: number }
    | { kind: 'rank'; tier: number }
    | { kind: 'choice'; choiceId: string; is: string }
    | { kind: 'all' | 'any'; of: readonly Gate[] };

/**
 * The player-state snapshot a gate evaluates against. Builders (e.g.
 * FeatureGateService) read RxDB once and hand the result here; the
 * evaluator itself never does IO.
 *
 * Beat ids are service-level (`act1.guild-induction`, `square.charter`) —
 * WITHOUT the `spine.` storage prefix StoryStateService adds; snapshot
 * builders strip it so gates read the same ids `markBeat` takes.
 */
export interface GateSnapshot {
    beats: ReadonlySet<string>;
    /** choiceId → chosen optionKey. */
    choices: Readonly<Record<string, string>>;
    /** dungeonId → clear count (currently 0/1 until repeat-clears land). */
    clearedCounts: Readonly<Record<string, number>>;
    rankTier: number;
    /** tokenId → held count (doc 21 §2.4b revisit currency; empty today). */
    tokens: Readonly<Record<string, number>>;
    /** Key items held (empty today). */
    keys: ReadonlySet<string>;
    /** Regions arrived at (doc 21 §2.2; empty today). */
    regions: ReadonlySet<string>;
}

/** An all-empty snapshot — a fresh save; also a convenient spec baseline. */
export function emptyGateSnapshot(): GateSnapshot {
    return {
        beats: new Set(),
        choices: {},
        clearedCounts: {},
        rankTier: 1,
        tokens: {},
        keys: new Set(),
        regions: new Set(),
    };
}

/** Gate kinds this build doesn't know — warned once each, never thrown. */
const warnedKinds = new Set<string>();

/**
 * Empty the warn-once ledger. Called per test by
 * `src/testing/worker-state.setup.ts` — nothing in the app calls it.
 *
 * This set is process state by design (one console, one "say it once"), so
 * it is the second kind of shared singleton CLAUDE.md names: it cannot be
 * scoped to an object, so it is reset per test instead. It genuinely leaks
 * across spec FILES — `@angular/build:unit-test` runs with `isolate: false`
 * and bundles specs over shared chunks, so `offline-gates.spec.ts` asserting
 * that `{ kind: 'server' }` evaluates false left `'server'` in here and
 * `gate.spec.ts` then saw no warning at all. Reproduced with the committed
 * probe (`--runner-config vitest-order-probe.config.ts`), which is what
 * turned a green 24-core suite red in one worker.
 */
export function resetGateWarnings(): void {
    warnedKinds.clear();
}

/**
 * Evaluate a gate against a snapshot. Pure and total: an unknown kind
 * (config newer than the client) evaluates FALSE and logs once per kind —
 * a door that stays shut is recoverable, a crash in a config walk is not.
 */
export function evaluateGate(gate: Gate, snapshot: GateSnapshot): boolean {
    switch (gate.kind) {
        case 'beat':
            return snapshot.beats.has(gate.beat);
        case 'cleared':
            return (snapshot.clearedCounts[gate.dungeonId] ?? 0) >= (gate.times ?? 1);
        case 'region':
            return snapshot.regions.has(gate.regionId);
        case 'key':
            return snapshot.keys.has(gate.keyId);
        case 'token':
            return (snapshot.tokens[gate.tokenId] ?? 0) >= gate.count;
        case 'rank':
            return snapshot.rankTier >= gate.tier;
        case 'choice':
            return snapshot.choices[gate.choiceId] === gate.is;
        case 'all':
            return gate.of.every(g => evaluateGate(g, snapshot));
        case 'any':
            return gate.of.some(g => evaluateGate(g, snapshot));
        default: {
            const kind = String((gate as { kind?: unknown }).kind);
            if (!warnedKinds.has(kind)) {
                warnedKinds.add(kind);
                console.warn(`[Gate] unknown gate kind '${kind}' — evaluating false`);
            }
            return false;
        }
    }
}
