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
import { resolvePartyStrike, type PartyStrikeIntent } from './party-strike-resolver';
import { seedGameplayRng } from '../../../../shared/lib/util/rng';
import type { GridPosition } from '../../../../shared/types/grid';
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

describe('party strike golden (doc 55 §4.3)', () => {
    function runScript(): unknown[] {
        // A host stream that is already seeded, as a real floor's is — the
        // peer's actions must resolve the same whatever it holds.
        seedGameplayRng(0xc0ffee);
        const world = partyStrikeWorld({ ...SHEET, level: 1 });
        const fold = applyCombatSheet(world.mirror, SHEET, RUN_CAP);
        world.enemies.push(makeEnemy('enemy-2', 'Geodude', { x: 3, y: 1 }));
        const entries: unknown[] = [{ fold }];
        for (const step of SCRIPT) {
            if (step.at) world.mirror.position = step.at;
            if (step.confused) applyCombatSheet(world.mirror, { statuses: ['confusion'] });
            const outcome = resolvePartyStrike(world.ctx, world.mirror, step.intent, {
                floorSeed: FLOOR_SEED,
                seq: step.seq,
            });
            entries.push({
                seq: step.seq,
                intent: step.intent,
                outcome,
                mirrorHp: world.mirror.stats.hp,
                enemies: world.enemies.map(e => ({ id: e.id, hp: e.stats.hp })),
            });
        }
        return entries;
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
        const entries = JSON.parse(
            JSON.stringify(runScript(), (key, value: unknown) => {
                if (key === 'logTo') return undefined;
                return isPinnedRef(value) ? value.name : value;
            }),
        ) as unknown[];
        if (UPDATE_GOLDENS) {
            writeFileSync(GOLDEN_PATH, JSON.stringify(entries, null, 2) + '\n');
            return;
        }
        // If this fails after an intended combat change, review the fixture
        // diff and commit it — that IS the review.
        const golden = JSON.parse(readFileSync(GOLDEN_PATH, 'utf8')) as unknown[];
        expect(entries).toEqual(golden);
    });
});
