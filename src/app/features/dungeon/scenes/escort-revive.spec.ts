import { describe, expect, it, vi } from 'vitest';
import { DungeonScene } from './dungeon.scene';
import type { DungeonEntity } from '../lib/turn-system/entity-types';

/**
 * A Reviver Seed on a fainted escort client (Discord dec7, owner 2026-12-06):
 * the revived client counts as alive and comes along to the next floor.
 *
 * The engine half (the seed question, `onAllyRevived` after the revive) is
 * `ally-revive.spec.ts`; the ordered event, the carry and a puppet's replay
 * are `floor-escorts.spec.ts` and `floor-sync.service.spec.ts`. This file is
 * the scene between them: what it does with the revive, and that a solo
 * revived escort is in the carry the next floor spawns from.
 */

function call(scene: DungeonScene, method: string, ...args: unknown[]) {
    return (DungeonScene.prototype as unknown as Record<string, (...args: unknown[]) => unknown>)[method]
        .apply(scene, args);
}

function ally(id: string, hp: number): DungeonEntity {
    return {
        id,
        isAlly: true,
        stats: { hp, maxHp: 20, level: 8 },
        moves: ['Tackle'],
    } as unknown as DungeonEntity;
}

function scene(opts: { active: boolean; hosting: boolean; allies?: DungeonEntity[] }) {
    const hostReviveEscort = vi.fn();
    const addLocalMessage = vi.fn();
    const allyCarry = new Map<string, unknown>();
    const subject = Object.assign(Object.create(DungeonScene.prototype), {
        session: { isActive: () => opts.active },
        floorSync: { isHosting: () => opts.hosting, hostReviveEscort },
        turnEngine: { addLocalMessage, getPpSnapshot: () => undefined, getMoveLinks: () => undefined },
        playerAdapter: { stats: { hp: 30, maxHp: 30 }, moves: ['Tackle'] },
        entityGrid: { getAllAllies: () => opts.allies ?? [] },
        allyCarry,
        allyRoster: new Map(),
    }) as DungeonScene;
    return { subject, hostReviveEscort, addLocalMessage, allyCarry };
}

describe('a Reviver Seed on an escort client', () => {
    it('solo: says the job goes on, and the revived escort is carried to the next floor', () => {
        const escort = ally('escort-daily-escort', 20);
        const h = scene({ active: false, hosting: false, allies: [escort] });

        call(h.subject, 'escortRevived', escort);
        call(h.subject, 'captureCarryOver');

        expect(h.addLocalMessage).toHaveBeenCalledExactlyOnceWith('dungeon.log.mission.escort-revived');
        expect(h.hostReviveEscort).not.toHaveBeenCalled();
        expect(h.allyCarry.has(escort.id)).toBe(true);
    });

    it('a party floor host orders the revive with the escort\'s new HP', () => {
        const escort = ally('escort-daily-escort', 20);
        const h = scene({ active: true, hosting: true });

        call(h.subject, 'escortRevived', escort);

        expect(h.hostReviveEscort).toHaveBeenCalledExactlyOnceWith(escort.id, 20);
        expect(h.addLocalMessage).toHaveBeenCalledExactlyOnceWith('dungeon.log.mission.escort-revived');
    });

    it('a teammate who is not the host orders nothing: the host\'s event is the revive', () => {
        const h = scene({ active: true, hosting: false });

        call(h.subject, 'escortRevived', ally('escort-daily-escort', 20));

        expect(h.hostReviveEscort).not.toHaveBeenCalled();
    });

    it('a revived partner is not an escort: no line, nothing ordered', () => {
        const h = scene({ active: true, hosting: true });

        call(h.subject, 'escortRevived', ally('roster-7', 20));

        expect(h.addLocalMessage).not.toHaveBeenCalled();
        expect(h.hostReviveEscort).not.toHaveBeenCalled();
    });
});
