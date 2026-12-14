import { describe, expect, it } from 'vitest';
import { TerrainType } from '../../../shared/lib/floor-generator';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { buildBossArena } from '../lib/boss/boss-arena-builder';
import { bossCutsceneCenter, bossCutsceneTile } from '../lib/boss/boss-cutscene-staging';
import { hidingStepAfter, reachesPeek } from '../lib/boss/hiding-floor';
import { OGERPON_FIRST, OGERPON_REVISIT } from '../scenes/keeper-scenes.act4';
import { introBlock, isKeeperDirection, keeperSceneKeys } from '../scenes/keeper-scene';
import { floorEncounterBeats } from '../scenes/floor-encounter';
import { HIDING_FLOORS, hidingFloorFor } from './hiding-floor.config';
import { bossEncounter, bossHidingPeeks, bossStoryBeatOf } from './boss-encounters.config';
import en from '../../../../../public/i18n/en.json';

/**
 * The arenas that hide their boss (doc 71 §15 item 7): every row's peeks
 * stand on the arena's floor, apart, the last on the boss's own tile, and
 * its Keeper scene has a block for each.
 */

const isFloor = (arena: ReturnType<typeof buildBossArena>, at: { x: number; y: number }): boolean =>
    arena.tiles[at.x]?.[at.y]?.terrain_flags.terrain_type === TerrainType.TERRAIN_NORMAL;

function lookup(key: string): unknown {
    return key.split('.').reduce<unknown>((node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined), en);
}

describe('hiding-floor.config', () => {
    it('hides Ogerpon only, in Uproar Forest', () => {
        expect(Object.keys(HIDING_FLOORS)).toEqual(['uproar-forest']);
        expect(hidingFloorFor('uproar-forest')).toBe(HIDING_FLOORS['uproar-forest']);
        expect(hidingFloorFor('crystal-cave-depths')).toBeNull();
        expect(hidingFloorFor(null)).toBeNull();
        expect(getDungeonById('uproar-forest')?.boss.species).toBe('Ogerpon');
    });

    for (const [dungeonId, row] of Object.entries(HIDING_FLOORS)) {
        describe(dungeonId, () => {
            const def = getDungeonById(dungeonId);
            const arena = buildBossArena(def?.boss.count ?? 1);

            it('is a lone guardian’s arena with three peeks on its floor, none where the party comes in', () => {
                expect(def).toBeDefined();
                expect(def?.boss.count ?? 1).toBe(1);
                expect(row.peeks).toHaveLength(3);
                for (const peek of row.peeks) {
                    expect(isFloor(arena, peek), `${peek.x},${peek.y}`).toBe(true);
                    for (const slot of arena.partySpawns) expect(reachesPeek(slot, peek), `${slot.x},${slot.y}`).toBe(false);
                }
            });

            it('puts the peeks apart, so each one is a walk across the floor', () => {
                row.peeks.forEach((peek, i) => {
                    for (const other of row.peeks.slice(i + 1)) expect(reachesPeek(other, peek)).toBe(false);
                });
                // Standing at one never counts for the next.
                for (let step = 0; step < row.peeks.length - 1; step++) {
                    expect(hidingStepAfter(row, step + 1, [row.peeks[step]])).toBe(step + 1);
                }
            });

            it('ends on the boss’s own tile, so the intro begins where it always does', () => {
                expect(row.peeks[row.peeks.length - 1]).toEqual(bossCutsceneTile(arena));
                expect(row.peeks[row.peeks.length - 1]).toEqual(arena.bossSpawns[0]);
                expect(bossCutsceneCenter(arena)).not.toEqual(row.peeks[row.peeks.length - 1]);
            });

            it('has one peek block a tile in its first-visit Keeper scene, each with a line in English', () => {
                const peeks = bossHidingPeeks(dungeonId);
                expect(peeks).toHaveLength(row.peeks.length);
                expect(bossStoryBeatOf(dungeonId)).not.toBeNull();
                for (const peek of peeks ?? []) {
                    const lines = floorEncounterBeats(peek).filter(entry => !isKeeperDirection(entry));
                    expect(lines.length).toBeGreaterThan(0);
                }
                for (const key of keeperSceneKeys(bossEncounter(dungeonId).story!.first)) {
                    expect(typeof lookup(key), key).toBe('string');
                }
            });
        });
    }

    it('moves the narrated peeks out of Ogerpon’s intro, three lines for three peeks, and keeps them off the revisit', () => {
        const intro = JSON.stringify(OGERPON_FIRST.intro);
        expect(intro).not.toContain('.hide.');
        expect(intro).not.toContain('maskBush');
        expect(OGERPON_FIRST.peeks?.map(peek => JSON.stringify(peek).match(/hide\.(\d)/)?.[1])).toEqual(['0', '1', '2']);
        expect(OGERPON_REVISIT.peeks).toBeUndefined();
        // Each peek is the mask's clack (silent until its sound ships), then one line.
        for (const peek of OGERPON_FIRST.peeks ?? []) {
            const beats = floorEncounterBeats(peek);
            expect(beats.filter(entry => !isKeeperDirection(entry))).toHaveLength(1);
            expect(isKeeperDirection(beats[beats.length - 1])).toBe(false);
            for (const entry of beats) if (isKeeperDirection(entry)) expect('sfx' in entry).toBe(true);
        }
    });

    it('says the peeks at the start of the intro only when the floor could not play them', () => {
        expect(introBlock({ peeksPlayed: true }, OGERPON_FIRST)).toBe(OGERPON_FIRST.intro);
        const told = introBlock({}, OGERPON_FIRST);
        expect(told).toEqual([...(OGERPON_FIRST.peeks ?? []).flat(), ...OGERPON_FIRST.intro]);
        // The bush is laid once, before the first line, as the intro laid it before.
        expect(told[0]).toEqual({ prop: 'maskBush' });
        // A scene with no peeks is its intro either way.
        expect(introBlock({}, OGERPON_REVISIT)).toBe(OGERPON_REVISIT.intro);
    });
});
