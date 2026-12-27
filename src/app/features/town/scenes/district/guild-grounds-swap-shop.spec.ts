import { afterEach, describe, expect, it, vi } from 'vitest';
import NORTH_MAP from '../../../../../../public/maps/north.json';
import EN from '../../../../../../public/i18n/en.json';
import NORTH_OBSTACLES from '../../../../../testing/fixtures/north-obstacles.json';
import { mapReach } from '../../../../../testing/station-reach';
import type { ObstacleFixture, PromptTarget } from '../../../../../testing/station-reach';
import { getPMDSpriteInfo } from '../../../../shared/lib/pokemon-data';
import { townsfolkFor } from '../../../../shared/config/town/townsfolk.config';
import { readDistrictMap } from '../../../../core/scenes/district-kit/district-map';
import type { MapPoint, TiledMapJson } from '../../../../core/scenes/district-kit/district-map';
import { SwapShopDialogComponent } from '../../ui/dialog/swap-shop-dialog/swap-shop-dialog.component';
import { ambientNpcInteractable, ambientNpcPlacements } from './district-props';
import { NORTH_DESCRIPTOR, NORTH_STATIONS } from './guild-grounds-stations';
import { GuildGroundsScene } from './guild-grounds.scene';
import { SQUARE_STATIONS } from '../hub-world/square-stations';

/**
 * Croagunk's Swap Shop behind the Guild Grounds' music stall (doc 88 §5, §8
 * EX-2c; owner 2026-12-21: "We should place croagunk behind one of the stalls
 * in the guild grounds ... maybe behind the stall where kricketune was?").
 *
 * Kricketune, whose stall it was, and Nosepass beside him stand on the verge
 * east of it, still talking. The general bars (approach, spacing, how much of
 * the counter's ground a townsfolk may take) are the district's own specs;
 * what the counter trades is `swap-shop.spec.ts`'s and the dialog's.
 */

vi.mock('phaser', async () => (await import('../../../../../testing/phaser.mock')).phaserModuleMock());

afterEach(() => vi.restoreAllMocks());

const FIXTURE = NORTH_OBSTACLES as ObstacleFixture;
const SHOP = NORTH_STATIONS.find(station => station.key === 'swapshop')!;

const marker = (name: string): MapPoint => {
    const point = FIXTURE.stations?.find(station => station.name === name);
    if (!point) throw new Error(`north.json no longer has a '${name}' point`);
    return { x: point.x, y: point.y };
};

const stations: PromptTarget[] = NORTH_STATIONS.map(station => ({ key: station.key, ...marker(station.anchor) }));
const drawn = ambientNpcPlacements(readDistrictMap(NORTH_MAP as unknown as TiledMapJson).npcs, stations, {
    hasSprite: species => getPMDSpriteInfo(species).hasSprite,
    minStationDistance: 24,
});
const targets: PromptTarget[] = [
    ...stations,
    ...drawn.flatMap(npc => {
        const row = ambientNpcInteractable(NORTH_DESCRIPTOR.key, 'north', npc, getPMDSpriteInfo(String(npc.props['species'])));
        return row ? [{ key: row.key, x: row.x, y: row.y }] : [];
    }),
];
const reach = mapReach(FIXTURE, marker(NORTH_DESCRIPTOR.spawns!['hub']));

describe("Croagunk's Swap Shop on the Guild Grounds", () => {
    it("is a counter keeper on PMDO's music stall, the relearner's shape on the north road", () => {
        const relearner = NORTH_STATIONS.find(station => station.key === 'relearner')!;
        const at = marker('music');
        const twin = marker(relearner.anchor);
        expect(SHOP).toMatchObject({ anchor: 'music', ...at, npcId: '0453', npcName: 'Croagunk', labelKey: 'story.swapshop.station' });
        expect(SHOP.swappable).toBeUndefined();
        const { keeperDy, front } = relearner.behindCounter!;
        expect(SHOP.behindCounter).toEqual({
            keeperDy,
            front: { ...front, x: front.x + at.x - twin.x, y: front.y + at.y - twin.y },
        });
        // His post is inside the counter: nobody walks round to him.
        expect(reach.standable(at)).toBe(false);
        expect(EN.story.swapshop.station).toBe('Swap Shop');
    });

    it('is offered from the road all along the counter, and the walk along the road ends on it', () => {
        for (let x = 224; x <= 271; x += 4) expect(reach.promptAt({ x, y: 172 }, targets), `x ${x}`).toBe('swapshop');
        const along = reach.walk({ x: 162, y: 190 }, { x: 248, y: 190 });
        expect(along.arrived).toBe(true);
        const up = reach.walk(along.end, marker('music'));
        expect(reach.promptAt(up.end, targets)).toBe('swapshop');
    });

    it('keeps Kricketune and Nosepass: neighbors on the verge east of the stall, talking, off the road', () => {
        const [kricketune, nosepass] = ['Music_Owner', 'Locator_Owner'].map(name => drawn.find(npc => npc.name === name)!);
        expect({ x: kricketune.x, y: kricketune.y }).toEqual({ x: 304, y: 176 });
        expect({ x: nosepass.x, y: nosepass.y }).toEqual({ x: 328, y: 176 });
        for (const [npc, lines] of [[kricketune, 3], [nosepass, 3]] as const) {
            expect(reach.standable(npc), npc.name).toBe(true);
            const row = townsfolkFor('north', { name: npc.name, species: String(npc.props['species']) });
            expect(row?.response).toEqual({
                kind: 'talk',
                lines: Array.from({ length: lines }, (_, i) => `story.townsfolk.north.${npc.name}.${i + 1}`),
            });
            expect(reach.promptSpot(targets.find(target => target.key.endsWith(`:${npc.name}`))!.key, targets), npc.name).not.toBeNull();
        }
        // The stall is not a music stall any more, so Nosepass's complaint is about the musician.
        expect(EN.story.townsfolk.north.Locator_Owner['3']).not.toMatch(/stall/i);
    });

    it('opens the swap counter on [E], and nothing when the visit ended while it loaded', async () => {
        const press = async (active: boolean) => {
            const open = vi.fn();
            const scene = { scene: { isActive: () => active }, openSimpleDialog: open };
            await (GuildGroundsScene.prototype as unknown as { openStation(this: object, key: string): Promise<void> })
                .openStation.call(scene, 'swapshop');
            return open;
        };
        expect(await press(true)).toHaveBeenCalledExactlyOnceWith(SwapShopDialogComponent);
        expect(await press(false)).not.toHaveBeenCalled();
    });

    it('is not in the square', () => {
        expect(SQUARE_STATIONS.map(station => station.npcName)).not.toContain('Croagunk');
        expect(SQUARE_STATIONS.map(station => String(station.key))).not.toContain('swapshop');
    });
});
