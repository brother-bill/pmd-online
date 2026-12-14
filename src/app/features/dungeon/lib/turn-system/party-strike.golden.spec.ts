import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { applyCombatSheet } from './remote-peer-entity';
import { foeHurtByWatcher, resolvePartyStrike, type PartyStrikeIntent } from './party-strike-resolver';
import { seedGameplayRng } from '../../../../shared/lib/util/rng';
import type { GridPosition } from '../../../../shared/types/grid';
import { parseCombatSheet } from '../../../multiplayer/lib/parse';
import type { CombatSheet } from '../../../multiplayer/lib/protocol';
import {
    FLOOR_SEED,
    SHEET,
    makeEnemy,
    partyStrikeWorld,
} from '../../../../../testing/party-strike.harness';

/**
 * Party strike golden (doc 55 §4.11, ticket 5): a teammate's scripted actions
 * resolved by the floor host, seq by seq, on ONE floor whose state carries
 * between them — a regular swing, a linked chain, a multi-hit that KOs, a
 * self boost, then (stepped up to the next foe, the way ticket 6 stands the
 * mirror on its ordered tile) a boosted recoil move and confused swings, one
 * of which flails into the Geodude above it. The whole outcome of each
 * (strikes, self effects, log, KOs) and the board after it are pinned as a committed
 * fixture (src/testing/goldens/), the second golden beside
 * `combat-replay.golden.json`. Regenerate with `pnpm test:goldens:update`
 * when a combat change is intended; the fixture diff IS the review.
 *
 * The body arrives uncapped (Lv 12 against a run cap of 10), so the first
 * entry also pins the clamp.
 */

// Specs are bundled for the browser but execute in Node (vitest/jsdom), so
// reach process via globalThis — a bare `process` fails the bundle step.
const nodeProcess = (globalThis as { process?: { env: Record<string, string | undefined> } }).process;
// From this file, not the working directory: a run started anywhere but the
// app root (an IDE's vitest, a script one level up) read — or under
// UPDATE_GOLDENS, wrote — a path that is not this golden.
const GOLDEN_PATH = join(import.meta.dirname, '../../../../../testing/goldens/party-strike.golden.json');
// The same script with the teammate's moves ranked (doc 87 §6, MR-5).
const RANKED_GOLDEN_PATH = join(import.meta.dirname, '../../../../../testing/goldens/party-strike.ranked.golden.json');
const UPDATE_GOLDENS = nodeProcess?.env['UPDATE_GOLDENS'] === '1';

const RUN_CAP = 10;

const SCRIPT: {
    seq: number;
    intent: PartyStrikeIntent;
    /** The mirror's ordered tile for this action, when it moved. */
    at?: GridPosition;
    confused?: true;
}[] = [
    { seq: 1, intent: { direction: 'right' } },
    { seq: 2, intent: { moveName: 'Thunder Shock', direction: 'right' } },
    { seq: 3, intent: { moveName: 'Double Kick', direction: 'right' } },
    { seq: 4, intent: { moveName: 'Swords Dance', direction: 'right' } },
    { seq: 5, intent: { moveName: 'Take Down', direction: 'right' }, at: { x: 3, y: 2 } },
    { seq: 6, intent: { direction: 'right' }, confused: true },
    { seq: 7, intent: { moveName: 'Quick Attack', direction: 'right' }, confused: true },
    { seq: 8, intent: { direction: 'right' }, confused: true },
];

/** A log entity ref (`{ ref, name }`, doc 69 §5.1) and nothing else. */
function isPinnedRef(value: unknown): value is { ref: string; name: string } {
    if (typeof value !== 'object' || value === null) return false;
    const keys = Object.keys(value);
    return keys.length === 2 && 'ref' in value && 'name' in value;
}

/** What a variant of the script changes. Absent: the original script, exactly. */
interface ScriptOptions {
    /** `CombatSheet.moveRanks` on every sheet the teammate sends, through the wire's parse. */
    moveRanks?: number[];
    /** Watch each strike for the moves that hurt a foe, and pin them beside its outcome. */
    foeHurtBy?: true;
}

/** Through JSON and the sheet's parse, the way a sheet reaches the host. */
const overTheWire = (sheet: CombatSheet): CombatSheet => parseCombatSheet(JSON.parse(JSON.stringify(sheet)))!;

describe('party strike golden (doc 55 §4.3)', () => {
    function runScript(options: ScriptOptions = {}): unknown[] {
        const ranks = options.moveRanks ? { moveRanks: options.moveRanks } : {};
        // A host stream that is already seeded, as a real floor's is — the
        // peer's actions must resolve the same whatever it holds.
        seedGameplayRng(0xc0ffee);
        const world = partyStrikeWorld({ ...SHEET, level: 1 });
        const sheet = options.moveRanks ? overTheWire({ ...SHEET, ...ranks }) : SHEET;
        const fold = applyCombatSheet(world.mirror, sheet, RUN_CAP);
        world.enemies.push(makeEnemy('enemy-2', 'Geodude', { x: 3, y: 1 }));
        const entries: unknown[] = [{ fold }];
        for (const step of SCRIPT) {
            if (step.at) world.mirror.position = step.at;
            // A sheet's ranks are whole (a sheet without them is rank 1), so
            // the confused steps' sheet carries them on as the owner's would.
            if (step.confused) applyCombatSheet(world.mirror, { statuses: ['confusion'], ...ranks });
            const watcher = options.foeHurtBy ? foeHurtByWatcher() : undefined;
            const outcome = resolvePartyStrike(
                world.ctx,
                world.mirror,
                step.intent,
                { floorSeed: FLOOR_SEED, seq: step.seq },
                watcher ? { onSwing: watcher.watch } : {},
            );
            entries.push({
                seq: step.seq,
                intent: step.intent,
                outcome,
                ...(watcher ? { foeHurtBy: watcher.moves } : {}),
                mirrorHp: world.mirror.stats.hp,
                enemies: world.enemies.map(e => ({ id: e.id, hp: e.stats.hp })),
            });
        }
        return entries;
    }

    /** `runScript`'s entries as the fixtures hold them (see the first golden's comment). */
    function pinned(entries: unknown[]): unknown[] {
        return JSON.parse(
            JSON.stringify(entries, (key, value: unknown) => {
                if (key === 'logTo') return undefined;
                return isPinnedRef(value) ? value.name : value;
            }),
        ) as unknown[];
    }

    it('replays the identical script from the same seeds', () => {
        expect(JSON.stringify(runScript())).toBe(JSON.stringify(runScript()));
    });

    it('pins the golden outcome (regenerate via pnpm test:goldens:update)', () => {
        // `logTo` (doc 55 §4.2) only says which of the log's lines are each
        // hit's, for the observer's playback; it is no part of the combat
        // this pins, so it is left out of the fixture. A log param's side
        // (doc 69 §5.1, `{ ref, name }`) is the HUD's colour, not combat
        // either: it is pinned as the name it prints.
        const entries = pinned(runScript());
        if (UPDATE_GOLDENS) {
            writeFileSync(GOLDEN_PATH, JSON.stringify(entries, null, 2) + '\n');
            return;
        }
        // If this fails after an intended combat change, review the fixture
        // diff and commit it — that IS the review.
        const golden = JSON.parse(readFileSync(GOLDEN_PATH, 'utf8')) as unknown[];
        expect(entries).toEqual(golden);
    });

    /**
     * Move ranks on the sheet (doc 87 §6, MR-5). The teammate's ranks reach
     * the host on `CombatSheet.moveRanks`, through the wire's parse, and the
     * host resolves each move's power and accuracy at them. A rank makes no
     * draw of its own, so every rank-1 sheet resolves exactly as the first
     * golden, and watching for `foeHurtBy` changes nothing either.
     */
    describe('with move ranks on the sheet (doc 87 §6)', () => {
        /**
         * Thunder Shock 40 → 44 and Take Down 90 → 99 with accuracy 85 → 89
         * at rank 5, Quick Attack 40 → 42 at rank 3, and Double Kick's two
         * hits 30 → 33 each at rank 5.
         */
        const RANKED: ScriptOptions = { moveRanks: [5, 3, 5, 5], foeHurtBy: true };

        it('resolves a rank-1 sheet, or a watched strike, exactly as the first golden', () => {
            const golden = JSON.parse(readFileSync(GOLDEN_PATH, 'utf8')) as unknown[];
            expect(pinned(runScript({ moveRanks: [1, 1, 1, 1] }))).toEqual(golden);
            const watched = pinned(runScript({ foeHurtBy: true })) as Record<string, unknown>[];
            expect(watched.map(({ foeHurtBy: _watch, ...entry }) => entry)).toEqual(golden);
        });

        it('differs from the same script at rank 1, so the rank is what it pins', () => {
            const ranked = runScript(RANKED);
            expect(JSON.stringify(ranked)).toBe(JSON.stringify(runScript(RANKED)));
            expect(pinned(ranked)).not.toEqual(pinned(runScript({ foeHurtBy: true })));
        });

        it('names each move of a linked chain that hurt a foe, once, and no regular swing', () => {
            const entries = runScript(RANKED) as { seq?: number; foeHurtBy?: string[] }[];
            const hurtBy = new Map(entries.filter(entry => entry.seq).map(entry => [entry.seq, entry.foeHurtBy]));
            // The regular attack earns nothing, and Swords Dance hurts nobody.
            expect(hurtBy.get(1)).toEqual([]);
            expect(hurtBy.get(4)).toEqual([]);
            // Thunder Shock heads a link to Quick Attack: each is its own use.
            expect(hurtBy.get(2)).toEqual(['Thunder Shock', 'Quick Attack']);
            // Two hits of one move are one use.
            expect(hurtBy.get(3)).toEqual(['Double Kick']);
        });

        it('pins the golden outcome (regenerate via pnpm test:goldens:update)', () => {
            const entries = pinned(runScript(RANKED));
            if (UPDATE_GOLDENS) {
                writeFileSync(RANKED_GOLDEN_PATH, JSON.stringify(entries, null, 2) + '\n');
                return;
            }
            const golden = JSON.parse(readFileSync(RANKED_GOLDEN_PATH, 'utf8')) as unknown[];
            expect(entries).toEqual(golden);
        });
    });
});
