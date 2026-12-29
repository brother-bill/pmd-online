import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { of } from 'rxjs';
import NORTH from '../../../../../../public/maps/north.json';
import POST_OFFICE from '../../../../../../public/maps/postoffice.json';
import { readDistrictMap, type TiledMapJson } from '../../../../core/scenes/district-kit/district-map';
import { outdoorFitZoom } from '../../../../core/scenes/district-kit/district-letterbox';
import { UNIT_RENDER_SCALE } from '../../../../shared/lib/canvas-text/device-pixel-canvas';
import { arrivalPoint, districtExitRects } from '../../../../core/scenes/district-kit/district-descriptor';
import { BALANCE } from '../../../../shared/config/balance.config';
import { Scenes } from '../../../../shared/enums/scenes';
import { NORTH_BGM } from '../../../../shared/config/music-registry';
import { LOADING_PLACE_KEYS, loadingTitleFor } from '../../../../shared/config/loading-titles';
import { presenceForScene, sceneEscOpensMenu, sceneHasHubMenu, sceneHasTownClock } from '../../../../shared/config/scene-registry';
import { getTownFeature } from '../../../../shared/config/town/town-features';
import { TRADE_POST_AUTO_FOCUS } from '../../ui/dialog/trade-post-dialog/trade-post-dialog.component';
import { POST_OFFICE_PLACE_KEY, TOWN_PLACE_LABEL_KEYS } from '../../../multiplayer/lib/location-label';
import { StoryScript } from '../../../story/lib/story-script';
import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { GAME_SCENES } from '../../../../shell/game-scenes';
import { NORTH_DESCRIPTOR, NORTH_STATIONS } from './guild-grounds-stations';
import {
    POST_OFFICE_CLOSED_LINE,
    POST_OFFICE_DESCRIPTOR,
    POST_OFFICE_IMAGE,
    POST_OFFICE_OPENING_TAB,
    POST_OFFICE_SPEAKER_KEYS,
    POST_OFFICE_STATIONS,
    POST_OFFICE_TURNS,
    POST_OFFICE_ZONE_ID,
} from './post-office-stations';
import { POST_INTRO_BEAT, PostOfficeScene } from './post-office.scene';
import { POST_INTRO_LINES, POST_INTRO_SFX, playPostIntro, type PostIntroContext } from './post-intro-cutscene';

/**
 * The Pelipper Post Office (doc 87 §2, G-5): the room behind the Guild
 * Grounds' Pelipper door. The map is read the way the scene reads it
 * (`readDistrictMap`, `arrivalPoint`, `districtExitRects`); whether the two
 * windows can be WALKED to is `district-station-reach.spec.ts`'s, over the
 * frozen collider fixture. What the two birds do on a walk-up is asked of
 * the scene's own method over a stand-in scene.
 */

const room = readDistrictMap(POST_OFFICE as unknown as TiledMapJson);
const north = readDistrictMap(NORTH as unknown as TiledMapJson);

function packValue(lang: string, key: string): unknown {
    const pack = JSON.parse(readFileSync(resolve('public/i18n', `${lang}.json`), 'utf8')) as Record<string, unknown>;
    return key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], pack);
}

describe('the post office is the owner\'s Rescue Team room (doc 87 §2.4)', () => {
    it('draws the painting its map names, 1:1, at the town zoom, with no outdoor lighting', () => {
        expect(POST_OFFICE_DESCRIPTOR.image).toBe(POST_OFFICE_IMAGE);
        expect(room.belowImage).toBe(POST_OFFICE_IMAGE);
        expect(POST_OFFICE_DESCRIPTOR.mapJson).toBe('maps/postoffice.json');
        expect([room.widthPx, room.heightPx]).toEqual([368, 296]);
        expect(POST_OFFICE_DESCRIPTOR.zoom).toBe(3);
        expect(POST_OFFICE_DESCRIPTOR.lighting).toBeUndefined();
        // The Grounds' track: walking in through their door changes nothing.
        expect(POST_OFFICE_DESCRIPTOR.bgm).toBe(NORTH_DESCRIPTOR.bgm);
        expect(POST_OFFICE_DESCRIPTOR.bgm).toBe(NORTH_BGM);
    });

    it('anchors both birds to the map\'s own points, behind the counter, the postmaster on the left', () => {
        for (const station of POST_OFFICE_STATIONS) {
            expect(room.anchors.get(station.anchor), station.key).toEqual({ x: station.x, y: station.y });
            expect(station.npcName).toBe('Pelipper');
            expect(Number(station.npcId)).toBe(279);
            // Served across the counter, so never walked into.
            expect(station.swappable).toBeUndefined();
            // Both read the post's gate (doc 87 §2.1).
            expect(station.feature).toBe('post');
        }
        const [postmaster, sorter] = POST_OFFICE_STATIONS;
        expect([postmaster.key, sorter.key]).toEqual(['postmaster', 'sorter']);
        expect(postmaster.x).toBeLessThan(sorter.x);
        expect(postmaster.y).toBe(sorter.y);
        // The postmaster keeps the Landing Pelipper's chatter cast.
        expect(postmaster.cast).toBe('post');
    });

    it('opens the Post on each bird\'s own counter: the Market and the Vault', () => {
        expect(POST_OFFICE_OPENING_TAB).toEqual({ postmaster: 'market', sorter: 'vault' });
    });

    it('is a town map: the menu, Escape, the clock, and a zone presence of its own', () => {
        expect(sceneHasHubMenu(Scenes.PostOffice)).toBe(true);
        expect(sceneEscOpensMenu(Scenes.PostOffice)).toBe(true);
        expect(sceneHasTownClock(Scenes.PostOffice)).toBe(true);
        expect(presenceForScene(Scenes.PostOffice)).toBe('zone');
        expect(POST_OFFICE_DESCRIPTOR.presence).toBe('zone');
        expect(POST_OFFICE_DESCRIPTOR.placeKey).toBe(POST_OFFICE_PLACE_KEY);
        expect(POST_OFFICE_ZONE_ID).toBe('post-office');
        expect(TOWN_PLACE_LABEL_KEYS[POST_OFFICE_PLACE_KEY]).toBe('story.party.location.postOffice');
        expect(loadingTitleFor(Scenes.PostOffice)).toEqual({ place: { key: 'story.loading.place.postOffice' } });
        // Its own chunk, fetched at the door.
        expect('load' in GAME_SCENES[Scenes.PostOffice]!).toBe(true);
    });

    it('says every line it can show in all three languages', () => {
        const keys = [
            ...POST_OFFICE_STATIONS.map(station => station.labelKey!),
            ...Object.values(POST_OFFICE_SPEAKER_KEYS),
            ...Object.values(POST_OFFICE_TURNS).flatMap(turns => turns.flatMap(turn => turn.map(line => line.key))),
            POST_OFFICE_CLOSED_LINE,
            POST_INTRO_LINES.narrator,
            ...POST_INTRO_LINES.pelipper,
            POST_INTRO_LINES.sorter,
            LOADING_PLACE_KEYS[Scenes.PostOffice]!,
            TOWN_PLACE_LABEL_KEYS[POST_OFFICE_PLACE_KEY],
            'story.district.north.station.postoffice',
        ];
        for (const lang of ['en', 'es', 'ja']) {
            for (const key of keys) {
                const text = packValue(lang, key);
                expect(typeof text === 'string' && text.length > 0, `${lang}: ${key}`).toBe(true);
            }
        }
        // The speaker names take the species, so a box says which Pelipper talks.
        for (const key of Object.values(POST_OFFICE_SPEAKER_KEYS)) {
            expect(packValue('en', key), key).toContain('{{name}}');
        }
        // The gate's own "not yet" line is the one both birds answer with.
        expect(POST_OFFICE_CLOSED_LINE).toBe(`${getTownFeature('post').keyBase}.closed`);
    });

    it('voices the two the way the owner asked: 7-C for the postmaster, the shift\'s countdown for the sorter', () => {
        const en = (key: string) => packValue('en', key) as string;
        const by = (who: 'postmaster' | 'sorter') =>
            Object.values(POST_OFFICE_TURNS).flatMap(turns => turns.flat()).filter(line => line.by === who).map(line => en(line.key));
        expect(by('postmaster').some(line => /7-C|seven-C/i.test(line))).toBe(true);
        expect(by('sorter').some(line => /hours?/i.test(line) && /minutes?/i.test(line))).toBe(true);
        // A walk-up sometimes plays a two-line exchange, one line from each.
        for (const turns of Object.values(POST_OFFICE_TURNS)) {
            const exchanges = turns.filter(turn => turn.length > 1);
            expect(exchanges.length).toBeGreaterThan(0);
            for (const turn of turns) expect(turn.length).toBeLessThanOrEqual(2);
            for (const turn of exchanges) expect(new Set(turn.map(line => line.by)).size).toBe(2);
        }
        // Each bird leads his own turns.
        for (const [bird, turns] of Object.entries(POST_OFFICE_TURNS)) {
            for (const turn of turns) expect(turn[0].by, bird).toBe(bird);
        }
    });
});

/**
 * The room is smaller than every view, so it is letterboxed. Its margin is
 * plain black, not the outdoor mirror: walls and corners mirrored into all
 * four margins read as the painting repeating like a texture (owner,
 * 2026-12-17, #6940). The fit zoom and the centering stay the outdoor
 * maps': 3 is the largest whole zoom at which the whole room fits a
 * 1920×1080 view, so the room is drawn once, whole and centered. A unit
 * spec, not an e2e: the zoom and the margin are arithmetic over the map.
 */
describe('the room sits whole and centered on a plain black margin (#6940)', () => {
    const map = { width: POST_OFFICE.width * POST_OFFICE.tilewidth, height: POST_OFFICE.height * POST_OFFICE.tileheight };

    it('is the 368×296 room, and asks for a black margin rather than the mirror', () => {
        expect(map).toEqual({ width: 368, height: 296 });
        expect(POST_OFFICE_DESCRIPTOR.letterboxMargin).toBe('black');
        // No inset: the whole painting is the room.
        expect(POST_OFFICE_DESCRIPTOR.paintingInset).toBeUndefined();
    });

    for (const [name, view] of [
        ['1920×1080', { width: 1920, height: 1080 }],
        ['an ultrawide 2520×1080', { width: 2520, height: 1080 }],
        ['a phone held sideways, 2338×1080', { width: 2338, height: 1080 }],
    ] as const) {
        it(`at ${name}, keeps zoom 3 and fits the whole room inside the view`, () => {
            const zoom = outdoorFitZoom(POST_OFFICE_DESCRIPTOR, view, map, UNIT_RENDER_SCALE);
            expect(zoom).toBe(3);
            const drawn = { width: map.width * zoom, height: map.height * zoom };
            // Drawn once and whole: no axis of the room runs past the view…
            expect(drawn.width).toBeLessThanOrEqual(view.width);
            expect(drawn.height).toBeLessThanOrEqual(view.height);
            // …and short of it on both, so it is centered on both
            // (`centreShortBounds`) over the black margin.
            expect(drawn.width).toBeLessThan(view.width);
            expect(drawn.height).toBeLessThan(view.height);
        });
    }
});

describe('the Pelipper door leads in and back out (doc 87 §2.1)', () => {
    const door = NORTH_STATIONS.find(station => station.key === 'postoffice')!;

    it('is the Grounds\' door on PMDO\'s own post office marker, its prompt naming the post office', () => {
        expect(door.anchor).toBe('entrance_post_office');
        expect(door.labelKey).toBe('story.district.north.station.postoffice');
        expect(packValue('en', door.labelKey!)).toBe('Pelipper Post Office');
        expect(door.npcId).toBeUndefined();
    });

    it('arriving from the Grounds stands on the spawn inside the door, looking up at the counter', () => {
        const { spawn, facing } = arrivalPoint(POST_OFFICE_DESCRIPTOR, room, Scenes.DistrictNorth);
        expect(spawn).toEqual(room.anchors.get('spawn'));
        expect(spawn).toEqual(POST_OFFICE_DESCRIPTOR.spawnDefault);
        expect(facing).toBe('up');
    });

    it('walks out down off the front of the room, on the map\'s own rect, below the spawn', () => {
        const exit = POST_OFFICE_DESCRIPTOR.exits['grounds'];
        expect(exit.to).toBe(Scenes.DistrictNorth);
        expect(exit.intent).toBe('down');
        const rects = districtExitRects(POST_OFFICE_DESCRIPTOR, room);
        expect(rects.get('grounds')).toEqual(room.exits.get('grounds'));
        expect(room.exits.get('grounds')).toEqual(exit.rect);
        expect(exit.rect!.y).toBeGreaterThan(room.anchors.get('spawn')!.y);
    });

    it('the Grounds put a player who came out of the door outside it, out of every prompt, facing away', () => {
        const back = POST_OFFICE_DESCRIPTOR.exits['grounds'].spawnOnArrival;
        expect(back).toBe(Scenes.PostOffice);
        const { spawn, facing } = arrivalPoint(NORTH_DESCRIPTOR, north, back);
        expect(spawn).toEqual(NORTH_DESCRIPTOR.spawnFallbacks![back]);
        expect(spawn).not.toEqual(NORTH_DESCRIPTOR.spawnDefault);
        expect(facing).toBe('down');
        const at = north.anchors.get(door.anchor)!;
        expect(spawn.y).toBeGreaterThan(at.y);
        // A press held from inside must not walk straight back in, nor into the quiz tent beside it.
        for (const station of NORTH_STATIONS) {
            const point = north.anchors.get(station.anchor)!;
            expect(Math.hypot(spawn.x - point.x, spawn.y - point.y), station.key).toBeGreaterThanOrEqual(
                BALANCE.walkUpPromptRadiusPx,
            );
        }
        // Named for a re-cut of `north.json` to honour.
        expect(NORTH_DESCRIPTOR.spawns![back]).toBe('post-office-door');
        expect(north.anchors.has('post-office-door')).toBe(false);
    });
});

// ─── a walk-up, over a stand-in scene ───

interface StandIn {
    debugVisit: number;
    dialogBusy: boolean;
    cutsceneActive: boolean;
    featureGates: { isRemembered: ReturnType<typeof vi.fn> };
    storyState: { hasBeat: ReturnType<typeof vi.fn>; markBeat: ReturnType<typeof vi.fn> };
    sayStory: ReturnType<typeof vi.fn>;
    dialogService: { open: ReturnType<typeof vi.fn> };
    playPostIntro: ReturnType<typeof vi.fn>;
}

/** A post office over its real prototype, with the services a walk-up reads stood in. */
function standIn(options: { open?: boolean; introduced?: boolean; intro?: boolean } = {}) {
    const said: StoryLine[][] = [];
    const scene = Object.assign(Object.create(PostOfficeScene.prototype) as object, {
        debugVisit: 1,
        dialogBusy: false,
        scene: { isActive: () => true },
        turns: { visit: -1, talks: { postmaster: 0, sorter: 0 } },
        featureGates: { isRemembered: vi.fn(async () => options.open ?? true) },
        storyState: {
            hasBeat: vi.fn(async () => options.introduced ?? true),
            markBeat: vi.fn(async () => undefined),
            speciesName: (species: string) => species,
        },
        storyText: (key: string, params?: Record<string, string>) => (params?.['name'] ? `${key}(${params['name']})` : key),
        sayStory: vi.fn(async (lines: StoryLine[]) => {
            said.push(lines);
            return {};
        }),
        dialogService: { open: vi.fn(() => ({ closed: of(undefined) })) },
        playPostIntro: vi.fn(async () => options.intro ?? true),
    }) as unknown as StandIn;
    const press = (bird: 'postmaster' | 'sorter') =>
        (PostOfficeScene.prototype as unknown as { openStation(this: StandIn, key: string): Promise<void> }).openStation.call(scene, bird);
    return { scene, said, press };
}

describe('walking up to a window (doc 87 §2.1, §2.3)', () => {
    it('answers with the gate\'s "not yet" line in that bird\'s name while the post is shut, and opens nothing', async () => {
        for (const bird of ['postmaster', 'sorter'] as const) {
            const { scene, said, press } = standIn({ open: false });
            await press(bird);
            expect(scene.featureGates.isRemembered).toHaveBeenCalledWith('post');
            expect(said).toHaveLength(1);
            expect(said[0].map(line => line.text)).toEqual([POST_OFFICE_CLOSED_LINE]);
            expect(said[0][0].speaker?.name).toBe(`${POST_OFFICE_SPEAKER_KEYS[bird]}(Pelipper)`);
            expect(scene.dialogService.open).not.toHaveBeenCalled();
            expect(scene.playPostIntro).not.toHaveBeenCalled();
            expect(scene.dialogBusy).toBe(false);
        }
    });

    it('plays the postmaster\'s introduction on the first open walk-up to either bird, records it, then opens that bird\'s counter', async () => {
        const { scene, press } = standIn({ introduced: false });
        await press('sorter');
        expect(scene.playPostIntro).toHaveBeenCalledOnce();
        expect(scene.storyState.markBeat).toHaveBeenCalledWith(POST_INTRO_BEAT);
        expect(scene.sayStory).not.toHaveBeenCalled();
        expect(scene.dialogService.open).toHaveBeenCalledOnce();
        expect(scene.dialogService.open.mock.calls[0][1]).toMatchObject({ data: { tab: 'vault' } });
    });

    it('records nothing when the introduction was not told to its end, and still opens the counter', async () => {
        const { scene, press } = standIn({ introduced: false, intro: false });
        await press('postmaster');
        expect(scene.storyState.markBeat).not.toHaveBeenCalled();
        // Focus opens on the counter's tab, not on How the Post works.
        expect(scene.dialogService.open.mock.calls[0][1]).toEqual({ data: { tab: 'market' }, autoFocus: TRADE_POST_AUTO_FOCUS });
    });

    it('after the introduction, says each bird\'s next turn this visit, then opens his own counter', async () => {
        const { scene, said, press } = standIn();
        for (let i = 0; i < POST_OFFICE_TURNS.postmaster.length + 1; i++) await press('postmaster');
        const expected = [...POST_OFFICE_TURNS.postmaster, POST_OFFICE_TURNS.postmaster[0]];
        expect(said.map(lines => lines.map(line => line.text))).toEqual(expected.map(turn => turn.map(line => line.key)));
        // An exchange names each line's own bird.
        const exchange = POST_OFFICE_TURNS.postmaster.findIndex(turn => turn.length === 2);
        expect(said[exchange].map(line => line.speaker?.name)).toEqual(
            POST_OFFICE_TURNS.postmaster[exchange].map(line => `${POST_OFFICE_SPEAKER_KEYS[line.by]}(Pelipper)`),
        );
        expect(scene.dialogService.open.mock.calls.every(call => (call[1] as { data: { tab: string } }).data.tab === 'market')).toBe(true);
        expect(scene.playPostIntro).not.toHaveBeenCalled();

        // The sorter keeps his own count, and opens on the Vault.
        await press('sorter');
        expect(said.at(-1)!.map(line => line.text)).toEqual(POST_OFFICE_TURNS.sorter[0].map(line => line.key));
        expect(scene.dialogService.open.mock.calls.at(-1)![1]).toMatchObject({ data: { tab: 'vault' } });

        // A new visit starts each count again.
        scene.debugVisit++;
        await press('postmaster');
        expect(said.at(-1)!.map(line => line.text)).toEqual(POST_OFFICE_TURNS.postmaster[0].map(line => line.key));
    });

    it('opens nothing over a dialog or a cutscene', async () => {
        for (const block of ['dialogBusy', 'cutsceneActive'] as const) {
            const { scene, press } = standIn();
            scene[block] = true;
            await press('postmaster');
            expect(scene.sayStory, block).not.toHaveBeenCalled();
            expect(scene.dialogService.open, block).not.toHaveBeenCalled();
        }
    });

    it('opens nothing when the visit ended under the bird\'s line', async () => {
        const { scene, press } = standIn();
        scene.sayStory.mockImplementation(async () => {
            scene.debugVisit++;
            return {};
        });
        await press('sorter');
        expect(scene.dialogService.open).not.toHaveBeenCalled();
    });
});

describe('the post intro, re-staged in the post office (doc 87 §4)', () => {
    function introContext(options: { keeper?: boolean; reducedMotion?: boolean } = {}) {
        const said: StoryLine[] = [];
        const looked: { x: number; y: number; ms?: number }[] = [];
        const keeper = { x: 176, y: 160, displayHeight: 40, visible: true, active: true };
        const script = new StoryScript(
            { instant: (key: string) => key },
            {
                hero: { species: 'Pikachu', dexNo: 25, name: 'Hero' },
                partner: { species: 'Eevee', dexNo: 133, name: 'Partner' },
            },
        );
        const ctx: PostIntroContext = {
            director: {
                panTo: vi.fn(async (point: { x: number; y: number }, ms?: number) => void looked.push({ x: point.x, y: point.y, ms })),
                emote: vi.fn(async () => undefined),
            },
            script,
            names: { postmaster: 'Pelipper the postmaster', sorter: 'Pelipper the sorter' },
            say: vi.fn(async (lines: (string | StoryLine)[]) => {
                for (const line of lines) if (typeof line !== 'string') said.push(line);
                return {};
            }),
            counter: { x: 176, y: 160 },
            keeper: options.keeper === false ? null : keeper,
            playerSprite: { x: 192, y: 256 },
            reducedMotion: () => options.reducedMotion ?? false,
            playSfx: vi.fn(),
            restoreCamera: vi.fn(),
        };
        return { ctx, said, looked, keeper };
    }

    it('pans to the postmaster, lands the letter with an "!", then his lines and one from the sorter, then home', async () => {
        const { ctx, said, looked, keeper } = introContext();
        expect(await playPostIntro(ctx)).toBe(true);
        expect(looked[0]).toMatchObject({ x: keeper.x, y: keeper.y });
        expect(looked.at(-1)).toMatchObject({ x: 192, y: 256 });
        expect(ctx.playSfx).toHaveBeenCalledWith(POST_INTRO_SFX);
        expect(ctx.director.emote).toHaveBeenCalledWith(keeper, '!');
        expect(said.map(line => line.text)).toEqual([
            POST_INTRO_LINES.narrator,
            ...POST_INTRO_LINES.pelipper,
            POST_INTRO_LINES.sorter,
        ]);
        expect(said.slice(1, -1).every(line => line.speaker?.name === 'Pelipper the postmaster')).toBe(true);
        expect(said.at(-1)!.speaker?.name).toBe('Pelipper the sorter');
        expect(ctx.restoreCamera).toHaveBeenCalledOnce();
    });

    it('cuts under reduced motion, and still tells it with no postmaster sprite, over his window', async () => {
        const { ctx, looked } = introContext({ keeper: false, reducedMotion: true });
        expect(await playPostIntro(ctx)).toBe(true);
        expect(looked[0]).toEqual({ x: 176, y: 160, ms: 0 });
        expect(ctx.director.emote).not.toHaveBeenCalled();
    });
});
