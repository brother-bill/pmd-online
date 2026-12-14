import { describe, expect, it, vi } from 'vitest';
import { backdropTextureKey } from '../../../story/scenes/story-backdrops';
import type { BackdropPoint } from '../../../story/scenes/story-staging';
import { StoryScript } from '../../../story/lib/story-script';
import type { StoryLine, StoryTextResult } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { playStash, stashAnimations, STASH_BELL, STASH_STAGING } from './act3-square-cutscenes';
import type { Act2SquareContext } from './act2-square-cutscenes';
import { VIGNETTE_BELL_ART } from './vignette-bell-cutscene';
import type { StashLabelsStage } from '../../lib/stash-labels/stash-labels';

/**
 * A3-3b "The stash" on the hideout painting: the gang, the pair and the
 * Partner's bell pinned on it, moved between blocks (the labels, the bell,
 * "why"). Its marks are held to the painting by
 * `story-backdrop-anchors.spec.ts`; this is that each block finds its cast
 * on them, and that reduced motion places them without a walk.
 *
 * The fake camera is the painting's own 320×180, so a pinned object's
 * screen position IS its painting point.
 */

interface FakeObject {
    name: string;
    x: number;
    y: number;
    alpha: number;
    active: boolean;
    width: number;
    height: number;
    scaleX: number;
    scaleY: number;
    origin: [number, number];
    [setter: string]: unknown;
}

function fakeObject(name: string, size = { width: 32, height: 32 }): FakeObject {
    const object: FakeObject = { name, x: 0, y: 0, alpha: 1, active: true, scaleX: 1, scaleY: 1, origin: [0.5, 0.5], ...size };
    const chain = (fn: (...args: number[]) => void) => (...args: number[]) => {
        fn(...args);
        return object;
    };
    Object.assign(object, {
        setScrollFactor: chain(() => undefined),
        setDepth: chain(() => undefined),
        setAngle: chain(() => undefined),
        setVisible: chain(() => undefined),
        setAlpha: chain(alpha => void (object.alpha = alpha)),
        setScale: chain(scale => void ((object.scaleX = scale), (object.scaleY = scale))),
        setPosition: chain((x, y) => void ((object.x = x), (object.y = y))),
        setOrigin: chain((x, y) => void (object.origin = [x, y])),
        destroy: vi.fn(() => void (object.active = false)),
    });
    return object;
}

interface Cast {
    species: string;
    opts: { facing?: string; footing?: string; variant?: unknown };
    sprite: FakeObject;
    walks: string[];
    facing: string | undefined;
}

function context(opts: { still?: boolean; painting?: boolean; bellArt?: boolean } = {}) {
    const { still = false, painting = true, bellArt = true } = opts;
    const cast: Cast[] = [];
    const removed: string[] = [];
    const log: string[] = [];
    let bell: FakeObject | undefined;
    const camera = { width: 320, height: 180, shake: vi.fn() };
    // A loader asked only for what is not cached: it answers a 404 at once.
    const errorHandlers = new Set<(file: { key?: string }) => void>();
    const load = {
        isLoading: () => false,
        once: vi.fn(),
        on: vi.fn((_event: string, fn: (file: { key?: string }) => void) => void errorHandlers.add(fn)),
        off: vi.fn((_event: string, fn: (file: { key?: string }) => void) => void errorHandlers.delete(fn)),
        image: vi.fn((key: string) => {
            for (const fn of [...errorHandlers]) fn({ key });
        }),
        start: vi.fn(),
    };
    const scene = {
        cameras: { main: camera },
        assetUrl: (path: string) => `https://cdn.test/${path}`,
        load,
        textures: {
            exists: (key: string) => (key === backdropTextureKey('hideout') ? painting : key === VIGNETTE_BELL_ART.key ? bellArt : false),
        },
        add: {
            rectangle: vi.fn(() => fakeObject('sheet')),
            image: vi.fn((_x: number, _y: number, key: string) => {
                if (key === VIGNETTE_BELL_ART.key) return (bell = fakeObject('bell', { width: 16, height: 16 }));
                return fakeObject(key, { width: 320, height: 180 });
            }),
        },
        tweens: {
            // A tween that lands at once, as a finished one would.
            add: vi.fn((tween: { targets: object; duration: number; onComplete?: () => void; [prop: string]: unknown }) => {
                const { targets, duration: _duration, onComplete, ...props } = tween;
                Object.assign(targets, props);
                onComplete?.();
            }),
            killTweensOf: vi.fn(),
        },
        time: { delayedCall: vi.fn() },
    };
    const stage = {
        spawn: vi.fn(async (species: string, _at: BackdropPoint, spawnOpts: Cast['opts']) => {
            const member: Cast = { species, opts: spawnOpts, sprite: fakeObject(species), walks: [], facing: spawnOpts.facing };
            cast.push(member);
            return {
                sprite: member.sprite,
                shadow: fakeObject(`${species}-shadow`),
                driver: { pinDepth: vi.fn(), playWalk: (direction: string) => void member.walks.push(direction) },
                face: (direction: string) => void (member.facing = direction),
                species,
            };
        }),
        remove: vi.fn((actor: { species: string }) => void removed.push(actor.species)),
    };
    const hero = { species: 'Pikachu', dexNo: 25, name: 'Hero' };
    const partner = { species: 'Eevee', dexNo: 133, name: 'Partner' };
    /** Where everyone stood (painting px) while each line was said. */
    const marks = new Map<string, Record<string, BackdropPoint>>();
    const where = (sprite: FakeObject) => ({ x: Math.round(sprite.x), y: Math.round(sprite.y) });
    const ctx = {
        scene,
        stage,
        director: { wait: vi.fn(async () => undefined), emote: vi.fn(async () => undefined) },
        script: new StoryScript({ instant: (key: string) => key }, { hero, partner }),
        speciesName: (species: string) => species,
        say: vi.fn(async (lines: (string | StoryLine)[]): Promise<StoryTextResult> => {
            for (const line of lines) {
                const key = typeof line === 'string' ? line : line.text;
                log.push(key);
                const snapshot: Record<string, BackdropPoint> = {};
                for (const member of cast) snapshot[member.species] = where(member.sprite);
                if (bell) snapshot['bell'] = where(bell);
                marks.set(key, snapshot);
            }
            return {};
        }),
        waypoint: () => ({ x: 500, y: 500 }),
        npcAt: () => null,
        playerSprite: { x: 500, y: 500 },
        reducedMotion: () => still,
        playSting: vi.fn(),
        playScoreCue: vi.fn(),
        restoreTheme: vi.fn(),
        restoreCamera: vi.fn(() => void log.push('restoreCamera')),
    };
    return { ctx: ctx as unknown as Act2SquareContext, scene, stage, cast, removed, log, marks, bell: () => bell };
}

const S = STASH_STAGING;
const at = (point: BackdropPoint) => ({ x: point.x, y: point.y });

describe('playStash — A3-3b on the hideout painting', () => {
    it('paints the hideout and pins the gang and the pair on it, in the air, the pair in their own coats', async () => {
        const { ctx, cast, marks } = context();
        await playStash(ctx, { rascalReport: 'let' });
        expect(cast.map(member => member.species).sort()).toEqual(['Eevee', 'Pikachu', 'Sableye', 'Shuppet', 'Zangoose']);
        for (const member of cast) expect(member.opts.footing, member.species).toBe('air');
        for (const species of ['Pikachu', 'Eevee']) expect(cast.find(member => member.species === species)?.opts.variant).toBeDefined();
        expect(marks.get('story.act3.stash.open.1')).toMatchObject({
            Sableye: at(S.open.sableye),
            Zangoose: at(S.open.zangoose),
            Shuppet: at(S.open.nib),
            Eevee: at(S.open.partner),
            Pikachu: at(S.open.hero),
            bell: at(STASH_BELL.shelf),
        });
    });

    it('moves them between blocks: the labels, Nib to the bell, the bell to the Partner, the pair closer on "why"', async () => {
        const { ctx, marks, cast } = context();
        await playStash(ctx, { rascalReport: 'let' });
        expect(marks.get('story.act3.stash.label.1')).toMatchObject({
            Sableye: at(S.labels.sableye),
            Zangoose: at(S.labels.zangoose),
            Shuppet: at(S.labels.nib),
        });
        expect(marks.get('story.act3.stash.1')).toMatchObject({ Shuppet: at(S.bell.nib), Sableye: at(S.bell.sableye), bell: at(STASH_BELL.shelf) });
        expect(marks.get('story.act3.stash.3')).toMatchObject({ bell: at(STASH_BELL.held(S.bell.sableye, 'left')) });
        expect(marks.get('story.act3.stash.give.1')).toMatchObject({
            Sableye: at(S.give.sableye),
            bell: at(STASH_BELL.held(S.open.partner, 'left')),
        });
        const why = marks.get('story.act3.stash.4')!;
        expect(why).toMatchObject({ Eevee: at(S.why.partner), Pikachu: at(S.why.hero), bell: at(STASH_BELL.held(S.why.partner, 'left')) });
        // Closer: toward the gang, who stand to their left.
        expect(why['Eevee'].x).toBeLessThan(S.open.partner.x);
        expect(why['Pikachu'].x).toBeLessThan(S.open.hero.x);
        expect(why['Sableye'].x).toBeLessThan(why['Eevee'].x);
        // Each move is a walk, and ends facing where the block wants.
        expect(cast.find(member => member.species === 'Sableye')?.walks).toEqual(['left', 'right', 'right', 'left']);
        expect(cast.find(member => member.species === 'Eevee')?.facing).toBe('left');
    });

    it('brings Magnemite into the light only for a report', async () => {
        const reported = context();
        await playStash(reported.ctx, { rascalReport: 'report' });
        expect(reported.marks.get('story.act3.stash.report.1')).toMatchObject({ Magnemite: at(S.magnemite) });
        for (const rascalReport of ['let', null] as const) {
            const { ctx, cast, log } = context();
            await playStash(ctx, { rascalReport });
            expect(cast.map(member => member.species)).not.toContain('Magnemite');
            expect(log).not.toContain('story.act3.stash.report.1');
        }
    });

    it('under reduced motion places everyone at once and changes marks without a walk or a tween', async () => {
        const { ctx, scene, cast, marks } = context({ still: true });
        await playStash(ctx, { rascalReport: 'report' });
        expect(scene.tweens.add).not.toHaveBeenCalled();
        for (const member of cast) expect(member.walks, member.species).toEqual([]);
        expect(marks.get('story.act3.stash.label.1')).toMatchObject({ Sableye: at(S.labels.sableye) });
        expect(marks.get('story.act3.stash.4')).toMatchObject({ Eevee: at(S.why.partner), bell: at(STASH_BELL.held(S.why.partner, 'left')) });
    });

    it('stands the bell by its foot on the shelf, and plays on without it when its art is missing', async () => {
        const withBell = context();
        await playStash(withBell.ctx, { rascalReport: 'let' });
        expect(withBell.bell()?.origin).toEqual([0.5, 1]);
        const without = context({ bellArt: false });
        await playStash(without.ctx, { rascalReport: 'let' });
        expect(without.bell()).toBeUndefined();
        expect(without.log).toContain('story.act3.stash.give.1');
    });

    it('on plain black stages nobody and says every line', async () => {
        const { ctx, stage, log } = context({ painting: false });
        await playStash(ctx, { rascalReport: 'report' });
        expect(stage.spawn).not.toHaveBeenCalled();
        expect(log).toContain('story.act3.stash.label.4');
        expect(log).toContain('story.act3.stash.22');
        expect(log.at(-1)).toBe('restoreCamera');
    });

    it('strikes the cast and hands the camera back', async () => {
        const { ctx, removed, log } = context();
        await playStash(ctx, { rascalReport: 'report' });
        expect(removed.sort()).toEqual(['Eevee', 'Magnemite', 'Pikachu', 'Sableye', 'Shuppet', 'Zangoose']);
        expect(log.at(-1)).toBe('restoreCamera');
    });

    it("puts Nib's labels up for the labels block, singles out each as its line shows, and takes them down after", async () => {
        const { ctx, log } = context();
        const panel: string[] = [];
        const stash: StashLabelsStage = {
            show: (rows, highlight) =>
                void panel.push(`show ${rows.map(row => `${row.key.slice(-1)}:${row.portrait?.species ?? '-'}`).join(',')} ${highlight ?? null}`),
            highlight: index => void panel.push(`highlight ${index}`),
            hide: () => void panel.push('hide'),
        };
        const said = ctx.say;
        // The box shows each line in turn: its cue runs as it comes up.
        const say: Act2SquareContext['say'] = async lines => {
            for (const line of lines) {
                if (typeof line === 'string') continue;
                line.onShow?.();
                panel.push(`line ${line.text}`);
            }
            return said(lines);
        };
        await playStash({ ...ctx, say, stash }, { rascalReport: 'let' });
        const labels = panel.slice(panel.indexOf('line story.act3.stash.open.2') + 1, panel.indexOf('line story.act3.stash.1'));
        expect(labels).toEqual([
            // The Partner's cushion wears the Partner's face; the old dear on Canal Street has none.
            'show 1:Latias,2:Whiscash,3:-,4:Eevee null',
            'highlight 0',
            'line story.act3.stash.label.1',
            'highlight 1',
            'line story.act3.stash.label.2',
            'highlight 2',
            'line story.act3.stash.label.3',
            'highlight 3',
            'line story.act3.stash.label.4',
            'hide',
        ]);
        // Down again whatever the scene's end: nothing shows it after the labels.
        expect(panel.filter(entry => entry.startsWith('show'))).toHaveLength(1);
        expect(panel.at(-1)).toBe('hide');
        expect(log).toContain('story.act3.stash.label.4');
    });

    it('takes the labels down when the scene is cut short mid-label', async () => {
        const { ctx } = context();
        const stash = { show: vi.fn(), highlight: vi.fn(), hide: vi.fn() };
        const say: Act2SquareContext['say'] = async lines => {
            if (lines.some(line => typeof line !== 'string' && line.text === 'story.act3.stash.label.2')) throw new Error('skipped');
            return {};
        };
        await expect(playStash({ ...ctx, say, stash }, { rascalReport: 'let' })).rejects.toThrow('skipped');
        expect(stash.show).toHaveBeenCalledTimes(1);
        expect(stash.hide).toHaveBeenCalled();
    });

    it('declares every species it stages, the pair included', () => {
        const script = new StoryScript({ instant: (key: string) => key }, {
            hero: { species: 'Pikachu', dexNo: 25, name: 'Hero' },
            partner: { species: 'Eevee', dexNo: 133, name: 'Partner' },
        });
        expect(stashAnimations(script).map(need => need.species).sort()).toEqual(['Eevee', 'Magnemite', 'Pikachu', 'Sableye', 'Shuppet', 'Zangoose']);
        for (const need of stashAnimations(script)) expect(need.animations).toEqual(['Idle', 'Walk']);
    });
});
