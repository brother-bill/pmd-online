import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { KITCHEN_ACTIONS, SUPERSEDED_INTENT_KINDS, kitchenRunId } from './kitchen-protocol';

/**
 * The café's wire, pinned (doc 45 §3.3) — `protocol-surface.spec.ts`'s idea
 * for the `ck*` channel. Growth has to be a deliberate edit HERE rather than
 * a side effect somewhere else, and every action id has to fit Trystero's
 * 12-byte cap (a longer one is silently truncated into a collision).
 *
 * Source-scan for the kinds: they are type-level unions with no runtime
 * value to import.
 */
const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const SRC = join(nodeProcess?.cwd() ?? '', 'src/app');

const PINNED_ACTIONS = [
    'ckBye', 'ckFrame', 'ckHello', 'ckHist', 'ckHistReq', 'ckIntent', 'ckSnap', 'ckSnapReq',
];

const PINNED_KINDS = [
    // KitchenIntent (4): the whole of what a chef can press — R13 added the
    // chop stroke `st` (doc 45 §16.2), reliable and counted.
    'mv', 'ia', 'wk', 'st',
    // KitchenHostInput (18): what only the host injects into a frame —
    // the session's five, the run's nine (doc 45 §16.6; R18 hung the sign),
    // the Zosma café's two guests (doc 75 §3.5), and Dev tools → Café's two
    // (#4264 item 13), sent only while the host's Dev tools are open.
    'park', 'resume', 'release', 'hostChanged', 'handoff',
    'buy', 'layout', 'menu', 'radio', 'sign', 'open', 'next', 'retire', 'paused',
    'guest', 'guestGone',
    'devSpawn', 'devClose',
].sort();

describe('kitchen protocol surface (doc 45 §3.3)', () => {
    it('declares exactly the eight ck* actions, each inside the 12-byte id cap', () => {
        const ids = Object.values(KITCHEN_ACTIONS);
        expect([...ids].sort()).toEqual(PINNED_ACTIONS);
        expect(new Set(ids).size).toBe(ids.length);
        for (const action of ids) expect(new TextEncoder().encode(action).length).toBeLessThanOrEqual(12);
    });

    it('declares exactly the pinned intent and host-input kinds', () => {
        const source = readFileSync(join(SRC, 'features/restaurant/lib/kitchen/kitchen-protocol.ts'), 'utf8');
        const kinds = [...source.matchAll(/kind: '([a-zA-Z]+)'/g)].map(m => m[1]).sort();
        expect(kinds).toEqual(PINNED_KINDS);
    });

    it('supersedes only the movement and the work hold — a stroke is counted, never superseded', () => {
        expect([...SUPERSEDED_INTENT_KINDS].sort()).toEqual(['mv', 'wk']);
    });

    it('leaves the floor protocol alone — no ck* action or kitchen kind leaked into it', () => {
        const floor = readFileSync(join(SRC, 'features/multiplayer/lib/protocol.ts'), 'utf8');
        expect(floor).not.toMatch(/\bck[A-Z]/);
        expect(floor).not.toMatch(/kitchen/i);
    });

    it('derives a run id from the seed that fits the parse gate', () => {
        expect(kitchenRunId(0)).toBe('ck0');
        expect(kitchenRunId(-1)).toBe(`ck${(2 ** 32 - 1).toString(36)}`);
        expect(kitchenRunId(-1)).toMatch(/^ck[0-9a-z]{1,8}$/);
        expect(kitchenRunId(1)).not.toBe(kitchenRunId(2));
    });
});
