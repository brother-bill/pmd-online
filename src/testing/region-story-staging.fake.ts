import { vi, type Mock } from 'vitest';
import type { StagePoint } from '../app/shared/lib/cutscene-stage/cutscene-stage';
import type { StoryLine } from '../app/features/story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { StoryScript } from '../app/features/story/lib/story-script';
import type { RegionStoryContext } from '../app/features/town/scenes/region/region-story-staging';
import { fakeCrashReports } from './fake-crash-reports';

/**
 * A recording stage for a story scene told on a region map
 * (`region-story-staging.ts`'s context): what each beat did, in order, as
 * `events` (`spawn:<species>`, `walk:<species>`, `place:<species>`,
 * `turn:<species>`, `emote:<species>:<glyph>`, `sparkle:<species|point>`,
 * `dance:<species>`,
 * `say:<key>`, `sfx:<key>`, `pan`, `cut`, `fade-out`, `lamp:<alpha>`,
 * `prop:<texture key>@<x>,<y>`, `player:shown|hidden`, `restore-camera`),
 * the keys said, the bodies stood up and struck, the props laid, and the
 * grade's and the lamp's parts. A line's cue (`onShow`) runs just before its
 * `say:` event. Every prop loads unless it is `missing`. Every wait resolves at
 * once. For the scene's own spec, beside its ground run (`region-stage-cases.ts`).
 */

export const REGION_STORY_HERO = { species: 'Pikachu', dexNo: 25, name: 'Hero' };
export const REGION_STORY_PARTNER = { species: 'Eevee', dexNo: 133, name: 'Partner' };

/** The cast every region story spec tells its scene with: keys come back as their own text. */
export function regionStoryScript(): StoryScript {
    return new StoryScript({ instant: (key: string) => key }, { hero: REGION_STORY_HERO, partner: REGION_STORY_PARTNER });
}

export interface FakeRegionActor {
    species: string;
    position: StagePoint;
    footing: string;
    direction: string;
    alpha: number;
    sprite: { x: number; y: number };
    walkTo: Mock;
    face: Mock;
    faceToward: Mock;
    setAlpha: Mock;
}

export interface FakeRegionPart {
    destroyed: boolean;
    alpha: number;
}

/** A prop a scene laid on the map (`placeMapProp`). */
export interface FakeRegionProp {
    key: string;
    at: StagePoint;
    scale: number;
    destroyed: boolean;
}

/** What `regionStoryStaging` hands a spec. */
export interface RegionStoryStaging {
    ctx: RegionStoryContext;
    raw: { script: StoryScript; say: Mock; playSfx: Mock; setPlayerVisible: Mock; standPlayer: Mock; restoreCamera: Mock };
    events: string[];
    said: string[];
    actors: FakeRegionActor[];
    removed: FakeRegionActor[];
    grade: FakeRegionPart[];
    lamp: FakeRegionPart[];
    props: FakeRegionProp[];
    camera: { stopFollow: Mock; centerOn: Mock; fadeOut: Mock; fadeIn: Mock };
    stage: { ensureLoaded: Mock; spawn: Mock; place: Mock; remove: Mock };
    director: { panTo: Mock; wait: Mock; emote: Mock; sparkle: Mock; dance: Mock };
    find(species: string): FakeRegionActor | undefined;
    /** The index of the first event matching, or -1. */
    at(event: string): number;
}

export function regionStoryStaging(opts: {
    anchor: (name: string) => StagePoint | null;
    still?: boolean;
    missing?: readonly string[];
    failOn?: string;
}): RegionStoryStaging {
    const events: string[] = [];
    const said: string[] = [];
    const actors: FakeRegionActor[] = [];
    const removed: FakeRegionActor[] = [];
    const grade: FakeRegionPart[] = [];
    const lamp: FakeRegionPart[] = [];
    const props: FakeRegionProp[] = [];
    let loadError: ((file: { key: string }) => void) | undefined;
    const fadeListeners: (() => void)[] = [];
    const camera = {
        stopFollow: vi.fn(),
        centerOn: vi.fn(() => void events.push('cut')),
        once: (_event: string, fn: () => void) => void fadeListeners.push(fn),
        off: () => camera,
        fadeOut: vi.fn(() => {
            events.push('fade-out');
            for (const fn of fadeListeners.splice(0)) fn();
        }),
        fadeIn: vi.fn(() => void events.push('fade-in')),
        width: 960,
        height: 540,
    };
    const part = (into: FakeRegionPart[], kind: 'grade' | 'lamp') => {
        const made = {
            destroyed: false,
            alpha: 1,
            setScrollFactor: () => made,
            setDepth: () => made,
            setBlendMode: () => made,
            setAlpha: (alpha: number) => {
                made.alpha = alpha;
                if (kind === 'lamp' && into.indexOf(made) === 0) events.push(`lamp:${alpha}`);
                return made;
            },
            destroy: () => void (made.destroyed = true),
        };
        into.push(made);
        return made;
    };
    const tweens = {
        add: vi.fn((config: { targets: unknown; alpha?: number }) => {
            // A tween lands where it was headed: the lamp's glow is the first lamp part.
            if (config.targets === lamp[0] && typeof config.alpha === 'number') events.push(`lamp:${config.alpha}`);
            return {};
        }),
        killTweensOf: () => undefined,
    };
    const image = (x: number, y: number, key: string) => {
        events.push(`prop:${key}@${x},${y}`);
        const made = {
            ...{ key, at: { x, y }, scale: 1, destroyed: false },
            setScale: (scale: number) => {
                made.scale = scale;
                return made;
            },
            setDepth: () => made,
            destroy: () => void (made.destroyed = true),
        };
        props.push(made);
        return made;
    };
    const scene = {
        cameras: { main: camera },
        add: { rectangle: () => part(grade, 'grade'), circle: () => part(lamp, 'lamp'), image },
        tweens,
        // Story props (`loadStoryProp`): held at once, unless missing.
        assetUrl: (path: string) => path,
        load: {
            once: () => undefined,
            on: (_event: string, fn: (file: { key: string }) => void) => void (loadError = fn),
            off: () => undefined,
            // A missing prop is a load error.
            image: (key: string) => loadError?.({ key }),
            isLoading: () => true,
        },
        textures: { exists: (key: string) => !opts.missing?.some(name => key.includes(name)) },
    };
    const place = (actor: FakeRegionActor, at: StagePoint) => {
        actor.position = { ...at };
        actor.sprite.x = at.x;
        actor.sprite.y = at.y;
    };
    const stage = {
        ensureLoaded: vi.fn(async () => void events.push('ensureLoaded')),
        spawn: vi.fn(async (species: string, at: StagePoint, spawnOpts: { facing?: string; footing?: string }) => {
            events.push(`spawn:${species}`);
            if (opts.missing?.includes(species)) return null;
            const actor: FakeRegionActor = {
                species,
                position: { ...at },
                footing: spawnOpts.footing ?? 'ground',
                direction: spawnOpts.facing ?? 'down',
                alpha: 1,
                sprite: { x: at.x, y: at.y },
                walkTo: vi.fn(async (to: StagePoint) => {
                    events.push(`walk:${species}`);
                    place(actor, to);
                }),
                face: vi.fn((direction: string) => void (actor.direction = direction)),
                faceToward: vi.fn(() => void events.push(`turn:${species}`)),
                setAlpha: vi.fn((alpha: number) => {
                    actor.alpha = alpha;
                    return actor;
                }),
            };
            actors.push(actor);
            return actor;
        }),
        place: vi.fn((actor: FakeRegionActor, at: StagePoint) => {
            events.push(`place:${actor.species}`);
            place(actor, at);
        }),
        remove: vi.fn((actor: FakeRegionActor) => void removed.push(actor)),
    };
    const over = (target: { x: number; y: number }) => actors.find(actor => actor.sprite === target)?.species ?? `${target.x},${target.y}`;
    const director = {
        panTo: vi.fn(async () => void events.push('pan')),
        wait: vi.fn(async () => undefined),
        emote: vi.fn(async (target: { x: number; y: number }, glyph: string) => void events.push(`emote:${over(target)}:${glyph}`)),
        sparkle: vi.fn(async (target: { x: number; y: number }) => void events.push(`sparkle:${over(target)}`)),
        dance: vi.fn(async (actor: { sprite: { x: number; y: number } }) => void events.push(`dance:${over(actor.sprite)}`)),
    };
    const text = (line: string | StoryLine) => (typeof line === 'string' ? line : line.text);
    const ctx = {
        scene,
        stage,
        director,
        script: regionStoryScript(),
        speciesName: (species: string) => species,
        say: vi.fn(async (lines: (string | StoryLine)[]) => {
            for (const line of lines) {
                const key = text(line);
                if (opts.failOn === key) throw new Error(`a beat threw at ${key}`);
                // A line's cue runs as it shows (`cueLines`), just before it is said.
                if (typeof line !== 'string') line.onShow?.();
                said.push(key);
                events.push(`say:${key}`);
            }
            return {};
        }),
        anchor: opts.anchor,
        reducedMotion: () => opts.still === true,
        playSfx: vi.fn((key: string) => void events.push(`sfx:${key}`)),
        setPlayerVisible: vi.fn((visible: boolean) => void events.push(`player:${visible ? 'shown' : 'hidden'}`)),
        standPlayer: vi.fn(),
        restoreCamera: vi.fn(() => void events.push('restore-camera')),
    };
    const find = (species: string) => actors.find(actor => actor.species === species);
    /** The index of the first event matching, or -1. */
    const at = (event: string) => events.indexOf(event);
    return { ctx: ctx as unknown as RegionStoryContext, raw: ctx, events, said, actors, removed, grade, lamp, props, camera, stage, director, find, at };
}

/** A region scene double for `RegionScene.tellRegionStory`, recording what it played and where it went. */
export interface RegionTellingDouble {
    scene: Record<string, unknown>;
    crashReports: ReturnType<typeof fakeCrashReports>;
    playedBeat: Mock;
    transitionTo: Mock;
    fadeIn: Mock;
    leave(): void;
}

export function regionTellingDouble(proto: object, extra: Record<string, unknown> = {}): RegionTellingDouble {
    let active = true;
    const crashReports = fakeCrashReports();
    const playedBeat = vi.fn(async () => undefined);
    const transitionTo = vi.fn(async () => undefined);
    const fadeIn = vi.fn();
    const scene = Object.assign(Object.create(proto) as object, {
        storyVisit: 0,
        arrivalStory: null,
        crashReports,
        scene: { isActive: () => active },
        cameras: { main: { fadeIn } },
        buildStoryScript: async () => regionStoryScript(),
        storyDirector: { playedBeat },
        regionStoryContext: () => ({}),
        runStoryScene: vi.fn(async (_script: unknown, _portraits: unknown, play: () => Promise<unknown>) => play()),
        transitionTo,
        ...extra,
    }) as Record<string, unknown>;
    return { scene, crashReports, playedBeat, transitionTo, fadeIn, leave: () => void (active = false) };
}
