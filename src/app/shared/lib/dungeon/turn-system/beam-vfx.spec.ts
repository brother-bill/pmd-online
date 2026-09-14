import { vi } from 'vitest';

// Same reason as combat-vfx.spec.ts: EventBus wraps a Phaser emitter and the
// real bundle can't boot under jsdom. Always the shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import { beamGeometryFor, emitMoveVfx, vfxHitsFromResults } from './combat-vfx';
import { EventBus, AppEvents } from '../../../events';
import { tileToWorld } from '../../../config/dungeon.config';
import { BEAM_HOLD_MS, BEAM_WHIFF_TILES } from '../../../config/beam-vfx.config';
import { COLUMN_LIFT_TILES } from '../../../config/column-vfx.config';
import type { CombatResult } from './combat-resolver';

interface Emitted {
    event: string;
    data: Record<string, unknown>;
}

/** Capture every VFX emission for one call, in order. */
function captured(fn: () => void): Emitted[] {
    const events: Emitted[] = [];
    const spy = vi.spyOn(EventBus, 'emit').mockImplementation(((
        event: string,
        data: Record<string, unknown>,
    ) => {
        if (event === AppEvents.PLAY_BEAM || event === AppEvents.PLAY_PARTICLE) {
            events.push({ event, data });
        }
        return true;
    }) as never);
    fn();
    spy.mockRestore();
    return events;
}

const beams = (events: Emitted[]) =>
    events.filter(e => e.event === AppEvents.PLAY_BEAM).map(e => e.data);
const particles = (events: Emitted[]) =>
    events.filter(e => e.event === AppEvents.PLAY_PARTICLE).map(e => e.data);

/** One end of an emitted beam, as a tile. */
const tileAt = (data: Record<string, unknown>, end: 'from' | 'to') =>
    data[end] as { x: number; y: number } | undefined;

describe('A5 — the `beam` animation type', () => {
    it('casts ONE shaft to the furthest tile the move reached', () => {
        // Three victims down a corridor: the beam is one cast, not three.
        const events = captured(() =>
            emitMoveVfx(
                [
                    { x: 3, y: 5 },
                    { x: 6, y: 5 },
                    { x: 4, y: 5 },
                ].map(target => ({
                    particleKey: 'Signal_Beam',
                    animationType: 'beam',
                    beamKey: 'Beam',
                    attacker: { x: 2, y: 5 },
                    target,
                })),
            ),
        );
        const shafts = beams(events).filter(b => tileAt(b, 'from')?.x === 2);
        expect(shafts).toEqual([
            {
                key: 'Beam',
                from: { x: 2, y: 5 },
                to: { x: 6, y: 5 },
                column: false,
                holdMs: BEAM_HOLD_MS,
            },
        ]);
    });

    it('holds the Head on every nearer tile that was struck', () => {
        const events = captured(() =>
            emitMoveVfx(
                [
                    { x: 3, y: 5 },
                    { x: 6, y: 5 },
                ].map(target => ({
                    particleKey: 'Signal_Beam',
                    animationType: 'beam',
                    beamKey: 'Beam',
                    attacker: { x: 2, y: 5 },
                    target,
                })),
            ),
        );
        // A zero-length line lays no Body — the layout gives the Head alone.
        expect(beams(events)).toContainEqual({
            key: 'Beam',
            from: { x: 3, y: 5 },
            to: { x: 3, y: 5 },
            holdMs: BEAM_HOLD_MS,
        });
        // …and the furthest tile is not double-drawn: it already has the shaft.
        const onFurthest = beams(events).filter(
            b => tileAt(b, 'to')?.x === 6 && tileAt(b, 'from')?.x === 6,
        );
        expect(onFurthest).toEqual([]);
    });

    it('still plays the normal hit feedback on each struck tile', () => {
        const events = captured(() =>
            emitMoveVfx([
                {
                    particleKey: 'Flash_Cannon',
                    fallbackKey: 'Flash_Cannon.None',
                    animationType: 'beam',
                    beamKey: 'Beam',
                    attacker: { x: 2, y: 5 },
                    target: { x: 5, y: 5 },
                },
            ]),
        );
        expect(particles(events)).toEqual([
            {
                key: 'Flash_Cannon',
                fallbackKey: 'Flash_Cannon.None',
                beamFallback: undefined,
                mode: 'once',
                worldX: tileToWorld(5),
                worldY: tileToWorld(5),
            },
        ]);
    });

    it('a whiffed beam still fires down the facing', () => {
        const events = captured(() =>
            emitMoveVfx(
                [
                    {
                        particleKey: 'Aurora_Beam_Custom',
                        animationType: 'beam',
                        beamKey: 'Beam',
                        attacker: { x: 2, y: 5 },
                    },
                ],
                'right',
            ),
        );
        expect(beams(events)).toEqual([
            {
                key: 'Beam',
                from: { x: 2, y: 5 },
                to: { x: 2 + BEAM_WHIFF_TILES, y: 5 },
                column: false,
                holdMs: BEAM_HOLD_MS,
            },
        ]);
    });
});

describe('A5 — a beam riding a non-beam animation type', () => {
    it('Thunder drops its bolt straight onto the victim', () => {
        const events = captured(() =>
            emitMoveVfx([
                {
                    particleKey: 'Spark',
                    animationType: 'projectile',
                    beamKey: 'Lightning',
                    beamShape: 'column',
                    attacker: { x: 2, y: 5 },
                    target: { x: 7, y: 9 },
                },
            ]),
        );
        expect(beams(events)).toEqual([
            {
                key: 'Lightning',
                from: { x: 7, y: 9 - COLUMN_LIFT_TILES },
                to: { x: 7, y: 9 },
                column: true,
                holdMs: BEAM_HOLD_MS,
            },
        ]);
        // The projectile's own particle is untouched — the bolt is ADDED.
        expect(particles(events)).toHaveLength(1);
        expect(particles(events)[0]['mode']).toBe('to');
    });

    it('emits nothing extra for a move with no beam at all', () => {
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
        expect(beams(events)).toEqual([]);
    });
});

describe('A5 — the Electric beam fallback rides the particle event', () => {
    it('carries the geometry a client needs to draw it itself', () => {
        const events = captured(() =>
            emitMoveVfx([
                {
                    particleKey: 'Thunderbolt',
                    fallbackKey: 'Spark.None',
                    beamFallbackKey: 'Lightning',
                    animationType: 'projectile',
                    attacker: { x: 2, y: 2 },
                    target: { x: 5, y: 2 },
                },
            ]),
        );
        // Fired as a RIDER, not as a beam: whether this client's manifest has
        // `Thunderbolt` is answered at render time, per client (doc 30 §1.7).
        expect(beams(events)).toEqual([]);
        expect(particles(events)[0]['beamFallback']).toEqual({
            key: 'Lightning',
            from: { x: 2, y: 2 },
            to: { x: 5, y: 2 },
            column: false,
        });
    });
});

describe('A5 — the geometry is replayable on the wire', () => {
    it('vfxHitsFromResults carries all three beam fields', () => {
        const hits = vfxHitsFromResults([
            {
                hit: true,
                damage: 5,
                messages: [],
                targetDefeated: false,
                particleKey: 'Spark',
                particleFallbackKey: 'Spark.None',
                animationType: 'projectile',
                beamKey: 'Lightning',
                beamFallbackKey: 'Lightning',
                beamShape: 'column',
                attackerPosition: { x: 1, y: 1 },
                targetPosition: { x: 3, y: 1 },
            },
        ] as unknown as CombatResult[]);
        expect(hits[0]).toMatchObject({
            beamKey: 'Lightning',
            beamFallbackKey: 'Lightning',
            beamShape: 'column',
        });
    });

    it('keeps a beam-only result — a move can have no particle at all', () => {
        const hits = vfxHitsFromResults([
            {
                hit: true,
                damage: 5,
                messages: [],
                targetDefeated: false,
                beamKey: 'Beam',
                animationType: 'beam',
                attackerPosition: { x: 1, y: 1 },
                targetPosition: { x: 3, y: 1 },
            },
        ] as unknown as CombatResult[]);
        expect(hits).toHaveLength(1);
    });

    it('beamGeometryFor returns null when there is nothing to aim at', () => {
        expect(beamGeometryFor({})).toBeNull();
        expect(beamGeometryFor({ attacker: { x: 1, y: 1 } })).toBeNull();
        expect(beamGeometryFor({ beamShape: 'column', attacker: { x: 1, y: 1 } })).toBeNull();
    });
});
