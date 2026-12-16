import { afterEach, describe, expect, it, vi } from 'vitest';
import NORTH_MAP from '../../../../../../public/maps/north.json';
import EN from '../../../../../../public/i18n/en.json';
import NORTH_OBSTACLES from '../../../../../testing/fixtures/north-obstacles.json';
import SQUARE_V5 from '../../../../../testing/fixtures/square-v5.json';
import { mapReach } from '../../../../../testing/station-reach';
import type { ObstacleFixture, PromptTarget } from '../../../../../testing/station-reach';
import { getPMDSpriteInfo } from '../../../../shared/lib/pokemon-data';
import { townsfolkFor } from '../../../../shared/config/town/townsfolk.config';
import { HUB_CAST, HUB_CHATTER } from '../../../../shared/config/town/hub-chatter';
import { readDistrictMap } from '../../../../core/scenes/district-kit/district-map';
import type { MapPoint, TiledMapJson } from '../../../../core/scenes/district-kit/district-map';
import { sitterInteractable } from '../../../../core/scenes/district-kit/district-interactables';
import { stationSitterPoint } from '../../../../core/scenes/district-kit/district-stations';
import type { DistrictStationDef } from '../../../../core/scenes/district-kit/district-stations';
import { ambientNpcInteractable, ambientNpcPlacements } from './district-props';
import { poiInspectInteractable, resolvePoiAnchor } from './district-poi';
import { GUILD_GROUNDS_POIS, GUILD_GROUNDS_POI_TOWNSFOLK } from './guild-grounds-pois';
import { NORTH_DESCRIPTOR, NORTH_STATIONS, STUDIO_GREETINGS } from './guild-grounds-stations';
import { DistrictScene } from './district.scene';
import { GuildGroundsScene } from './guild-grounds.scene';
import { SQUARE_TOWNSFOLK } from '../hub-world/square-pois';
import { squareV5Layout } from '../hub-world/square-layout';
import { parseSquareV5Contract } from '../hub-world/square-v5-contract';

/**
 * Smeargle's Look Studio on the Guild Grounds' stall row (owner 2026-11-22:
 * "Their booth looks like ampharos … potentially even change the building
 * or move it to the north room as another booth";
 * `records/handoffs/2026-11-22-smeargle-building.md`, option b).
 *
 * The studio is a counter keeper on PMDO's `swap` stall, and `[E]` across
 * the counter is one greeting with his face and then the player's own card,
 * open in Edit look (`DistrictScene.visitLookStudio`). The square keeps no
 * second Smeargle, and the counter he stood behind there is left empty for
 * the keeper it was drawn for. Sableye, whose stall it was, stands on the
 * road beside the row. The whole press in a browser is the e2e
 * `smeargle-studio.spec.ts`; Edit look itself is the player card's specs.
 */

vi.mock('phaser', async () => (await import('../../../../../testing/phaser.mock')).phaserModuleMock());

afterEach(() => vi.restoreAllMocks());

const FIXTURE = NORTH_OBSTACLES as ObstacleFixture;
const STUDIO = NORTH_STATIONS.find(station => station.key === 'studio')!;

const marker = (name: string): MapPoint => {
    const point = FIXTURE.stations?.find(station => station.name === name);
    if (!point) throw new Error(`north.json no longer has a '${name}' point`);
    return { x: point.x, y: point.y };
};

/** Everything the Grounds register for the prompt, laid out as the scene does. */
function grounds() {
    const sceneKey = NORTH_DESCRIPTOR.key;
    const stations: PromptTarget[] = NORTH_STATIONS.map(station => ({ key: station.key, ...marker(station.anchor) }));
    const sitters = NORTH_STATIONS.flatMap(station => {
        const seat = stationSitterPoint(station, marker(station.anchor));
        const row = seat ? sitterInteractable(sceneKey, station, seat) : null;
        return row ? [row] : [];
    });
    const drawn = ambientNpcPlacements(readDistrictMap(NORTH_MAP as unknown as TiledMapJson).npcs, stations, {
        hasSprite: species => getPMDSpriteInfo(species).hasSprite,
        minStationDistance: 24,
    });
    const townsfolk = drawn.flatMap(npc => {
        const row = ambientNpcInteractable(sceneKey, 'north', npc, getPMDSpriteInfo(String(npc.props['species'])));
        return row ? [row] : [];
    });
    const anchors = new Map((FIXTURE.stations ?? []).map(station => [station.name, { x: station.x, y: station.y }]));
    const pois = GUILD_GROUNDS_POIS.flatMap(poi => {
        const at = resolvePoiAnchor(poi, anchors);
        const row = at ? poiInspectInteractable(sceneKey, poi, at) : null;
        return row ? [row] : [];
    });
    const targets: PromptTarget[] = [
        ...stations,
        ...[...sitters, ...townsfolk, ...pois].map(row => ({ key: row.key, x: row.x, y: row.y })),
    ];
    const reach = mapReach(FIXTURE, marker(NORTH_DESCRIPTOR.spawns!['hub']));
    return { drawn, townsfolk, targets, reach };
}

describe("Smeargle's Look Studio on the Guild Grounds' stall row", () => {
    const { drawn, townsfolk, targets, reach } = grounds();

    it("is a counter keeper on PMDO's swap stall, Electivire's shape 112 px east", () => {
        expect(STUDIO).toMatchObject({
            anchor: 'swap',
            labelKey: 'story.district.north.station.studio',
            npcId: '0235',
            npcName: 'Smeargle',
            cast: 'studio',
            behindCounter: { keeperDy: -9, front: { x: 448, y: 528, w: 48, h: 20 } },
        });
        expect(STUDIO.swappable).toBeUndefined();
        expect(marker('swap')).toEqual({ x: 472, y: 536 });
        const relearner = NORTH_STATIONS.find(station => station.key === 'relearner')!;
        expect(marker('swap').x - marker(relearner.anchor).x).toBe(112);
        expect(STUDIO.behindCounter).toEqual({ ...relearner.behindCounter, front: { ...relearner.behindCounter!.front, x: 448 } });
        // His post is inside the counter: nobody walks round to him.
        expect(reach.standable(marker('swap'))).toBe(false);
    });

    it('is offered from the road in front of the counter, and the walk up the road ends on it', () => {
        expect(reach.promptAt({ x: 472, y: 556 }, targets)).toBe('studio');
        expect(reach.promptSpot('studio', targets)).not.toBeNull();
        const up = reach.walk({ x: 472, y: 600 }, { x: 472, y: 536 });
        expect(reach.promptAt(up.end, targets)).toBe('studio');
    });

    it('names his studio in the prompt, with his name in the player\'s language', () => {
        expect(EN.story.district.north.station.studio).toBe("{{name}}'s Look Studio");
        const scene = Object.assign(Object.create(GuildGroundsScene.prototype) as object, {
            dojoUnlocked: true,
            storyState: { speciesName: (species: string) => `«${species}»` },
            storyText: (key: string, params?: Record<string, string>) => `${key}:${params?.['name'] ?? ''}`,
        }) as unknown as { stationPromptLabel(station: DistrictStationDef): string };
        expect(scene.stationPromptLabel(STUDIO)).toBe('story.district.north.station.studio:«Smeargle»');
    });

    it('greets with three signed lines, and his idle lines are the studio cast\'s, about the Grounds', () => {
        expect(STUDIO_GREETINGS).toEqual([
            'story.district.north.studio.greeting.1',
            'story.district.north.studio.greeting.2',
            'story.district.north.studio.greeting.3',
        ]);
        for (const line of Object.values(EN.story.district.north.studio.greeting)) expect(line).toMatch(/Signed, Smeargle\.$/);
        expect(HUB_CAST.find(member => member.id === 'studio')).toEqual({ id: 'studio', species: 'Smeargle', keyBase: 'story.cast.studio' });
        const lines = HUB_CHATTER.filter(entry => entry.speakers.includes('studio'));
        expect(lines.map(entry => entry.id)).toEqual(['smeargle-brushstrokes', 'smeargle-xatu', 'smeargle-dusk', 'smeargle-studio']);
        for (const entry of lines) expect(entry.speakers, entry.id).toEqual(['studio']);
        const said = lines.map(entry => (EN.story.chatter as Record<string, Record<string, string>>)[entry.id]['1']);
        for (const line of said) expect(line).not.toMatch(/square/i);
    });

    it('holds its tongue while a player card is up: he does not talk over the look he is helping choose', () => {
        const busy = (cardOpen: boolean, chatOpen = false) =>
            (GuildGroundsScene.prototype as unknown as { chatterBusy(this: object): boolean }).chatterBusy.call({
                chat: { panelOpen: () => chatOpen },
                playerCard: { isOpen: () => cardOpen },
            });
        expect(busy(false)).toBe(false);
        expect(busy(true)).toBe(true);
        expect(busy(false, true)).toBe(true);
    });

    it("keeps Sableye: drawn on the road beside the row, his line kept, the row's spots naming him", () => {
        const sableye = drawn.find(npc => npc.name === 'Swap_Owner');
        expect(sableye, 'Sableye is no longer drawn').toBeDefined();
        expect({ x: sableye!.x, y: sableye!.y }).toEqual({ x: 536, y: 576 });
        expect(reach.standable(sableye!)).toBe(true);
        expect(Math.hypot(sableye!.x - 472, sableye!.y - 536)).toBeGreaterThan(24);
        const row = townsfolkFor('north', { name: 'Swap_Owner', species: 'sableye' });
        expect(row?.response).toEqual({
            kind: 'talk',
            lines: ['story.townsfolk.north.Swap_Owner.1', 'story.townsfolk.north.Swap_Owner.2', 'story.townsfolk.north.Swap_Owner.3'],
        });
        expect(EN.story.townsfolk.north.Swap_Owner['1']).toMatch(/^I used to run a swap stall\./);
        const key = townsfolk.find(r => r.key.endsWith(':Swap_Owner'))!.key;
        expect(reach.promptSpot(key, targets)).not.toBeNull();
        expect(GUILD_GROUNDS_POI_TOWNSFOLK['stall-row']).toContain('north:Swap_Owner');
    });
});

interface StudioStub {
    debugVisit: number;
    dialogBusy: boolean;
    cutsceneActive: boolean;
    captured: boolean;
    sayStory: ReturnType<typeof vi.fn<(lines: unknown[]) => Promise<unknown>>>;
    storySay: { close: ReturnType<typeof vi.fn> };
    openOwnCard: ReturnType<typeof vi.fn>;
}

describe("Smeargle's Look Studio: the press (`DistrictScene.visitLookStudio`)", () => {
    function stubScene(say: () => Promise<unknown> = () => Promise.resolve({})) {
        const order: string[] = [];
        const seen = { busyDuringSay: false };
        const scene: StudioStub = Object.assign(Object.create(DistrictScene.prototype) as object, {
            debugVisit: 3,
            lookStudioTalks: { visit: -1, talks: 0 },
            dialogBusy: false,
            cutsceneActive: false,
            captured: false,
            scene: { isActive: () => true },
            districtStations: () => NORTH_STATIONS,
            isUiCaptured() {
                return this.captured;
            },
            storyText: (key: string) => `text:${key}`,
            storyState: { speciesName: (species: string) => `«${species}»` },
            sayStory: vi.fn(async (_lines: unknown[]) => {
                order.push('say');
                seen.busyDuringSay = scene.dialogBusy;
                return say();
            }),
            storySay: { close: vi.fn(() => order.push('close')) },
            openOwnCard: vi.fn((..._args: unknown[]) => {
                order.push('card');
                return true;
            }),
        });
        return { scene, order, seen };
    }

    const press = (scene: object) =>
        (DistrictScene.prototype as unknown as { visitLookStudio(this: object, key: string, lines: readonly string[]): Promise<boolean> })
            .visitLookStudio.call(scene, 'studio', STUDIO_GREETINGS);

    it('is his greeting, with his face, the walker held; then the story box shut and the own card in Edit look', async () => {
        const { scene, order, seen } = stubScene();
        await expect(press(scene)).resolves.toBe(true);
        expect(scene.sayStory).toHaveBeenCalledWith([
            {
                text: 'text:story.district.north.studio.greeting.1',
                speaker: { dexNo: 235, name: '«Smeargle»', emotion: 'Normal' },
            },
        ]);
        expect(seen.busyDuringSay).toBe(true);
        expect(scene.dialogBusy).toBe(false);
        expect(scene.openOwnCard).toHaveBeenCalledWith('key', { editLook: true });
        expect(order).toEqual(['say', 'close', 'card']);
    });

    it('says the next greeting each time this visit, and starts over on the next visit', async () => {
        const { scene } = stubScene();
        const said = () => (scene.sayStory.mock.calls.at(-1)![0] as { text: string }[])[0].text;
        await press(scene);
        await press(scene);
        expect(said()).toBe('text:story.district.north.studio.greeting.2');
        await press(scene);
        await press(scene);
        expect(said()).toBe('text:story.district.north.studio.greeting.1');
        scene.debugVisit++;
        await press(scene);
        expect(said()).toBe('text:story.district.north.studio.greeting.1');
    });

    it('opens nothing over a dialog, a cutscene or captured input', async () => {
        for (const block of ['dialogBusy', 'cutsceneActive', 'captured'] as const) {
            const { scene } = stubScene();
            scene[block] = true;
            await expect(press(scene), block).resolves.toBe(false);
            expect(scene.sayStory, block).not.toHaveBeenCalled();
            expect(scene.openOwnCard, block).not.toHaveBeenCalled();
        }
    });

    it('opens nothing when the visit ended under the greeting', async () => {
        const { scene } = stubScene(async () => {
            scene.debugVisit++;
            return {};
        });
        await press(scene);
        expect(scene.storySay.close).not.toHaveBeenCalled();
        expect(scene.openOwnCard).not.toHaveBeenCalled();
    });

    it('opens nothing when a cutscene or another surface took input after the greeting', async () => {
        const cut = stubScene(async () => {
            cut.scene.cutsceneActive = true;
            return {};
        });
        await press(cut.scene);
        expect(cut.scene.storySay.close).not.toHaveBeenCalled();
        expect(cut.scene.openOwnCard).not.toHaveBeenCalled();

        const chat = stubScene(async () => {
            chat.scene.captured = true;
            return {};
        });
        await press(chat.scene);
        expect(chat.scene.openOwnCard).not.toHaveBeenCalled();
    });

    it('opens nothing for a station with no keeper', async () => {
        const { scene } = stubScene();
        const pressed = (DistrictScene.prototype as unknown as { visitLookStudio(this: object, key: string, lines: readonly string[]): Promise<boolean> })
            .visitLookStudio.call(scene, 'postoffice', STUDIO_GREETINGS);
        await expect(pressed).resolves.toBe(false);
        expect(scene.sayStory).not.toHaveBeenCalled();
    });
});

describe('the square keeps no second Smeargle', () => {
    it('has no Smeargle townsfolk row', () => {
        expect(SQUARE_TOWNSFOLK.map(row => row.species)).not.toContain('Smeargle');
        expect(SQUARE_TOWNSFOLK.map(row => row.id)).not.toContain('smeargle');
    });

    it('puts Ampharos behind the counter in front of his house on v5, the only one there (owner 2026-11-22)', () => {
        const { contract } = parseSquareV5Contract(SQUARE_V5);
        const layout = squareV5Layout(contract!, path => path);
        const counter = contract!.objects.find(object => object.id === 'counter-lampkeepers')!;
        expect(counter).toMatchObject({ x: 731, y: 483, footY: 504 });
        // No townsfolk stands between the house's foot row (472) and the counter's (504), along its width.
        const behind = layout.townsfolk(SQUARE_TOWNSFOLK).filter(row => row.x >= 728 && row.x <= 792 && row.y > 472 && row.y < 504);
        expect(behind).toEqual([]);
        // …and the one keeper there is the guild's, the house's own.
        const keepers = Object.entries(layout.v5!.contract.stations).filter(
            ([, point]) => point.x >= 728 && point.x <= 792 && point.y > 472 && point.y < 504,
        );
        expect(keepers).toEqual([['guild', { x: 760, y: 479 }]]);
    });
});
