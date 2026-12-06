import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { emitMoveVfx, emitStrikeSfx, strikeSfxFromResults, vfxHitsFromResults } from './combat-vfx';
import { EventBus, AppEvents } from '../../../../shared/events';
import { tileToWorld } from '../../../../shared/config/dungeon-grid/dungeon.config';
import { resultImpactDelayMs, type CombatResult } from './combat-resolver';
import { logLine } from '../../../../shared/lib/log-line/log-line';
import { getPMDMove } from '../../../../shared/lib/pokemon-data';

/** Capture PLAY_PARTICLE emissions for one call. */
function captured(fn: () => void): object[] {
    const events: object[] = [];
    const spy = vi.spyOn(EventBus, 'emit').mockImplementation(((event: string, data: object) => {
        if (event === AppEvents.PLAY_PARTICLE) events.push(data);
        return true;
    }) as never);
    fn();
    spy.mockRestore();
    return events;
}

describe('combat-vfx — the one VFX emitter (local + peer replay parity)', () => {
    it('extracts only particle-carrying results with their geometry', () => {
        const results = [
            {
                hit: true,
                damage: 5,
                messages: [],
                targetDefeated: false,
                particleKey: 'Ember',
                animationType: 'projectile',
                attackerPosition: { x: 1, y: 2 },
                targetPosition: { x: 4, y: 2 },
            },
            { hit: false, damage: 0, messages: [], targetDefeated: false },
        ] as unknown as CombatResult[];
        const hits = vfxHitsFromResults(results);
        expect(hits).toEqual([
            {
                particleKey: 'Ember',
                animationType: 'projectile',
                attacker: { x: 1, y: 2 },
                target: { x: 4, y: 2 },
            },
        ]);
    });

    it('projectile with a target travels attacker→target in world coords', () => {
        const events = captured(() =>
            emitMoveVfx([
                {
                    particleKey: 'Ember',
                    animationType: 'projectile',
                    attacker: { x: 1, y: 2 },
                    target: { x: 4, y: 2 },
                },
            ]),
        );
        expect(events).toEqual([
            {
                key: 'Ember',
                // Faces the line it flies (particle-orientation.ts).
                direction: 'right',
                mode: 'to',
                worldX: tileToWorld(1),
                worldY: tileToWorld(2),
                targetWorldX: tileToWorld(4),
                targetWorldY: tileToWorld(2),
            },
        ]);
    });

    it('projectile whiff still flies 3 tiles along the facing', () => {
        const events = captured(() =>
            emitMoveVfx(
                [{ particleKey: 'Ember', animationType: 'projectile', attacker: { x: 1, y: 2 } }],
                'right',
            ),
        );
        expect(events).toEqual([
            {
                key: 'Ember',
                mode: 'to',
                worldX: tileToWorld(1),
                worldY: tileToWorld(2),
                direction: 'right',
                distanceTiles: 3,
            },
        ]);
    });

    it('melee bursts once at the TARGET; special at the ATTACKER; status prefers target', () => {
        const events = captured(() =>
            emitMoveVfx([
                {
                    particleKey: 'Scratch',
                    animationType: 'melee',
                    attacker: { x: 0, y: 0 },
                    target: { x: 1, y: 0 },
                },
                { particleKey: 'Growl', animationType: 'special', attacker: { x: 0, y: 0 } },
                {
                    particleKey: 'Leer',
                    animationType: 'status',
                    attacker: { x: 0, y: 0 },
                    target: { x: 2, y: 0 },
                },
            ]),
        ) as { key: string; worldX: number }[];
        expect(events.map(e => [e.key, e.worldX])).toEqual([
            ['Scratch', tileToWorld(1)],
            ['Growl', tileToWorld(0)],
            ['Leer', tileToWorld(2)],
        ]);
    });

    it('an area special casts ONCE at the attacker and plays on every body it reached', () => {
        // Powder Snow across the room (owner 2026-10-30: the whole team was
        // hit with nothing drawn on any of them; the cast stacked one copy per
        // target on the attacker's tile instead).
        const attacker = { x: 5, y: 5 };
        const snow = (target?: { x: number; y: number }) => ({
            particleKey: 'Icy_Wind',
            fallbackKey: 'Ice_Pieces.None',
            animationType: 'special',
            attacker,
            target,
        });
        const events = captured(() =>
            emitMoveVfx([snow({ x: 1, y: 5 }), snow({ x: 9, y: 2 }), snow({ x: 6, y: 6 }), snow(attacker), snow()]),
        ) as { key: string; fallbackKey: string; mode: string; worldX: number; worldY: number }[];
        expect(events.map(e => [e.key, e.mode, e.worldX, e.worldY])).toEqual([
            ['Icy_Wind', 'once', tileToWorld(5), tileToWorld(5)],
            ['Icy_Wind', 'once', tileToWorld(1), tileToWorld(5)],
            ['Icy_Wind', 'once', tileToWorld(9), tileToWorld(2)],
            ['Icy_Wind', 'once', tileToWorld(6), tileToWorld(6)],
        ]);
        expect(events.every(e => e.fallbackKey === 'Ice_Pieces.None')).toBe(true);
    });

    it('two area casts from different attackers in one call each play once', () => {
        const events = captured(() =>
            emitMoveVfx([
                { particleKey: 'Earthquake', animationType: 'special', attacker: { x: 0, y: 0 } },
                { particleKey: 'Earthquake', animationType: 'special', attacker: { x: 0, y: 0 } },
                { particleKey: 'Earthquake', animationType: 'special', attacker: { x: 3, y: 0 } },
            ]),
        ) as { worldX: number }[];
        expect(events.map(e => e.worldX)).toEqual([tileToWorld(0), tileToWorld(3)]);
    });

    it('a melee whiff bursts on the tile that was swung at', () => {
        const events = captured(() =>
            emitMoveVfx(
                [{ particleKey: 'Scratch', animationType: 'melee', attacker: { x: 4, y: 4 } }],
                'up-left',
            ),
        );
        expect(events).toEqual([
            {
                key: 'Scratch',
                direction: 'up-left',
                mode: 'once',
                worldX: tileToWorld(3),
                worldY: tileToWorld(3),
            },
        ]);
    });

    it('a melee whiff with no known facing emits nothing (no tile to aim at)', () => {
        const events = captured(() =>
            emitMoveVfx([
                { particleKey: 'Scratch', animationType: 'melee', attacker: { x: 0, y: 0 } },
            ]),
        );
        expect(events).toEqual([]);
    });

    it('an unknown/missing animationType still bursts once (never invisible)', () => {
        const events = captured(() =>
            emitMoveVfx([
                // no animationType at all
                { particleKey: 'Mystery', attacker: { x: 1, y: 1 }, target: { x: 2, y: 1 } },
                // an unmapped future type
                {
                    particleKey: 'Weird',
                    animationType: 'beam-sweep',
                    attacker: { x: 3, y: 3 },
                },
            ]),
        );
        expect(events).toEqual([
            {
                key: 'Mystery',
                direction: 'right',
                mode: 'once',
                worldX: tileToWorld(2),
                worldY: tileToWorld(1),
            },
            {
                key: 'Weird',
                mode: 'once',
                worldX: tileToWorld(3),
                worldY: tileToWorld(3),
            },
        ]);
    });
});

/**
 * Where a move's particle plays, from its move data (owner 2026-11-03:
 * Growl played over the Pokémon it lowered, not the one growling).
 */
describe('combat-vfx — the move VFX anchor', () => {
    const user = { x: 2, y: 2 };
    const foes = [{ x: 3, y: 2 }, { x: 2, y: 5 }];
    /** The hits the resolver would hand over for `name` against each foe. */
    function hitsFor(name: string, targets = foes) {
        const move = getPMDMove(name);
        const results = targets.map(target => ({
            hit: true,
            damage: 0,
            messages: [],
            targetDefeated: false,
            particleKey: move.particleKey,
            animationType: move.animationType,
            vfxAnchor: move.vfxAnchor,
            attackerPosition: { ...user },
            targetPosition: { ...target },
        })) as unknown as CombatResult[];
        return vfxHitsFromResults(results);
    }

    it('reads the anchor off the move data: area and sound status moves anchor on the user', () => {
        for (const name of ['Growl', 'Spore', 'Sticky Web', 'Roar', 'Screech', 'Sweet Scent', 'Rain Dance']) {
            expect(getPMDMove(name).vfxAnchor, name).toBe('user');
        }
        // Aimed status, self buffs, and every attack keep their own anchor.
        // Leer and Tail Whip are aimed: Explorers' range for both is the foe in front.
        for (const name of ['Hypnosis', 'Leer', 'Tail Whip', 'Swords Dance', 'Thunder Wave', 'Tackle', 'Ember', 'Fling']) {
            expect(getPMDMove(name).vfxAnchor, name).toBeUndefined();
        }
    });

    it('Growl plays ONCE on the user and never on the Pokémon it reached', () => {
        const events = captured(() => emitMoveVfx(hitsFor('Growl')));
        expect(events).toEqual([
            expect.objectContaining({ key: 'Growl', mode: 'once', worldX: tileToWorld(2), worldY: tileToWorld(2) }),
        ]);
    });

    it('a projectile still travels to its target and a contact move still lands on it', () => {
        const [ember] = captured(() => emitMoveVfx(hitsFor('Ember', [foes[0]]))) as Record<string, unknown>[];
        expect(ember).toMatchObject({
            mode: 'to',
            worldX: tileToWorld(2),
            targetWorldX: tileToWorld(3),
            targetWorldY: tileToWorld(2),
        });
        const [tackle] = captured(() => emitMoveVfx(hitsFor('Tackle', [foes[0]]))) as Record<string, unknown>[];
        expect(tackle).toMatchObject({ mode: 'once', worldX: tileToWorld(3), worldY: tileToWorld(2) });
    });
});

/**
 * Doc 51 §2: a strike's sounds ride the wire with it, so an observer plays
 * the attacker's hit/miss/crit at its hit frame instead of only `use`. The
 * attacker's engine and the observer's replay both play through
 * `emitStrikeSfx`, so these are one implementation's tests.
 */
describe('combat-vfx — strike sounds (attacker and observer parity)', () => {
    function result(overrides: Partial<CombatResult> = {}): CombatResult {
        return {
            hit: true, damage: 10, messages: [], targetDefeated: false,
            targetPosition: { x: 4, y: 1 }, ...overrides,
        };
    }

    /** Every PLAY_BATTLE_SFX, stamped with the fake time it played at. */
    function sounds(fn: () => void, runForMs = 5000): { at: number; data: object }[] {
        const played: { at: number; data: object }[] = [];
        const start = Date.now();
        const spy = vi.spyOn(EventBus, 'emit').mockImplementation(((event: string, data: object) => {
            if (event === AppEvents.PLAY_BATTLE_SFX) played.push({ at: Date.now() - start, data });
            return true;
        }) as never);
        fn();
        vi.advanceTimersByTime(runForMs);
        spy.mockRestore();
        return played;
    }

    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('a landed projectile: its effectiveness, its impact, and a critical timed to its own impact', () => {
        const shot = result({
            isCritical: true,
            messages: [logLine('dungeon.log.combat.super-effective')],
            animationType: 'projectile',
            attackerPosition: { x: 1, y: 1 },
        });
        const impactMs = resultImpactDelayMs(shot);
        expect(impactMs).toBeGreaterThan(0);
        expect(strikeSfxFromResults([shot])).toEqual({
            outcome: 'hit', eff: 1.4, impactMs, critMs: impactMs,
        });
    });

    it('a whiff at a target is a miss; a strike at nothing has no outcome at all', () => {
        expect(strikeSfxFromResults([result({ hit: false, damage: 0 })])).toEqual({ outcome: 'miss' });
        expect(strikeSfxFromResults([result({ hit: false, damage: 0, targetPosition: undefined })])).toEqual({});
        expect(strikeSfxFromResults([])).toEqual({});
    });

    it('a landed hit beats a whiff, and a not-very-effective one says so', () => {
        const sfx = strikeSfxFromResults([
            result({ hit: false, damage: 0 }),
            result({ messages: [logLine('dungeon.log.combat.not-very-effective')] }),
        ]);
        expect(sfx).toEqual({ outcome: 'hit', eff: 0.7 });
    });

    it('plays use now, the hit at impact and the critical once', () => {
        const played = sounds(() =>
            emitStrikeSfx({ outcome: 'hit', eff: 1.4, impactMs: 200, critMs: 200 }, 'Ember'),
        );
        expect(played).toEqual([
            { at: 0, data: { kind: 'use', moveName: 'Ember' } },
            { at: 200, data: { kind: 'hit', effectiveness: 1.4 } },
            { at: 200, data: { kind: 'critical' } },
        ]);
    });

    it('plays a melee hit and a miss at once, and a neutral hit at effectiveness 1', () => {
        expect(sounds(() => emitStrikeSfx({ outcome: 'hit' }, 'Tackle'))).toEqual([
            { at: 0, data: { kind: 'use', moveName: 'Tackle' } },
            { at: 0, data: { kind: 'hit', effectiveness: 1 } },
        ]);
        expect(sounds(() => emitStrikeSfx({ outcome: 'miss' }, 'Tackle'))).toEqual([
            { at: 0, data: { kind: 'use', moveName: 'Tackle' } },
            { at: 0, data: { kind: 'miss' } },
        ]);
    });

    it('what the attacker derives is what the observer plays: the JSON round trip changes nothing', () => {
        const results = [
            result({ isCritical: true, animationType: 'projectile', attackerPosition: { x: 1, y: 1 } }),
        ];
        const local = sounds(() => emitStrikeSfx(strikeSfxFromResults(results), 'Ember'));
        const wire = JSON.parse(JSON.stringify(strikeSfxFromResults(results)));
        const remote = sounds(() => emitStrikeSfx(wire, 'Ember'));
        expect(remote).toEqual(local);
        expect(local.map(s => (s.data as { kind: string }).kind)).toEqual(['use', 'hit', 'critical']);
    });
});
