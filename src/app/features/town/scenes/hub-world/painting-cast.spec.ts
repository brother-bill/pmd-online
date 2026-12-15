import { describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import { backdropTextureKey, overBackdrop, type StoryBackdrop } from '../../../story/scenes/story-backdrops';
import type { BackdropPoint } from '../../../story/scenes/story-staging';
import { StoryScript } from '../../../story/lib/story-script';
import type { StoryLine, StoryTextResult } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import type { CutsceneAnimationDecl } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { PAINTING_FOLD, PAINTING_GLYPH_DEPTH, PaintingCast, cueLines, paintingAnimations, type PaintingCastHost, type PaintingEntrance } from './painting-cast';
import type { Act2SquareContext } from './act2-square-cutscenes';
import type { StashLabelsStage } from '../../lib/stash-labels/stash-labels';
import { ACT3_SQUARE_LINES, HALFTURN_STAGING, HOUR_BEFORE_STAGING, NIB_STAGING, playHalfturn, playHourBefore, playNib } from './act3-square-cutscenes';
import { OBSERVATORY_STAGING, RETURNS_STAGING, playObservatory, playReturnToSender } from './act3-north-cutscenes';
import {
    HARROWFIELD_STAGING,
    LASTLIGHT_STAGING,
    NAMES_STAGING,
    EVENSONG_STAGING,
    evensongAnimations,
    RETURN_KITCHEN_STAGING,
    playHarrowfield,
    playLastlight,
    playNames,
    playEvensong,
    playReturn,
    type Act4SquareContext,
} from './act4-square-cutscenes';
import { SILHOUETTE_LOOK } from '../../../../shared/lib/cutscene-stage/memory-shades';
import { LITTLE_DANCE_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { SALTLIGHT_STAGING, playSaltlight, type Act2LandingContext } from '../district/act2-landing-cutscenes';

/**
 * Owner R5 (point 64, and Act 4): "it would be nice to see the sprites in
 * this cutscene of the pokemon. its odd just seeing the dialogue boxes and a
 * still image." Every story point that was a painting and boxes now stands
 * its speakers on the painting (`PaintingCast`); this plays each of them over
 * a fake painting and reads who stood where.
 *
 * The fake camera is the painting's own 320×180, so a pinned sprite's screen
 * position IS its painting point. Tweens land at once, every line's `onShow`
 * runs as the box would show it, and a delayed call fires at once. The marks
 * themselves are held to each painting's pixels by
 * `story-backdrop-anchors.spec.ts`.
 */

interface FakeObject {
    name: string;
    x: number;
    y: number;
    alpha: number;
    active: boolean;
    width: number;
    height: number;
    displayHeight: number;
    scaleX: number;
    [setter: string]: unknown;
}

function fakeObject(name: string, size = { width: 32, height: 32 }): FakeObject {
    const object: FakeObject = { name, x: 0, y: 0, alpha: 1, active: true, displayHeight: size.height, scaleX: 1, ...size };
    const chain = (fn: (...args: number[]) => void) => (...args: number[]) => {
        fn(...args);
        return object;
    };
    Object.assign(object, {
        setScrollFactor: chain(sf => void (object['scrollFactor'] = sf)),
        setDepth: chain(depth => void (object['depth'] = depth)),
        setAngle: chain(() => undefined),
        setVisible: chain(() => undefined),
        setOrigin: chain(() => undefined),
        setAlpha: chain(alpha => void (object.alpha = alpha)),
        setTint: chain(tint => void (object['tint'] = tint)),
        setScale: chain(() => undefined),
        setPosition: chain((x, y) => void ((object.x = x), (object.y = y))),
        setText: chain(() => undefined),
        setTintMode: chain(() => undefined),
        setBlendMode: chain(() => undefined),
        fillStyle: chain(() => undefined),
        fillCircle: chain(() => undefined),
        style: { update: () => undefined },
        destroy: vi.fn(() => void (object.active = false)),
    });
    return object;
}

interface Staged {
    species: string;
    opts: { facing?: string; footing?: string; variant?: unknown };
    sprite: FakeObject;
    walks: string[];
    facing: string | undefined;
}

type Snapshot = Record<string, { at: BackdropPoint; facing: string | undefined; alpha: number }>;

function harness(backdrop: StoryBackdrop | null, opts: { still?: boolean; painting?: boolean } = {}) {
    const { still = false, painting = true } = opts;
    const staged: Staged[] = [];
    const removed: string[] = [];
    const said: string[] = [];
    const dances: { species: string; at: string | undefined; opts: object }[] = [];
    const glyphs: { text: string; x: number; y: number; object: FakeObject }[] = [];
    /** Drawn lights (the Return's kitchen lamp), and their alpha as each line showed. */
    const lights: FakeObject[] = [];
    const lightAtLine = new Map<string, number[]>();
    const snapshots = new Map<string, Snapshot>();
    const declared: CutsceneAnimationDecl[] = [];
    /** Species spawned before the scene declared anything. */
    const undeclared: string[] = [];
    // The Return fades the square out and in around its set-up (`fadeCameraOut` settles at once here).
    const fadeListeners: (() => void)[] = [];
    const camera = {
        width: 320,
        height: 180,
        shake: vi.fn(),
        once: (_event: string, fn: () => void) => void fadeListeners.push(fn),
        off: vi.fn(),
        fadeOut: vi.fn(() => {
            for (const fn of fadeListeners.splice(0)) fn();
        }),
        fadeIn: vi.fn(),
        stopFollow: vi.fn(),
        centerOn: vi.fn(),
    };
    const errorHandlers = new Set<(file: { key?: string }) => void>();
    const scene = {
        cameras: { main: camera },
        assetUrl: (path: string) => `https://cdn.test/${path}`,
        load: {
            isLoading: () => false,
            once: vi.fn(),
            on: vi.fn((_event: string, fn: (file: { key?: string }) => void) => void errorHandlers.add(fn)),
            off: vi.fn((_event: string, fn: (file: { key?: string }) => void) => void errorHandlers.delete(fn)),
            // Anything not cached (a prop) answers a 404 at once.
            image: vi.fn((key: string) => {
                for (const fn of [...errorHandlers]) fn({ key });
            }),
            start: vi.fn(),
        },
        textures: { exists: (key: string) => painting && backdrop !== null && key === backdropTextureKey(backdrop) },
        add: {
            rectangle: vi.fn(() => fakeObject('sheet')),
            graphics: vi.fn((at: { x: number; y: number }) => {
                const object = fakeObject('light');
                object.x = at.x;
                object.y = at.y;
                lights.push(object);
                return object;
            }),
            image: vi.fn((_x: number, _y: number, key: string) => fakeObject(key, { width: 320, height: 180 })),
            text: vi.fn((x: number, y: number, text: string) => {
                const object = fakeObject(`text:${text}`);
                object.x = x;
                object.y = y;
                glyphs.push({ text, x, y, object });
                return object;
            }),
        },
        tweens: {
            add: vi.fn((tween: { targets: object; duration: number; onComplete?: () => void; [prop: string]: unknown }) => {
                const { targets, duration: _duration, onComplete, ...props } = tween;
                Object.assign(targets, props);
                onComplete?.();
            }),
            killTweensOf: vi.fn(),
        },
        time: { delayedCall: vi.fn((_ms: number, fn: () => void) => fn()) },
    };
    const stage = {
        ensureLoaded: vi.fn(async (decl: CutsceneAnimationDecl = []) => void declared.push(decl)),
        spawn: vi.fn(async (species: string, _at: BackdropPoint, spawnOpts: Staged['opts']) => {
            if (declared.length === 0) undeclared.push(species);
            const member: Staged = { species, opts: spawnOpts, sprite: fakeObject(species), walks: [], facing: spawnOpts.facing };
            member.sprite.x = _at.x;
            member.sprite.y = _at.y;
            staged.push(member);
            return {
                sprite: member.sprite,
                shadow: fakeObject(`${species}-shadow`),
                driver: { pinDepth: vi.fn(), playWalk: (direction: string) => void member.walks.push(direction) },
                face: (direction: string) => void (member.facing = direction),
                // A body on the square (the Return at the well): where it stands, a turn, a walk.
                get position() {
                    return { x: member.sprite.x, y: member.sprite.y };
                },
                faceToward: (point: BackdropPoint) => {
                    const dx = point.x - member.sprite.x;
                    const dy = point.y - member.sprite.y;
                    member.facing = Math.abs(dx) >= Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : dy < 0 ? 'up' : 'down';
                },
                walkTo: async (point: BackdropPoint) => {
                    member.walks.push(`to ${point.x},${point.y}`);
                    member.sprite.x = point.x;
                    member.sprite.y = point.y;
                },
                placeAt: (point: BackdropPoint) => {
                    member.sprite.x = point.x;
                    member.sprite.y = point.y;
                },
                species,
            };
        }),
        remove: vi.fn((actor: { species: string }) => void removed.push(actor.species)),
        destroyAll: vi.fn(),
    };
    const hero = { species: 'Pikachu', dexNo: 25, name: 'Hero' };
    const partner = { species: 'Eevee', dexNo: 133, name: 'Partner' };
    const ctx = {
        scene,
        stage,
        director: {
            wait: vi.fn(async () => undefined),
            emote: vi.fn(async () => undefined),
            panTo: vi.fn(async () => undefined),
            dance: vi.fn(async (actor: { species: string }, danceOpts: object) => {
                dances.push({ species: actor.species, at: said.at(-1), opts: danceOpts });
                return { hopped: false };
            }),
        },
        script: new StoryScript({ instant: (key: string) => key }, { hero, partner }),
        speciesName: (species: string) => species,
        // The Return's risen voices are told to a screen reader (`Act4SquareContext.announce`).
        announce: vi.fn(),
        say: vi.fn(async (lines: (string | StoryLine)[]): Promise<StoryTextResult> => {
            for (const line of lines) {
                if (typeof line === 'string') continue;
                said.push(line.text);
                line.onShow?.();
                // Let a cue's walk or entrance land before the snapshot, as a box's read time would.
                await new Promise(resolve => setTimeout(resolve, 0));
                const snapshot: Snapshot = {};
                for (const member of staged) {
                    snapshot[member.species] = {
                        at: { x: Math.round(member.sprite.x), y: Math.round(member.sprite.y) },
                        facing: member.facing,
                        alpha: member.sprite.alpha,
                    };
                }
                snapshots.set(line.text, snapshot);
                lightAtLine.set(line.text, lights.map(light => light.alpha));
            }
            return {};
        }),
        waypoint: () => ({ x: 500, y: 500 }),
        hill: () => ({ x: 140, y: 150 }),
        npcAt: () => null,
        stationAt: () => null,
        playerSprite: { x: 500, y: 500 },
        reducedMotion: () => still,
        setPlayerVisible: vi.fn(),
        playScoreCue: vi.fn(),
        playMusic: vi.fn(),
        playSfx: vi.fn(),
        restoreTheme: vi.fn(),
        restoreCamera: vi.fn(),
    };
    return { ctx, scene, stage, staged, removed, said, dances, glyphs, lights, lightAtLine, snapshots, declared, undeclared };
}

type Ctx = ReturnType<typeof harness>['ctx'];
const square = (ctx: Ctx) => ctx as unknown as Act2SquareContext;

interface SceneRow {
    name: string;
    backdrop: StoryBackdrop;
    play: (ctx: Ctx) => Promise<unknown>;
    /** Who is on the painting once it has played (the pair is Pikachu and Eevee). */
    cast: string[];
    /** Where each stood (and faced) as one line showed. */
    at: { line: string; marks: Record<string, { at: BackdropPoint; facing?: string }> };
    /**
     * Who still stands when the painting fails: a blank stage held on purpose
     * (the Return's kitchen) needs no painting. Absent: nobody.
     */
    blankStage?: string[];
}

const PAIR = ['Eevee', 'Pikachu'];

const SCENES: SceneRow[] = [
    {
        name: 'A2-1a Saltlight',
        backdrop: 'saltlight-dusk',
        play: ctx => playSaltlight(ctx as unknown as Act2LandingContext),
        cast: ['Corsola', 'Lanturn', 'Wingull', ...PAIR],
        at: {
            line: 'story.act2.saltlight.open.1',
            marks: {
                Lanturn: SALTLIGHT_STAGING.lanturn,
                Corsola: SALTLIGHT_STAGING.corsola,
                Wingull: SALTLIGHT_STAGING.wingull,
                Pikachu: SALTLIGHT_STAGING.hero,
                Eevee: SALTLIGHT_STAGING.partner,
            },
        },
    },
    {
        name: 'A3-1a Halfturn',
        backdrop: 'halfturn',
        play: ctx => playHalfturn(square(ctx)),
        cast: ['Hoothoot', 'Lapras', 'Slowpoke', ...PAIR],
        at: {
            line: 'story.act3.halfturn.open.1',
            marks: {
                Lapras: HALFTURN_STAGING.lapras,
                Hoothoot: HALFTURN_STAGING.hoothoot,
                Slowpoke: HALFTURN_STAGING.slowpoke,
                Pikachu: HALFTURN_STAGING.hero,
                Eevee: HALFTURN_STAGING.partner,
            },
        },
    },
    {
        name: 'A3-2a The Hour Before',
        backdrop: 'door-of-dusk',
        play: ctx => playHourBefore(square(ctx), { wellReply: null }),
        cast: ['Dialga', 'Palkia', ...PAIR],
        at: {
            line: 'story.act3.offer.1',
            marks: {
                Dialga: HOUR_BEFORE_STAGING.dialga,
                Palkia: HOUR_BEFORE_STAGING.palkia,
                Pikachu: HOUR_BEFORE_STAGING.hero,
                Eevee: HOUR_BEFORE_STAGING.partner,
            },
        },
    },
    {
        name: 'A3-4a Nib',
        backdrop: 'hideout',
        play: ctx => playNib(square(ctx)),
        // Pecharunt: the buyer's shadow between the far shelves (owner 2026-11-29).
        cast: ['Pecharunt', 'Sableye', 'Shuppet', 'Zangoose', ...PAIR],
        at: {
            line: 'story.act3.nib.1',
            marks: {
                Shuppet: NIB_STAGING.nameless,
                Sableye: NIB_STAGING.sableye,
                Zangoose: NIB_STAGING.zangoose,
                Pikachu: NIB_STAGING.hero,
                Eevee: NIB_STAGING.partner,
            },
        },
    },
    {
        name: 'A3-4b Return to sender',
        backdrop: 'pond-morning',
        play: ctx => playReturnToSender(square(ctx), { nibName: 'Keepsake' }),
        cast: ['Shuppet', 'Whiscash'],
        at: { line: 'story.act3.returns.open.1', marks: { Whiscash: RETURNS_STAGING.whiscash, Shuppet: RETURNS_STAGING.nib } },
    },
    {
        name: 'A3-7a The Observatory',
        backdrop: 'observatory',
        play: ctx => playObservatory(square(ctx)),
        cast: ['Alakazam', 'Charizard', 'Cubchoo', 'Tyranitar'],
        at: {
            line: 'story.act3.observatory.open.1',
            marks: {
                Alakazam: OBSERVATORY_STAGING.alakazam,
                Tyranitar: OBSERVATORY_STAGING.tyranitar,
                Charizard: OBSERVATORY_STAGING.charizard,
                Cubchoo: OBSERVATORY_STAGING.cubchoo,
            },
        },
    },
    {
        name: 'A4-1a Harrowfield',
        backdrop: 'harrowfield',
        play: ctx => playHarrowfield(square(ctx)),
        cast: ['Applin', 'Miltank', 'Skwovet', ...PAIR],
        at: {
            line: 'story.act4.harrowfield.open.1',
            marks: {
                Miltank: HARROWFIELD_STAGING.miltank,
                Skwovet: HARROWFIELD_STAGING.skwovet,
                Applin: HARROWFIELD_STAGING.applin,
                Pikachu: HARROWFIELD_STAGING.hero,
                Eevee: HARROWFIELD_STAGING.partner,
            },
        },
    },
    {
        name: 'A4-2a Lastlight',
        backdrop: 'lastlight',
        play: ctx => playLastlight(square(ctx)),
        cast: ['Kirlia', 'Lampent', 'Spiritomb', ...PAIR],
        at: {
            line: 'story.act4.lastlight.open.1',
            marks: {
                Lampent: LASTLIGHT_STAGING.lampent,
                Kirlia: LASTLIGHT_STAGING.kirlia,
                Spiritomb: LASTLIGHT_STAGING.spiritomb,
                Pikachu: LASTLIGHT_STAGING.hero,
                Eevee: LASTLIGHT_STAGING.partner,
            },
        },
    },
    {
        name: 'A4-7a Names',
        backdrop: 'guild-hall',
        play: ctx => playNames(square(ctx), { hadNickname: true }),
        cast: ['Ampharos', 'Sableye', 'Shuppet', 'Zangoose', ...PAIR],
        at: {
            line: 'story.act4.names.open.1',
            marks: {
                Ampharos: NAMES_STAGING.ampharos,
                Shuppet: NAMES_STAGING.nib,
                Sableye: NAMES_STAGING.sableye,
                Zangoose: NAMES_STAGING.zangoose,
                Pikachu: NAMES_STAGING.hero,
                Eevee: NAMES_STAGING.partner,
            },
        },
    },
    {
        name: 'A4-7c Evensong',
        backdrop: 'partner-town-dusk',
        play: ctx => playEvensong(ctx as unknown as Act4SquareContext, { lantern: 'song' }),
        cast: PAIR,
        at: {
            line: 'story.act4.evensong.open.1',
            marks: { Pikachu: EVENSONG_STAGING.hero, Eevee: EVENSONG_STAGING.partner },
        },
    },
];

describe('every painting-only story point stands its speakers on the painting (owner R5)', () => {
    for (const row of SCENES) {
        describe(row.name, () => {
            it('stands its cast on their marks, pinned over the painting (off the map), and takes them all off after', async () => {
                const h = harness(row.backdrop);
                await row.play(h.ctx);
                expect([...new Set(h.staged.map(member => member.species))].sort()).toEqual([...row.cast].sort());
                for (const member of h.staged) expect(member.opts.footing, member.species).toBe('air');
                const snapshot = h.snapshots.get(row.at.line);
                expect(snapshot, `no snapshot at ${row.at.line}`).toBeDefined();
                for (const [species, mark] of Object.entries(row.at.marks)) {
                    expect(snapshot?.[species]?.at, `${species} at ${row.at.line}`).toEqual(mark.at);
                    expect(snapshot?.[species]?.facing, `${species} facing at ${row.at.line}`).toBe(mark.facing);
                }
                expect(h.removed.sort()).toEqual(h.staged.map(member => member.species).sort());
            });

            it('declares every species it stages inside the scene, before the first spawn', async () => {
                const h = harness(row.backdrop);
                await row.play(h.ctx);
                expect(h.undeclared).toEqual([]);
                const species = h.declared.flat().map(need => need.species);
                for (const name of row.cast) expect(species, name).toContain(name);
                for (const need of h.declared.flat()) expect(need.animations.length, need.species).toBeGreaterThan(0);
            });

            it('says every line, and stages nobody, on plain black', async () => {
                const lit = harness(row.backdrop);
                await row.play(lit.ctx);
                const black = harness(row.backdrop, { painting: false });
                await row.play(black.ctx);
                expect(black.staged.map(member => member.species)).toEqual(row.blankStage ?? []);
                expect(black.stage.ensureLoaded).toHaveBeenCalledTimes(row.blankStage ? 1 : 0);
                expect(black.said).toEqual(lit.said);
            });

            it('under reduced motion stands the same cast, and nobody walks', async () => {
                const h = harness(row.backdrop, { still: true });
                await row.play(h.ctx);
                expect([...new Set(h.staged.map(member => member.species))].sort()).toEqual([...row.cast].sort());
                for (const member of h.staged) expect(member.walks, member.species).toEqual([]);
            });
        });
    }
});

describe('A4-7c Evensong: the little dance at the bakery (R61)', () => {
    it('has the Partner do the little dance as "takes the bun, bites" shows, facing the bakery, and nobody else', async () => {
        for (const still of [false, true]) {
            const h = harness('partner-town-dusk', { still });
            await playEvensong(h.ctx as unknown as Act4SquareContext, { lantern: null });
            expect(h.dances).toEqual([
                { species: 'Eevee', at: 'story.act4.evensong.lane.1b', opts: { facing: EVENSONG_STAGING.partner.facing, reducedMotion: still } },
            ]);
        }
    });

    it('dances nobody on plain black, and says the same lines', async () => {
        const h = harness('partner-town-dusk', { painting: false });
        await playEvensong(h.ctx as unknown as Act4SquareContext, { lantern: null });
        expect(h.dances).toEqual([]);
        expect(h.said).toContain('story.act4.evensong.lane.1b');
    });

    it('declares the little dance for the Partner, and the hero standing', () => {
        const script = new StoryScript({ instant: (key: string) => key }, {
            hero: { species: 'Pikachu', dexNo: 25, name: 'Hero' },
            partner: { species: 'Eevee', dexNo: 133, name: 'Partner' },
        });
        expect(evensongAnimations(script)).toEqual([
            { species: 'Pikachu', animations: ['Idle'] },
            { species: 'Eevee', animations: ['Idle', ...LITTLE_DANCE_ANIMATIONS] },
        ]);
    });
});

describe('the scenes act on the painting', () => {
    it('A3-4a: Sableye shouts (💢 over him, on the painting\'s layer), the Partner walks over and sits, and Nib tries the name on', async () => {
        const h = harness('hideout');
        await playNib(square(h.ctx));
        const shout = h.glyphs.find(glyph => glyph.text === '💢');
        expect(shout).toBeDefined();
        expect(shout?.x).toBe(NIB_STAGING.sableye.at.x);
        expect(shout?.object['scrollFactor']).toBe(0);
        expect(shout?.object['depth']).toBe(PAINTING_GLYPH_DEPTH);
        expect(shout?.object.active).toBe(false);
        const eevee = h.staged.find(member => member.species === 'Eevee')!;
        expect(eevee.walks).toEqual(['left']);
        expect(h.snapshots.get('story.act3.nib.after.1')?.['Eevee']).toMatchObject({ at: NIB_STAGING.sit, facing: 'up' });
        expect(h.glyphs.filter(glyph => glyph.text === '♪').map(glyph => glyph.x)).toContain(NIB_STAGING.nameless.at.x);
    });

    it("A3-4a: Nib's labels come up as it looks along the shelves, for that one line, and are down when the scene ends", async () => {
        const h = harness('hideout');
        const panel: string[] = [];
        const stash: StashLabelsStage = {
            show: rows => void panel.push(`show ${rows.map(row => row.portrait?.species ?? '-').join(',')} @ ${h.said.at(-1)}`),
            highlight: index => void panel.push(`highlight ${index} @ ${h.said.at(-1)}`),
            hide: () => void panel.push(`hide @ ${h.said.at(-1)}`),
        };
        await playNib({ ...square(h.ctx), stash });
        expect(panel).toEqual([
            'show Latias,Whiscash,-,Eevee @ story.act3.nib.6',
            'hide @ story.act3.nib.7',
            // The scene's end takes it down however it ended.
            'hide @ story.act3.nib.after.1',
        ]);
    });

    it('A3-4a: the buyer\'s shadow shows between the far shelves, black, for the giggle, and is gone before the shelf (owner 2026-11-29)', async () => {
        const h = harness('hideout');
        await playNib(square(h.ctx));
        const shadow = h.staged.find(member => member.species === 'Pecharunt')!;
        expect(shadow.sprite['tint']).toBe(0x000000);
        expect(h.snapshots.get('story.act3.nib.shadow.1')?.['Pecharunt']?.at).toEqual(NIB_STAGING.shadow);
        // Faded out (or already taken off) by the time Sableye speaks.
        expect(h.snapshots.get('story.act3.nib.1')?.['Pecharunt']?.alpha ?? 0).toBe(0);
        expect(h.removed).toContain('Pecharunt');
        expect(h.said.indexOf('story.act3.nib.shadow.1')).toBe(h.said.indexOf('story.act3.nib.open.2') + 1);
        expect(h.glyphs.some(glyph => glyph.text === '!' && glyph.x === NIB_STAGING.hero.at.x)).toBe(true);
    });

    it('A3-4a: the faces in the box follow the table, every speaker with an emotion, the keys as they were', () => {
        const nib = ACT3_SQUARE_LINES.nib;
        for (const line of Object.values(nib).flat()) if (line.who !== 'narrator') expect(line.emotion, line.key).toBeDefined();
        // Owner 2026-11-29 (points 69, 70): the pair notice the name is gone (3b, 3c), between the old lines.
        expect(nib.shelf.map(line => line.key)).toEqual([1, 2, 3, '3b', '3c', 4, 5, 6, 7].map(n => `story.act3.nib.${n}`));
    });

    it('A3-2a: Palkia folds in on the opening line, the Partner walks to the door and off past the hero to the stairs', async () => {
        const h = harness('door-of-dusk');
        await playHourBefore(square(h.ctx), { wellReply: null });
        expect(h.snapshots.get('story.act3.offer.open.1')?.['Palkia']?.at).toEqual(HOUR_BEFORE_STAGING.palkia.at);
        expect(h.snapshots.get('story.act3.offer.18')?.['Eevee']).toMatchObject({ at: HOUR_BEFORE_STAGING.threshold, facing: 'up' });
        expect(h.snapshots.get('story.act3.offer.close.1')?.['Pikachu']?.facing).toBe('down');
        const eevee = h.staged.find(member => member.species === 'Eevee')!;
        expect(eevee.walks).toHaveLength(2);
        expect(eevee.walks[0]).toBe('up-left');
    });

    it('A3-2a: the evening song comes in at the door, stops as it shuts, and the scene\'s own track comes back for the hold (ticket #5223)', async () => {
        const h = harness('door-of-dusk');
        const ctx = Object.assign(h.ctx, {
            playScoreCue: vi.fn(() => void h.said.push('♪cue')),
            stopMusic: vi.fn(() => void h.said.push('♪stop')),
            playScoreOpening: vi.fn(() => void h.said.push('♪opening')),
        });
        await playHourBefore(square(ctx), { wellReply: null });
        const at = (marker: string) => h.said.indexOf(marker);
        expect(at('♪cue')).toBe(h.said.indexOf('story.act3.offer.door.1') - 1);
        expect(at('♪stop')).toBe(h.said.indexOf('story.act3.offer.shut.1') - 1);
        expect(at('♪opening')).toBe(h.said.indexOf('story.act3.offer.22') - 1);
        expect(ctx.stopMusic).toHaveBeenCalledOnce();
    });
});

/** The Return's bodies on its blank stage (the kitchen): pinned there in the air, not the square's. */
const painted = (h: ReturnType<typeof harness>) => h.staged.filter(member => member.opts.footing === 'air');

describe('A4-6c The Return: the kitchen on a blank stage (owner R5), the well and the hill in the square', () => {
    it('pins only the kitchen\'s silhouette; the pair on the hill sit on the square (`act4-return-cutscene.spec.ts`)', async () => {
        const h = harness(null);
        await playReturn(h.ctx as unknown as Act4SquareContext, { vow: 'remember', raikouWaiting: false });
        expect(painted(h).map(member => member.species)).toEqual(['Pikachu']);
        const hill = h.snapshots.get('story.act4.return.hill.1')!;
        expect(Object.keys(hill).sort()).toEqual(['Eevee', 'Pikachu']);
        expect(h.scene.load.image).not.toHaveBeenCalled();
    });

    it('declares every species it stages before the first spawn', async () => {
        const h = harness(null);
        await playReturn(h.ctx as unknown as Act4SquareContext, { vow: null, raikouWaiting: false });
        expect(h.undeclared).toEqual([]);
        const species = h.declared.flat().map(need => need.species);
        for (const name of PAIR) expect(species, name).toContain(name);
    });

    it('under reduced motion nobody walks, on the blank stage or in the square', async () => {
        const h = harness(null, { still: true });
        await playReturn(h.ctx as unknown as Act4SquareContext, { vow: null, raikouWaiting: false });
        for (const member of h.staged) expect(member.walks, member.species).toEqual([]);
    });
});

describe("A4-6c's kitchen, on a blank stage (owner 2026-11-29: how the hero comes back)", () => {
    const line = (n: number) => `story.act4.return.across.${n}`;

    it('stands the hero as a silhouette in the lamplight, turns them to the pull, and rings the bell over them', async () => {
        const h = harness(null);
        await playReturn(h.ctx as unknown as Act4SquareContext, { vow: null, raikouWaiting: false });
        const shape = painted(h)[0];
        expect(shape.species).toBe('Pikachu');
        expect(shape.sprite['tint']).toBe(SILHOUETTE_LOOK.ink);
        expect(h.snapshots.get(line(1))?.['Pikachu']).toMatchObject({ at: RETURN_KITCHEN_STAGING.hero.at });
        expect(h.snapshots.get(line(2))?.['Pikachu']?.facing).toBe('right');
        expect(h.glyphs.some(glyph => glyph.text === '♪' && glyph.x === RETURN_KITCHEN_STAGING.hero.at.x)).toBe(true);
        // One lamp, behind the hero: lit through the lines, out on "Then you turn off the lamp".
        expect(h.lights).toHaveLength(1);
        expect(h.lights[0]).toMatchObject(RETURN_KITCHEN_STAGING.lamp);
        expect(h.lightAtLine.get(line(4))).toEqual([1]);
        expect(h.lightAtLine.get(line(5))).toEqual([0]);
        expect(h.lights[0].active).toBe(false);
    });

    it('walks the hero away into the dark on the last line, fading as they go, and strikes the kitchen before the bell', async () => {
        const h = harness(null);
        await playReturn(h.ctx as unknown as Act4SquareContext, { vow: null, raikouWaiting: false });
        const shape = painted(h)[0];
        expect(shape.walks).toHaveLength(1);
        expect(shape.walks[0]).toMatch(/right/);
        expect(h.snapshots.get(line(6))?.['Pikachu']).toMatchObject({ at: RETURN_KITCHEN_STAGING.away, alpha: 0 });
        expect(shape.sprite.active === false || h.removed.includes('Pikachu')).toBe(true);
        // The kitchen's hero is gone before the hill's pair stands.
        expect(h.removed.indexOf('Pikachu')).toBe(0);
    });

    it('under reduced motion: no walk, the lamp cut, the same lines', async () => {
        const h = harness(null, { still: true });
        await playReturn(h.ctx as unknown as Act4SquareContext, { vow: null, raikouWaiting: false });
        expect(painted(h)[0].walks).toEqual([]);
        expect(h.lightAtLine.get(line(5))).toEqual([0]);
        expect(h.said).toContain(line(6));
    });
});

describe('paintingAnimations and cueLines', () => {
    it('declares Idle for those who stand and Idle and Walk for those who cross, once per species', () => {
        expect(paintingAnimations([{ species: 'Eevee' }, { species: 'Eevee', walks: true }, { species: 'Lapras' }])).toEqual([
            { species: 'Eevee', animations: ['Idle', 'Walk'] },
            { species: 'Lapras', animations: ['Idle'] },
        ]);
        // A dancer adds the little dance's own set, once (Walk is already in for a walker).
        expect(paintingAnimations([{ species: 'Eevee', walks: true, dances: true }, { species: 'Lapras', dances: true }])).toEqual([
            { species: 'Eevee', animations: ['Idle', 'Walk', 'Hop'] },
            { species: 'Lapras', animations: ['Idle', ...LITTLE_DANCE_ANIMATIONS] },
        ]);
    });

    it('runs a cue as its line shows, after the line\'s own', () => {
        const order: string[] = [];
        const lines = cueLines(
            [
                { text: 'a', onShow: () => void order.push('own a') },
                { text: 'b' },
            ] as StoryLine[],
            { 0: () => void order.push('cue a'), 1: () => void order.push('cue b') },
        );
        for (const line of lines) line.onShow?.();
        expect(order).toEqual(['own a', 'cue a', 'cue b']);
    });
});

describe('PaintingCast.enter: the fold arrival (doc 70 §14 item 4)', () => {
    const role = { species: 'Palkia', facing: 'left', at: { x: 232, y: 114 } } as const;

    /** Hold the door of dusk, enter Palkia with `entrance`, and report every tween that ran (an instant change is not one). */
    async function enter(entrance: number | PaintingEntrance | undefined, still = false) {
        const h = harness('door-of-dusk', { still });
        const held = await overBackdrop(h.scene as unknown as Phaser.Scene, 'door-of-dusk', 0);
        const cast = await PaintingCast.stand<'palkia'>(h.ctx as unknown as PaintingCastHost, held, {}, { still, animations: [] });
        const tweens: { target: string; from: Record<string, unknown>; to: Record<string, unknown>; duration: number }[] = [];
        const instant = h.scene.tweens.add.getMockImplementation()!;
        h.scene.tweens.add.mockImplementation(tween => {
            const { targets, duration, onComplete: _onComplete, ease: _ease, ...to } = tween;
            const target = targets as FakeObject;
            tweens.push({ target: target.name, from: Object.fromEntries(Object.keys(to).map(key => [key, target[key]])), to, duration });
            instant(tween);
        });
        const sheetsBefore = h.scene.add.rectangle.mock.calls.length;
        const actor = await cast.enter('palkia', role, entrance);
        const palkia = h.staged.find(member => member.species === 'Palkia')!;
        return { tweens, flashes: h.scene.add.rectangle.mock.calls.length - sheetsBefore, actor, palkia };
    }

    it('flashes once, pale and well under the door of dusk\'s own flare, then opens the body from a seam at its mark', async () => {
        const { tweens, flashes, actor, palkia } = await enter({ arrive: 'fold' });
        expect(actor).not.toBeNull();
        expect(flashes).toBe(1);
        // The door's flare in A3-2a peaks at 0.45 of a warm color.
        expect(PAINTING_FOLD.peak).toBeLessThan(0.45 * 0.75);
        const flashUp = tweens.findIndex(tween => tween.target === 'sheet' && tween.to['alpha'] === PAINTING_FOLD.peak);
        const unfold = tweens.findIndex(tween => tween.target === 'Palkia');
        expect(flashUp).toBeGreaterThanOrEqual(0);
        expect(unfold).toBeGreaterThan(flashUp);
        expect(tweens[unfold]).toEqual({ target: 'Palkia', from: { scaleX: 0 }, to: { scaleX: 1 }, duration: PAINTING_FOLD.unfoldMs });
        // No fade: the fold is the whole entrance, and the flash goes back out.
        expect(tweens.filter(tween => tween.target === 'Palkia')).toHaveLength(1);
        expect(tweens.filter(tween => tween.target === 'sheet').map(tween => tween.to['alpha'])).toEqual([PAINTING_FOLD.peak, 0]);
        expect(palkia.sprite).toMatchObject({ x: role.at.x, y: role.at.y, alpha: 1, scaleX: 1 });
    });

    it('under reduced motion cuts to the mark: no flash, no fold, no tween at all', async () => {
        const { tweens, flashes, actor, palkia } = await enter({ arrive: 'fold' }, true);
        expect(actor).not.toBeNull();
        expect(tweens).toEqual([]);
        expect(flashes).toBe(0);
        expect(palkia.sprite).toMatchObject({ x: role.at.x, y: role.at.y, alpha: 1, scaleX: 1 });
    });

    it('leaves every other entrance as it was: a fade at the mark, no flash', async () => {
        for (const entrance of [undefined, 900, { inMs: 900 }, { arrive: 'fade' as const }]) {
            const { tweens, flashes, palkia } = await enter(entrance);
            expect(flashes, JSON.stringify(entrance)).toBe(0);
            expect(tweens.map(tween => [tween.target, tween.to]), JSON.stringify(entrance)).toEqual([['Palkia', { alpha: 1 }]]);
            expect(tweens[0]?.duration, JSON.stringify(entrance)).toBe(typeof entrance === 'number' ? 900 : (entrance?.inMs ?? 500));
            expect(palkia.sprite.scaleX).toBe(1);
        }
    });
});
