import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CutsceneAnimationDecl } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { StoryScript } from '../../../story/lib/story-script';
import { backdropTextureKey } from '../../../story/scenes/story-backdrops';
import type { BackdropPoint } from '../../../story/scenes/story-staging';
import type { StoryLine, StoryTextResult } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import type { Act2SquareContext } from './act2-square-cutscenes';
import { ACT3_SQUARE_LINES, HOUR_BEFORE_STAGING, playHourBefore } from './act3-square-cutscenes';
import { PAINTING_FOLD, PaintingCast, type PaintingEntrance } from './painting-cast';

/**
 * A3-2a "The Hour Before": "Then the air folds, and Palkia is there too."
 * Doc 70 §14 item 4 asks for Palkia's arrival from the title screen's
 * animations, "otherwise a flash and a wipe"; the title screen has no Palkia,
 * so Palkia enters with the painting cast's `fold` (a pale flash, then the
 * body opening from a seam at its mark), cued on the opening line as its fade
 * was. What the fold draws is `painting-cast.spec.ts`'s; this pins that the
 * scene asks for it, when, and that reduced motion still cuts.
 *
 * The scene plays over a fake `door-of-dusk` (and the visit's town): a
 * 320×180 camera, so a pinned sprite's screen position is its painting
 * point; tweens land at once and every line's `onShow` runs as it is said.
 */

interface Sprite {
    name: string;
    x: number;
    y: number;
    alpha: number;
    scaleX: number;
    active: boolean;
    [key: string]: unknown;
}

function sprite(name: string): Sprite {
    const object: Sprite = { name, x: 0, y: 0, alpha: 1, scaleX: 1, active: true, width: 320, height: 180, displayHeight: 32 };
    const chain = (fn: (...args: number[]) => void) => (...args: number[]) => {
        fn(...args);
        return object;
    };
    Object.assign(object, {
        setScrollFactor: chain(() => undefined),
        setDepth: chain(() => undefined),
        setVisible: chain(() => undefined),
        setOrigin: chain(() => undefined),
        setAlpha: chain(alpha => void (object.alpha = alpha)),
        setScale: chain(() => undefined),
        setTint: chain(() => undefined),
        setText: chain(() => undefined),
        setPosition: chain((x, y) => void ((object.x = x), (object.y = y))),
        style: { update: () => undefined },
        destroy: () => void (object.active = false),
    });
    return object;
}

interface Entered {
    id: string;
    entrance: number | PaintingEntrance | undefined;
    /** The line on screen when it was called (undefined: before the first). */
    line: string | undefined;
}

const OPENING = ACT3_SQUARE_LINES.offer.open[0].key;

async function play(still: boolean) {
    const said: string[] = [];
    const entered: Entered[] = [];
    const sheets: Sprite[] = [];
    const tweened: { target: string; props: Record<string, unknown> }[] = [];
    const bodies: Sprite[] = [];
    /** Palkia as each line showed, after its cue had landed. */
    const palkiaAt = new Map<string, Pick<Sprite, 'x' | 'y' | 'alpha' | 'scaleX'>>();
    const paintings = new Set(['door-of-dusk', 'partner-town-dusk'].map(name => backdropTextureKey(name as 'door-of-dusk')));
    const scene = {
        cameras: { main: { width: 320, height: 180, shake: vi.fn() } },
        assetUrl: (path: string) => `https://cdn.test/${path}`,
        load: { isLoading: () => false, once: vi.fn(), on: vi.fn(), off: vi.fn(), image: vi.fn(), start: vi.fn() },
        textures: { exists: (key: string) => paintings.has(key) },
        add: {
            rectangle: vi.fn(() => {
                const sheet = sprite('sheet');
                sheets.push(sheet);
                return sheet;
            }),
            image: vi.fn((_x: number, _y: number, key: string) => sprite(key)),
            text: vi.fn((_x: number, _y: number, text: string) => sprite(`text:${text}`)),
        },
        tweens: {
            add: vi.fn((tween: { targets: Sprite; duration: number; onComplete?: () => void; ease?: string; [prop: string]: unknown }) => {
                const { targets, duration: _duration, onComplete, ease: _ease, ...props } = tween;
                tweened.push({ target: targets.name, props });
                Object.assign(targets, props);
                onComplete?.();
            }),
            killTweensOf: vi.fn(),
        },
        time: { delayedCall: vi.fn((_ms: number, fn: () => void) => fn()) },
    };
    const declared: CutsceneAnimationDecl[] = [];
    const stage = {
        ensureLoaded: vi.fn(async (decl: CutsceneAnimationDecl = []) => void declared.push(decl)),
        spawn: vi.fn(async (species: string, at: BackdropPoint) => {
            const body = sprite(species);
            Object.assign(body, at);
            bodies.push(body);
            return { sprite: body, shadow: sprite(`${species}-shadow`), driver: { pinDepth: vi.fn(), playWalk: vi.fn() }, face: vi.fn(), species };
        }),
        remove: vi.fn(),
    };
    const ctx = {
        scene,
        stage,
        director: { wait: vi.fn(async () => undefined), emote: vi.fn(async () => undefined) },
        script: new StoryScript({ instant: (key: string) => key }, { hero: { species: 'Pikachu', dexNo: 25, name: 'Hero' }, partner: { species: 'Eevee', dexNo: 133, name: 'Partner' } }),
        speciesName: (species: string) => species,
        say: vi.fn(async (lines: (string | StoryLine)[]): Promise<StoryTextResult> => {
            for (const line of lines) {
                if (typeof line === 'string') continue;
                said.push(line.text);
                line.onShow?.();
                // Let a cue's entrance land, as a box's read time would.
                await new Promise(resolve => setTimeout(resolve, 0));
                const body = bodies.find(each => each.name === 'Palkia');
                if (body) palkiaAt.set(line.text, { x: body.x, y: body.y, alpha: body.alpha, scaleX: body.scaleX });
            }
            return {};
        }),
        waypoint: () => ({ x: 500, y: 500 }),
        reducedMotion: () => still,
        playScoreCue: vi.fn(),
        restoreTheme: vi.fn(),
        restoreCamera: vi.fn(),
    };
    const enter = PaintingCast.prototype.enter;
    vi.spyOn(PaintingCast.prototype, 'enter').mockImplementation(function (this: PaintingCast<string>, id, role, entrance) {
        entered.push({ id, entrance, line: said.at(-1) });
        return enter.call(this, id, role, entrance);
    });
    await playHourBefore(ctx as unknown as Act2SquareContext, { wellReply: null });
    return { said, entered, sheets, tweened, palkia: palkiaAt.get(OPENING) };
}

describe('A3-2a The Hour Before: Palkia folds in (doc 70 §14 item 4)', () => {
    afterEach(() => vi.restoreAllMocks());

    it('enters Palkia with the fold on the opening line, after the rest of the summit is standing', async () => {
        const { said, entered } = await play(false);
        expect(said[0]).toBe(OPENING);
        const palkia = entered.filter(entry => entry.id === 'palkia');
        expect(palkia).toEqual([{ id: 'palkia', entrance: { arrive: 'fold' }, line: OPENING }]);
        // Dialga and the pair stand before the first line, as they always did: no fold for them.
        const before = entered.filter(entry => entry.line === undefined && ['dialga', 'hero', 'partner'].includes(entry.id));
        expect(before.map(entry => entry.id).sort()).toEqual(['dialga', 'hero', 'partner']);
        for (const entry of entered.filter(entry => entry.id !== 'palkia')) expect(entry.entrance, entry.id).not.toEqual({ arrive: 'fold' });
    });

    it('draws the fold on the painting: a pale flash, then Palkia opening from no width at its mark, open by the time the line is read', async () => {
        const { tweened, palkia } = await play(false);
        const flash = tweened.findIndex(tween => tween.target === 'sheet' && tween.props['alpha'] === PAINTING_FOLD.peak);
        const unfold = tweened.findIndex(tween => tween.target === 'Palkia' && tween.props['scaleX'] === 1);
        expect(flash).toBeGreaterThanOrEqual(0);
        expect(unfold).toBeGreaterThan(flash);
        expect(palkia).toEqual({ ...HOUR_BEFORE_STAGING.palkia.at, alpha: 1, scaleX: 1 });
    });

    it('under reduced motion asks for the same entrance and gets a cut: no flash and no fold', async () => {
        const moving = await play(false);
        vi.restoreAllMocks();
        const still = await play(true);
        expect(still.entered.find(entry => entry.id === 'palkia')).toEqual({ id: 'palkia', entrance: { arrive: 'fold' }, line: OPENING });
        expect(still.tweened.filter(tween => tween.target === 'Palkia')).toEqual([]);
        // One sheet fewer than the moving run: the fold's flash, and nothing else, is gone.
        expect(still.sheets.length).toBe(moving.sheets.length - 1);
        expect(still.palkia).toEqual({ ...HOUR_BEFORE_STAGING.palkia.at, alpha: 1, scaleX: 1 });
        expect(still.said).toEqual(moving.said);
    });
});
