import { describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';

import { Scenes } from '../../../../shared/enums/scenes';
import { belowTextureKey } from '../../../../core/scenes/district-kit/district-descriptor';
import { CAMERA_FADE_EVENTS } from '../../../../core/scenes/base/camera-fade-events';
import { StoryScript } from '../../../story/lib/story-script';
import { NIB_NAME_RETURNED_BEAT } from '../../../story/lib/nib-name';
import { storySfxKey } from '../../../story/config/story-sound.config';
import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { decodeRuns, loadPixelFixture } from '../../../../../testing/zone-pixels/pixel-fixtures';
import { fakeCrashReports } from '../../../../../testing/fake-crash-reports';
import { ACT4_SQUARE_LINES } from '../hub-world/act4-square-cutscenes';
import { GUILD_INTERIOR_MARKS, GUILD_INTERIOR_ROOM, guildInteriorZoom } from '../hub-world/guild-induction-cutscene';
import { readStandAt, regionStoryHandOffData } from '../region/region-story-handoff';
import { guildTourHandOffData } from './guild-tour-handoff';
import { DistrictScene } from './district.scene';
import { GuildHallScene } from './guild-hall.scene';
import { GUILD_HALL_DESCRIPTOR, GUILD_HALL_IMAGE, GUILD_HALL_NAMES_MARKS, GUILD_HALL_STATIONS } from './guild-hall-stations';
import {
    GUILD_HALL_STORY_PAINTING,
    guildHallStoryHandOffData,
    readGuildHallStoryHandOff,
    type GuildHallStoryHandOff,
} from './guild-hall-story';
import { playNamesInHall, type GuildHallNamesContext } from './guild-hall-names-cutscene';

/**
 * A4-7a, Nib's name, told in the walkable guild hall (doc 71 §15 item 20):
 * the square hands it over with where the player stood
 * (`guild-hall-story.ts`), the hall plays it on arrival
 * (`guild-hall-names-cutscene.ts`), records the beat once, and sends the
 * player back. The square's own choice (hand off, or the painting when the
 * hall will not load) is `hub-story-moments.spec.ts`'s.
 *
 * Scenes are hand-built stand-ins over the real prototypes, as
 * `guild-tour.spec.ts` does: a real one needs a Phaser game.
 */

const NAMES = { beat: NIB_NAME_RETURNED_BEAT, hadNickname: true } as const;
const BACK = { scene: Scenes.HubWorld, at: { x: 412, y: 318 }, facing: 'left' } as const;

function script(): StoryScript {
    return new StoryScript(
        { instant: (key: string) => key },
        { hero: { species: 'Pikachu', dexNo: 25, name: 'Hero' }, partner: { species: 'Eevee', dexNo: 133, name: 'Partner' } },
    );
}

// ─── the hand-off ───

describe('the hand-off from the square (guild-hall-story.ts)', () => {
    it('carries the beat, the nickname fact and the way back, and reads them back', () => {
        const data = guildHallStoryHandOffData({ story: NAMES, back: BACK });
        // Arrives as down the stairs from the square: the hall's own spawn at their foot.
        expect(data.from).toBe(Scenes.HubWorld);
        expect(GUILD_HALL_DESCRIPTOR.spawns?.[data.from]).toBe('spawn');
        expect(readGuildHallStoryHandOff(data)).toEqual({ story: NAMES, back: BACK });
        expect(readGuildHallStoryHandOff(guildHallStoryHandOffData({ story: { ...NAMES, hadNickname: false }, back: null }))).toEqual({
            story: { beat: NIB_NAME_RETURNED_BEAT, hadNickname: false },
            back: null,
        });
    });

    it('copies what it carries, and nothing else', () => {
        const back = { scene: Scenes.HubWorld, at: { x: 1, y: 2 }, facing: 'up' as const };
        const story = { ...NAMES, extra: 'no' } as unknown as typeof NAMES;
        const data = guildHallStoryHandOffData({ story, back });
        back.at.x = 99;
        expect(data.guildHallStory).toEqual({ story: NAMES, back: { scene: Scenes.HubWorld, at: { x: 1, y: 2 }, facing: 'up' } });
    });

    it('an ordinary arrival, the tour, a region story or a bent shape carries nothing', () => {
        expect(readGuildHallStoryHandOff(undefined)).toBeNull();
        expect(readGuildHallStoryHandOff({ from: Scenes.DistrictNorth })).toBeNull();
        expect(readGuildHallStoryHandOff(guildTourHandOffData('hall', Scenes.DistrictNorth))).toBeNull();
        expect(readGuildHallStoryHandOff(regionStoryHandOffData({ story: { beat: 'act2.saltlight' }, back: BACK }))).toBeNull();
        const bent = (story: unknown, back: unknown = BACK) => ({ guildHallStory: { story, back } });
        expect(readGuildHallStoryHandOff(bent({ beat: 'epilogue.post', hadNickname: true }))).toBeNull();
        expect(readGuildHallStoryHandOff(bent({ beat: NIB_NAME_RETURNED_BEAT }))).toBeNull();
        expect(readGuildHallStoryHandOff(bent({ beat: NIB_NAME_RETURNED_BEAT, hadNickname: 'yes' }))).toBeNull();
        expect(readGuildHallStoryHandOff(bent(NAMES, { ...BACK, scene: 'Nowhere' }))).toBeNull();
        expect(readGuildHallStoryHandOff(bent(NAMES, { ...BACK, facing: 'sideways' }))).toBeNull();
        expect(readGuildHallStoryHandOff(bent(NAMES, 'home'))).toBeNull();
    });

    it("waits for the hall's own painting, under the texture key the hall draws it with", () => {
        expect(GUILD_HALL_STORY_PAINTING).toEqual({ key: belowTextureKey(GUILD_HALL_DESCRIPTOR), path: GUILD_HALL_IMAGE });
        expect(GUILD_HALL_DESCRIPTOR.image).toBe(GUILD_HALL_IMAGE);
    });
});

/** A square double whose loader's hall painting either arrives or 404s (as `region-story-handoff.spec.ts`'s). */
function square(opts: { painting: 'held' | 'arrives' | 'missing'; leave?: 'during-load' | 'during-fade' }) {
    let active = true;
    const events: string[] = [];
    const textures = new Set<string>(opts.painting === 'held' ? [GUILD_HALL_STORY_PAINTING.key] : []);
    const listeners = new Map<string, ((file: { key?: string }) => void)[]>();
    const on = (event: string, fn: (file: { key?: string }) => void) => listeners.set(event, [...(listeners.get(event) ?? []), fn]);
    const pending = new Set<string>();
    const load = {
        once: on,
        on,
        off: () => load,
        isLoading: () => false,
        start: () => {
            for (const [event, fns] of listeners) {
                const key = [...pending][0];
                if (opts.leave === 'during-load') active = false;
                if (opts.painting === 'arrives' && event === `filecomplete-image-${key}`) {
                    textures.add(key);
                    fns.forEach(fn => fn({ key }));
                }
                if (opts.painting === 'missing' && event === 'loaderror') fns.forEach(fn => fn({ key }));
            }
        },
        image: (key: string, url: string) => {
            events.push(`load:${url}`);
            pending.add(key);
        },
    };
    const player = { inputLocked: false, sprite: { x: BACK.at.x, y: BACK.at.y }, direction: BACK.facing };
    const scene = Object.assign(Object.create(DistrictScene.prototype) as object, {
        scene: { isActive: () => active, key: Scenes.HubWorld },
        textures: { exists: (key: string) => textures.has(key) },
        load,
        time: { delayedCall: () => undefined },
        assetUrl: (path: string) => `cdn/${path}`,
        player,
        fadeOut: vi.fn(async () => {
            events.push('fade-out');
            if (opts.leave === 'during-fade') active = false;
        }),
        transitionToLazy: vi.fn(async function (this: { leavingFor?: string }, key: string) {
            events.push(`hand-off:${key}`);
            this.leavingFor = key;
        }),
    }) as Record<string, any>;
    const handOff = () =>
        (DistrictScene.prototype as unknown as Record<string, (story: unknown, alive: () => boolean) => Promise<boolean>>)['handOffGuildHallStory'].call(
            scene,
            NAMES,
            () => active,
        );
    return { scene, events, player, handOff };
}

describe('the square hands A4-7a to the hall (DistrictScene.handOffGuildHallStory)', () => {
    it("loads the hall's painting first, then holds the walker, fades, and hands off with where it stood", async () => {
        const run = square({ painting: 'arrives' });
        expect(await run.handOff()).toBe(true);
        expect(run.events).toEqual([`load:cdn/${GUILD_HALL_IMAGE}`, 'fade-out', `hand-off:${Scenes.GuildHall}`]);
        expect(run.player.inputLocked).toBe(true);
        const data = run.scene['transitionToLazy'].mock.calls[0][1];
        expect(readGuildHallStoryHandOff(data)).toEqual({ story: NAMES, back: BACK });
    });

    it('does not fetch a painting the game already holds', async () => {
        const run = square({ painting: 'held' });
        expect(await run.handOff()).toBe(true);
        expect(run.events).toEqual(['fade-out', `hand-off:${Scenes.GuildHall}`]);
    });

    it("does nothing at all when the hall's painting will not load: the square tells it over the painting", async () => {
        const run = square({ painting: 'missing' });
        expect(await run.handOff()).toBe(false);
        expect(run.events).toEqual([`load:cdn/${GUILD_HALL_IMAGE}`]);
        expect(run.player.inputLocked).toBe(false);
        expect(run.scene['transitionToLazy']).not.toHaveBeenCalled();
    });

    it('hands off nothing when the square was left on the way, and tells nothing either', async () => {
        for (const leave of ['during-load', 'during-fade'] as const) {
            const run = square({ painting: 'arrives', leave });
            expect(await run.handOff()).toBe(true);
            expect(run.scene['transitionToLazy']).not.toHaveBeenCalled();
        }
    });
});

// ─── the marks ───

/** The hall floor's palette as runs, read off the painting (`guild-induction-cutscene.spec.ts` reads the same fixture). */
const HALL = loadPixelFixture<{ width: number; height: number; floor: number[] }>('guild-induction-cutscene');
const FLOOR = decodeRuns(HALL.floor);
const onFloor = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < HALL.width && y < HALL.height && FLOOR[y * HALL.width + x] === 1;
/** A stand point's footprint: a body's width either side, a few px of ground behind and in front. */
const FOOT = { dx: 6, up: 4, down: 2 };
const STANDING = Object.entries(GUILD_HALL_NAMES_MARKS).filter(([role]) => role !== 'nib');

describe("A4-7a's marks in the hall (GUILD_HALL_NAMES_MARKS)", () => {
    for (const [role, mark] of STANDING) {
        it(`stands ${role} on floor-colored pixels`, () => {
            const off: string[] = [];
            for (let dy = -FOOT.up; dy <= FOOT.down; dy++) {
                for (let dx = -FOOT.dx; dx <= FOOT.dx; dx++) {
                    if (!onFloor(mark.at.x + dx, mark.at.y + dy)) off.push(`${mark.at.x + dx},${mark.at.y + dy}`);
                }
            }
            expect(off).toEqual([]);
        });
    }

    it("stands Ampharos at the Guildmaster's mark and the guild's Sentret on its own station", () => {
        expect(GUILD_HALL_NAMES_MARKS.ampharos.at).toEqual(GUILD_INTERIOR_MARKS.master);
        const clerk = GUILD_HALL_STATIONS.find(row => row.key === 'clerk')!;
        expect(GUILD_HALL_NAMES_MARKS.sentret.at).toEqual({ x: clerk.x, y: clerk.y });
    });

    it('keeps the cast clear of one another, and Nib over the floor of the room', () => {
        const marks = Object.values(GUILD_HALL_NAMES_MARKS).map(mark => mark.at);
        for (const a of marks) {
            for (const b of marks) {
                if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(24);
            }
        }
        expect(onFloor(GUILD_HALL_NAMES_MARKS.nib.at.x, GUILD_HALL_NAMES_MARKS.nib.at.y)).toBe(true);
    });

    it('keeps everyone above the story box on every screen the room is framed for', () => {
        for (const view of [{ width: 1280, height: 720 }, { width: 2560, height: 1080 }, { width: 1170, height: 2532 }, { width: 640, height: 360 }]) {
            const zoom = guildInteriorZoom(view);
            const seenHeight = view.height / zoom;
            const storyBoxTop = GUILD_INTERIOR_ROOM.y + GUILD_INTERIOR_ROOM.height / 2 + seenHeight / 4;
            for (const mark of Object.values(GUILD_HALL_NAMES_MARKS)) expect(mark.at.y + FOOT.down).toBeLessThan(storyBoxTop);
        }
    });
});

// ─── the scene ───

function fakeCamera() {
    const camera = {
        width: 1920, height: 1080, zoom: 3, useBounds: true,
        backgroundColor: { red: 1, green: 2, blue: 3, alpha: 255 },
        stopFollow: vi.fn(),
        setZoom(z: number) { camera.zoom = z; return camera; },
        setBackgroundColor() { return camera; },
        centerOn() { return camera; },
        pending: [] as (() => void)[],
        once: vi.fn((event: string, fn: () => void) => {
            if (event === CAMERA_FADE_EVENTS.outComplete) camera.pending.push(fn);
        }),
        off: vi.fn(),
        // A fade-out completes as it starts.
        fadeOut: vi.fn(() => {
            for (const fn of camera.pending.splice(0)) fn();
        }),
        fadeIn: vi.fn(),
    };
    return camera;
}

function namesContext(options: { failAt?: string; reducedMotion?: boolean } = {}) {
    const events: string[] = [];
    const sfx: string[] = [];
    const tweens: { targets: unknown; y: number }[] = [];
    const spawned: { species: string; at: { x: number; y: number }; opts: Record<string, unknown>; actor: Record<string, any> }[] = [];
    const camera = fakeCamera();
    const ctx: GuildHallNamesContext = {
        scene: {
            cameras: { main: camera },
            tweens: {
                add: vi.fn((tween: { targets: unknown; y: number; onComplete?: () => void }) => {
                    tweens.push({ targets: tween.targets, y: tween.y });
                    tween.onComplete?.();
                }),
            },
        } as unknown as Phaser.Scene,
        stage: {
            spotFor: (at: { x: number; y: number }) => ({ x: at.x, y: at.y + 1 }),
            ensureLoaded: vi.fn(async () => undefined),
            spawn: vi.fn(async (species: string, at: { x: number; y: number }, opts: Record<string, unknown>) => {
                const actor = {
                    species,
                    sprite: { active: true, x: at.x, y: at.y },
                    faced: [] as unknown[],
                    faceToward: vi.fn((point: unknown) => void actor.faced.push(point)),
                };
                spawned.push({ species, at, opts, actor });
                events.push(`spawn ${species}`);
                return actor;
            }),
            remove: vi.fn((actor: { species: string }) => void events.push(`remove ${actor.species}`)),
        } as unknown as GuildHallNamesContext['stage'],
        director: {
            wait: vi.fn(async () => undefined),
            emote: vi.fn(async (sprite: unknown, glyph: string) => {
                const who = spawned.find(s => s.actor['sprite'] === sprite)?.species ?? '?';
                events.push(`emote ${who} ${glyph}`);
            }),
        } as unknown as GuildHallNamesContext['director'],
        script: script(),
        speciesName: species => species,
        say: vi.fn(async (lines: (string | StoryLine)[]) => {
            for (const line of lines) {
                if (typeof line === 'string') continue;
                events.push(`say ${line.text}`);
                if (options.failAt === line.text) throw new Error('box gone');
                line.onShow?.();
            }
            return {};
        }),
        reducedMotion: () => options.reducedMotion ?? false,
        setPlayerVisible: visible => void events.push(`player ${visible}`),
        setClerkVisible: visible => void events.push(`clerk ${visible}`),
        standPlayer: (at, facing) => void events.push(`stand ${at.x},${at.y} ${facing}`),
        playSfx: key => void sfx.push(key),
        restoreCamera: () => void events.push('restore'),
        staged: () => void events.push('staged'),
    };
    return { ctx, events, sfx, tweens, spawned, camera };
}

const keys = (lines: readonly { key: string }[]) => lines.map(line => `say ${line.key}`);

describe('playNamesInHall', () => {
    it('sets the room before the hall fades in, everyone on their mark, Nib in the air', async () => {
        const { ctx, events, spawned } = namesContext();
        await playNamesInHall(ctx, { hadNickname: false });
        expect(events.slice(0, 2)).toEqual(['player false', 'clerk false']);
        const staged = events.indexOf('staged');
        expect(events.slice(2, staged).every(event => event.startsWith('spawn '))).toBe(true);
        expect(spawned).toHaveLength(7);
        expect(events[staged + 1]).toBe(`say ${ACT4_SQUARE_LINES.names.open[0].key}`);
        const at = Object.fromEntries(spawned.map(s => [s.species, { at: s.at, footing: s.opts['footing'] }]));
        const M = GUILD_HALL_NAMES_MARKS;
        expect(at).toEqual({
            Ampharos: { at: M.ampharos.at, footing: 'post' },
            Sentret: { at: M.sentret.at, footing: 'post' },
            Shuppet: { at: M.nib.at, footing: 'air' },
            Sableye: { at: M.sableye.at, footing: 'post' },
            Zangoose: { at: M.zangoose.at, footing: 'post' },
            Pikachu: { at: M.hero.at, footing: 'post' },
            Eevee: { at: M.partner.at, footing: 'post' },
        });
    });

    it("says the square's lines; everyone turns to Nib, the name rings with its stinger, and Nib hops", async () => {
        const { ctx, events, sfx, tweens, spawned } = namesContext();
        await playNamesInHall(ctx, { hadNickname: false });
        const L = ACT4_SQUARE_LINES.names;
        expect(events.filter(event => event.startsWith('say '))).toEqual([...keys(L.open), ...keys(L.call), ...keys(L.nib), ...keys(L.gang)]);
        for (const s of spawned) {
            if (s.species === 'Shuppet') expect(s.actor['faced']).toEqual([]);
            else expect(s.actor['faced']).toEqual([GUILD_HALL_NAMES_MARKS.nib.at]);
        }
        const rings = events.indexOf(`say ${L.call[2].key}`);
        expect(events[rings + 1]).toBe('emote Shuppet ♪');
        const stinger = storySfxKey('nameReturned');
        expect(sfx).toEqual(stinger ? [stinger] : []);
        expect(events).toContain('emote Shuppet !');
        const nib = spawned.find(s => s.species === 'Shuppet')!.actor['sprite'];
        expect(tweens.filter(t => t.targets === nib).map(t => t.y)).toEqual([GUILD_HALL_NAMES_MARKS.nib.at.y - 4, GUILD_HALL_NAMES_MARKS.nib.at.y]);
        expect(events).toEqual(expect.arrayContaining(['emote Sableye ♪', 'emote Zangoose …']));
    });

    it("keeps the nickname line for a save that gave Nib one, and Nib does not hop under reduced motion", async () => {
        const { ctx, events, tweens } = namesContext({ reducedMotion: true });
        await playNamesInHall(ctx, { hadNickname: true });
        expect(events).toContain(`say ${ACT4_SQUARE_LINES.names.nickname[0].key}`);
        expect(tweens).toEqual([]);
    });

    it('ends faded for the way home and gives the hall back, the walker where the hero stood', async () => {
        const { ctx, events, camera } = namesContext();
        await playNamesInHall(ctx, { hadNickname: false });
        expect(camera.fadeOut).toHaveBeenCalledOnce();
        expect(camera.fadeIn).not.toHaveBeenCalled();
        const M = GUILD_HALL_NAMES_MARKS;
        expect(events.slice(-5)).toEqual(['staged', `stand ${M.hero.at.x},${M.hero.at.y + 1} up`, 'player true', 'clerk true', 'restore']);
        expect(events.filter(event => event.startsWith('remove '))).toHaveLength(7);
        expect(camera.zoom).toBe(3);
        expect(camera.useBounds).toBe(true);
    });

    it('a scene that fails still gives the hall back, and throws for the hall to record nothing', async () => {
        const { ctx, events, camera } = namesContext({ failAt: ACT4_SQUARE_LINES.names.nib[0].key });
        await expect(playNamesInHall(ctx, { hadNickname: false })).rejects.toThrow('box gone');
        expect(events).not.toContain(`say ${ACT4_SQUARE_LINES.names.gang[0].key}`);
        expect(events.slice(-4)).toEqual([`stand ${GUILD_HALL_NAMES_MARKS.hero.at.x},${GUILD_HALL_NAMES_MARKS.hero.at.y + 1} up`, 'player true', 'clerk true', 'restore']);
        expect(camera.useBounds).toBe(true);
    });
});

// ─── the hall ───

function hallStandIn(options: { held?: boolean; fail?: boolean; leave?: boolean } = {}) {
    const crashReports = fakeCrashReports();
    const due = { beat: { id: NIB_NAME_RETURNED_BEAT }, delivery: 'home', campaignId: 'act4-epilogue' };
    const order: string[] = [];
    const camera = { fadeIn: vi.fn() };
    const scene = Object.assign(Object.create(GuildHallScene.prototype), {
        debugVisit: 1,
        crashReports,
        scene: { isActive: () => true },
        cameras: { main: camera },
        player: { inputLocked: false },
        storyState: { speciesName: (s: string) => s, markBeat: vi.fn() },
        storyDirector: {
            dueBeat: vi.fn(async () => (options.held ? null : due)),
            played: vi.fn(async () => void order.push('played')),
        },
        buildStoryScript: async () => script(),
        // The scene's own staging is `playNamesInHall`'s (above); here it
        // plays, throws, or the visit ends under it, which `runStoryScene`
        // answers with undefined rather than true.
        runStoryScene: vi.fn(async () => {
            order.push('told');
            if (options.fail) throw new Error('box gone');
            if (options.leave) {
                scene.debugVisit++;
                return undefined;
            }
            return true;
        }),
        transitionTo: vi.fn(async function (this: { leavingFor?: string }, key: string) {
            order.push('back');
            this.leavingFor = key;
        }),
    });
    return { scene, crashReports, due, order, camera };
}

const tell = (scene: object, handOff: GuildHallStoryHandOff, staged?: () => void): Promise<unknown> =>
    (GuildHallScene.prototype as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)['tellHallStory'].call(scene, handOff, staged);

describe('the hall tells A4-7a and sends the player back (GuildHallScene.tellHallStory)', () => {
    it('records the beat once, after the scene, then walks the player back to where they stood in the square', async () => {
        const { scene, due, order } = hallStandIn();
        const staged = vi.fn();
        expect(await tell(scene, { story: NAMES, back: BACK }, staged)).toBe(true);
        expect(scene.storyDirector.played).toHaveBeenCalledOnce();
        const [beat, ownedBy] = vi.mocked(scene.storyDirector.played).mock.calls[0] as unknown[];
        expect(beat).toBe(due);
        // Not tied to the visit: the way back cannot cancel the write.
        expect(ownedBy).toBeUndefined();
        expect(order).toEqual(['told', 'played', 'back']);
        expect(scene.player.inputLocked).toBe(true);
        const [to, data] = vi.mocked(scene.transitionTo).mock.calls[0] as unknown[];
        expect(to).toBe(Scenes.HubWorld);
        expect(readStandAt(data)).toEqual({ at: BACK.at, facing: BACK.facing });
        expect(staged).toHaveBeenCalled();
    });

    it('with no way back, fades the hall back up and leaves it to the player', async () => {
        const { scene, camera } = hallStandIn();
        expect(await tell(scene, { story: NAMES, back: null })).toBe(true);
        expect(scene.storyDirector.played).toHaveBeenCalledOnce();
        expect(scene.transitionTo).not.toHaveBeenCalled();
        expect(camera.fadeIn).toHaveBeenCalledOnce();
        expect(scene.player.inputLocked).toBe(false);
    });

    it('plays nothing when the beat is no longer due, and lets the hall fade in at once', async () => {
        const { scene } = hallStandIn({ held: true });
        const staged = vi.fn();
        expect(await tell(scene, { story: NAMES, back: BACK }, staged)).toBe(false);
        expect(scene.runStoryScene).not.toHaveBeenCalled();
        expect(scene.storyDirector.played).not.toHaveBeenCalled();
        expect(scene.transitionTo).not.toHaveBeenCalled();
        expect(staged).toHaveBeenCalled();
    });

    it('records nothing and goes nowhere for a scene that failed (reported) or a visit that ended under it', async () => {
        const failed = hallStandIn({ fail: true });
        expect(await tell(failed.scene, { story: NAMES, back: BACK })).toBe(false);
        expect(failed.crashReports.reported).toEqual([{ where: 'guild-hall/story', error: expect.objectContaining({ message: 'box gone' }) }]);
        expect(failed.scene.storyDirector.played).not.toHaveBeenCalled();
        expect(failed.scene.transitionTo).not.toHaveBeenCalled();

        const left = hallStandIn({ leave: true });
        expect(await tell(left.scene, { story: NAMES, back: BACK })).toBe(false);
        expect(left.scene.storyDirector.played).not.toHaveBeenCalled();
        expect(left.scene.storyState.markBeat).not.toHaveBeenCalled();
        expect(left.scene.transitionTo).not.toHaveBeenCalled();
    });

    it('plays the story an arrival carries, the hall held dark until the room is set; an ordinary arrival plays nothing', async () => {
        const arrive = async (data: object) => {
            const scene = Object.assign(Object.create(GuildHallScene.prototype), {
                installStationInput: vi.fn(),
                tellInduction: vi.fn(async () => true),
                tellHallStory: vi.fn(async (_handOff: unknown, staged: () => void) => {
                    staged();
                    return true;
                }),
                // Never reached: the room is set first.
                inductionStagingBound: () => new Promise<void>(() => undefined),
            });
            const proto = GuildHallScene.prototype as unknown as Record<string, (...a: unknown[]) => unknown>;
            // Only the hall's own read; the base scene's init wants a Phaser game.
            scene.arrivalTour = null;
            scene.arrivalStory = readGuildHallStoryHandOff(data);
            await proto['onDistrictReady'].call(scene);
            return scene;
        };
        const told = await arrive(guildHallStoryHandOffData({ story: NAMES, back: BACK }));
        expect(told.tellHallStory).toHaveBeenCalledOnce();
        expect(told.tellHallStory.mock.calls[0][0]).toEqual({ story: NAMES, back: BACK });
        expect(told.tellInduction).not.toHaveBeenCalled();
        expect(told.arrivalStory).toBeNull();

        const door = await arrive({ from: Scenes.DistrictNorth });
        expect(door.tellHallStory).not.toHaveBeenCalled();
        expect(door.tellInduction).not.toHaveBeenCalled();
    });
});
