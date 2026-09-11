import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import { emitMoveVfx, vfxHitsFromResults } from './combat-vfx';
import { EventBus, AppEvents } from '../../../events';
import { tileToWorld } from '../../../config/dungeon.config';
import type { CombatResult } from './combat-resolver';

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
