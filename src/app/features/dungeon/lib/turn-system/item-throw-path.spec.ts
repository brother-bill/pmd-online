import { vi } from 'vitest';
// The owner handler shares this path in Angular's bundled spec graph.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { getItemDef, ITEM_REGISTRY, isThrowOnlyItem } from '../../../../shared/config/item-registry';
import { DIRECTION_OFFSETS } from '../../../../shared/lib/grid/grid-util';
import { itemThrowPath } from './item-throw-path';
import type { DungeonEntity } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';

function enemy(id: string, x: number, y: number, extra: Partial<DungeonEntity> = {}): DungeonEntity {
    return { id, position: { x, y }, stats: { hp: 50 }, isPlayer: false, isAlly: false,
        ...extra } as DungeonEntity;
}
function context(enemies: DungeonEntity[], isWalkable = (_pos: GridPosition) => true) {
    return {
        getAllEnemies: () => enemies,
        getEntityAt: (pos: GridPosition) => enemies.find(e => e.position.x === pos.x && e.position.y === pos.y),
        isWalkable,
    };
}
const from = { x: 10, y: 10 };
const ammunition = Object.values(ITEM_REGISTRY).filter(isThrowOnlyItem);

describe('ammunition auto-aim', () => {
    it('derives every weapon from registry capabilities, excluding Poké and edible seeds', () => {
        // The ammunition ladder, cheapest to dearest (catalogue pass
        // 2026-09-20 added the two ENDS: Geo Pebble and Golden Thorn).
        expect([...ammunition].map(item => item.id).sort()).toEqual([
            'cacnea_spike',
            'corsola_twig',
            'geo_pebble',
            'golden_thorn',
            'gravelerock',
            'iron_thorn',
            'silver_spike',
            'stick',
        ]);
        // Poké is a currency pile and a Blast Seed is eaten as well as
        // thrown — neither is throw-ONLY, which is what this derivation is.
        expect(isThrowOnlyItem(getItemDef('blast_seed')!)).toBe(false);
        expect(ammunition.map(item => item.id)).not.toContain('poke_money');
    });

    for (const def of ammunition) {
        it(`${def.name} hits an off-axis enemy and chooses the nearest ahead`, () => {
            const nearest = enemy('nearest', 12, 11);
            const farther = enemy('farther', 14, 9);
            const behind = enemy('behind', 9, 10);
            const result = itemThrowPath(def, from, 'right', 'player', context([farther, behind, nearest]));
            expect(result.targets).toContain(nearest);
            expect(result.targets).not.toContain(behind);
        });

        it(`${def.name} rejects side/behind, dead, allied, passive and out-of-range targets`, () => {
            const ignored = [enemy('side', 10, 9), enemy('behind', 9, 10),
                enemy('far', 30, 11), enemy('dead', 11, 11, { stats: { hp: 0 } as DungeonEntity['stats'] }),
                enemy('ally', 11, 11, { isAlly: true }), enemy('peer', 11, 11, { isRemotePeer: true }),
                enemy('shopkeeper', 11, 11, { isPassive: true })];
            const result = itemThrowPath(def, from, 'right', 'player', context(ignored));
            expect(result.targets).toEqual([]);
            expect(result.landing).toEqual({ x: 10 + def.throwable!.range!, y: 10 });
        });
    }

    for (const [direction, offset] of Object.entries(DIRECTION_OFFSETS)) {
        it(`aims in the ${direction} cone`, () => {
            const target = enemy('target', from.x + offset.x * 3 + offset.y,
                from.y + offset.y * 3 - offset.x);
            expect(itemThrowPath(getItemDef('gravelerock')!, from,
                direction as keyof typeof DIRECTION_OFFSETS, 'player', context([target])).targets).toEqual([target]);
        });
    }

    it('breaks equal-distance ties by entity id regardless of iteration order', () => {
        const a = enemy('a', 12, 11);
        const b = enemy('b', 12, 9);
        const def = getItemDef('gravelerock')!;
        expect(itemThrowPath(def, from, 'right', 'player', context([a, b])).targets).toEqual([a]);
        expect(itemThrowPath(def, from, 'right', 'player', context([b, a])).targets).toEqual([a]);
    });

    it('lobs over walls but keeps straight ammunition blocked', () => {
        const target = enemy('target', 13, 11);
        const ctx = context([target], pos => pos.x !== 11);
        expect(itemThrowPath(getItemDef('gravelerock')!, from, 'right', 'player', ctx).targets).toEqual([target]);
        expect(itemThrowPath(getItemDef('iron_thorn')!, from, 'right', 'player', ctx).targets).toEqual([]);
    });

    for (const id of ['gravelerock', 'geo_pebble', 'gone_pebble']) {
        it(`${id} goes over a teammate to the foe behind, with no Gap Prober`, () => {
            const target = enemy('target', 12, 10);
            for (const body of [{ isAlly: true }, { isPlayer: true, isRemotePeer: true }]) {
                const ctx = context([enemy('mate', 11, 10, body), target]);
                expect(itemThrowPath(getItemDef(id)!, from, 'right', 'player', ctx).targets).toEqual([target]);
            }
        });
    }

    it('a lob with no foe ahead lands past the teammate instead of hitting them', () => {
        const result = itemThrowPath(getItemDef('gravelerock')!, from, 'right', 'player',
            context([enemy('mate', 11, 10, { isAlly: true })]));
        expect(result.targets).toEqual([]);
        expect(result.landing).toEqual({ x: 15, y: 10 });
    });

    it('a teammate still stops a straight throw, unless the thrower has Gap Prober', () => {
        const mate = enemy('mate', 11, 10, { isAlly: true });
        const target = enemy('target', 12, 10);
        const stick = getItemDef('stick')!;
        const ctx = context([mate, target]);
        expect(itemThrowPath(stick, from, 'right', 'player', ctx).targets).toEqual([mate]);
        expect(itemThrowPath(stick, from, 'right', 'player', ctx, false, { gapProber: true }).targets)
            .toEqual([target]);
    });

    it('pierces enemies beyond the auto-aimed target', () => {
        const near = enemy('near', 12, 11);
        const far = enemy('far', 14, 12);
        const result = itemThrowPath(getItemDef('silver_spike')!, from, 'right', 'player', context([far, near]));
        expect(result.targets).toEqual([near, far]);
        expect(result.landing).toEqual({ x: 20, y: 15 });
    });

    it('keeps berries and seeds on the facing line for deliberate supportive throws', () => {
        const offAxis = enemy('off-axis', 12, 11);
        expect(itemThrowPath(getItemDef('oran_berry')!, from, 'right', 'player', context([offAxis])).targets).toEqual([]);
    });
});

/**
 * A thrown item has no traversal of its own: it stops at the first wall
 * whoever throws it (EoS drops an item that hits a wall). A MOVE from a
 * Ghost in the rock reaches the Ghost beside it (wall-walker-reach.spec.ts);
 * a stone it throws does not.
 */
describe('thrown items and walls', () => {
    const stick = getItemDef('stick')!;
    const walls = new Set(['10,10', '11,10']);
    const open = (pos: GridPosition) => !walls.has(`${pos.x},${pos.y}`);

    it('a throw from inside a wall stops at the next wall tile, missing the body in it', () => {
        const inRock = enemy('in-rock', 11, 10);
        const result = itemThrowPath(stick, from, 'right', 'player', context([inRock], open));
        expect(result.targets).toEqual([]);
        expect(result.path).toEqual([from]);
    });

    it('a throw from inside a wall still reaches a foe on the open floor in front of it', () => {
        const onFloor = enemy('on-floor', 11, 10);
        const single = new Set(['10,10']);
        const result = itemThrowPath(stick, from, 'right', 'player',
            context([onFloor], pos => !single.has(`${pos.x},${pos.y}`)));
        expect(result.targets).toEqual([onFloor]);
    });
});
