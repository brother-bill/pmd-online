import { describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import { StoryScript } from '../../../story/lib/story-script';
import { oldWellAnimations, oldWellMark, playOldWell, WELL_REPLY_CHOICE } from './act2-well-cutscene';
import type { OLD_WELL_MARKS, WellReply } from './act2-well-cutscene';
import { playWell } from './act4-square-cutscenes';
import type { Act2SquareContext } from './act2-square-cutscenes';
import { CRACKED_BELL_HANG, oldWellFootprint, oldWellLook, oldWellSheet, OLD_WELL_POINT } from './square-old-well';
import type { StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { CUTSCENE_WALK_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { BALANCE } from '../../../../shared/config/balance.config';
import { WALKER_FEET_DY } from '../../../../core/scenes/district-kit/district-plumbing';
import { playOnSquare, SQUARE_CASES, squareGrid, squareSceneFaults } from '../../../../../testing/square-stage-cases';
import { onGround } from '../../../../../testing/stage-walk-audit';

/** `Well_Old.None` / `Well_Old_Gray.None`: one 42×52 frame. */
const ART = { w: 42, h: 52 } as const;

describe('the Old Well (doc 68 §3.2 item 7)', () => {
    it('is hidden until the map lists it, gray until day 7, its colour after', () => {
        expect(oldWellLook({ listed: false, remembered: false })).toBe('hidden');
        expect(oldWellLook({ listed: true, remembered: false })).toBe('gray');
        expect(oldWellLook({ listed: true, remembered: true })).toBe('remembered');
        expect(oldWellSheet('gray')).toBe('Well_Old_Gray');
        expect(oldWellSheet('remembered')).toBe('Well_Old');
    });

    it('collides at its rim, under the art', () => {
        const rim = oldWellFootprint(ART.h);
        expect(rim.y + rim.h).toBeLessThanOrEqual(OLD_WELL_POINT.y + ART.h / 2);
        expect(rim.y).toBeGreaterThan(OLD_WELL_POINT.y);
        expect(rim.x).toBeLessThan(OLD_WELL_POINT.x);
        expect(rim.x + rim.w).toBeGreaterThan(OLD_WELL_POINT.x);
        expect(rim.x).toBeGreaterThanOrEqual(OLD_WELL_POINT.x - ART.w / 2);
        expect(rim.x + rim.w).toBeLessThanOrEqual(OLD_WELL_POINT.x + ART.w / 2);
    });

    it("stands in the plaza's bottom-right corner, down and a little right of where it first stood (owner 2026-11-04)", () => {
        // It was (544,298), across the east-west road; `square-v5-reach.spec.ts` walks the roads with it standing.
        expect(OLD_WELL_POINT).toEqual({ x: 547, y: 352 });
    });

    it("hangs the cracked bell on the well's own post, inside its art", () => {
        const x = OLD_WELL_POINT.x + CRACKED_BELL_HANG.dx;
        const y = OLD_WELL_POINT.y + CRACKED_BELL_HANG.dy;
        expect(Math.abs(x - OLD_WELL_POINT.x)).toBeLessThanOrEqual(ART.w / 2);
        expect(Math.abs(y - OLD_WELL_POINT.y)).toBeLessThanOrEqual(ART.h / 2);
    });
});

/** Just enough Phaser for `lightScene`: chainable shapes, instant tweens. */
function fakeScene(): Phaser.Scene {
    const shape = () => {
        const obj: Record<string, unknown> = { active: true, alpha: 0 };
        for (const method of ['setScrollFactor', 'setDepth', 'setAlpha', 'setY', 'setAngle', 'setPosition', 'setBlendMode', 'setOrigin']) {
            obj[method] = () => obj;
        }
        obj['destroy'] = vi.fn();
        return obj;
    };
    return {
        cameras: { main: { width: 320, height: 180, shake: vi.fn() } },
        add: { rectangle: shape, circle: shape },
        tweens: {
            add: (config: { onComplete?: () => void }) => config.onComplete?.(),
            killTweensOf: vi.fn(),
        },
        time: { delayedCall: (_ms: number, fn: () => void) => fn() },
    } as unknown as Phaser.Scene;
}

/** A stage actor that only remembers what it was told: where it stands, the way it faces, its walks. */
function fakeActor(species: string, at: StagePoint, opts: Record<string, unknown>) {
    const actor = {
        species,
        opts,
        position: { ...at },
        direction: (opts['facing'] as string | undefined) ?? 'down',
        walks: [] as StagePoint[],
        face: vi.fn((direction: string) => void (actor.direction = direction)),
        faceToward: vi.fn((point: StagePoint) => {
            actor.direction = Math.abs(point.x - actor.position.x) >= Math.abs(point.y - actor.position.y)
                ? (point.x < actor.position.x ? 'left' : 'right')
                : (point.y < actor.position.y ? 'up' : 'down');
        }),
        walkTo: vi.fn(async (point: StagePoint) => {
            actor.walks.push({ ...point });
            actor.position = { ...point };
        }),
        placeAt: vi.fn((point: StagePoint) => void (actor.position = { ...point })),
    };
    return actor;
}
type FakeActor = ReturnType<typeof fakeActor>;

function wellContext(opts: { reply?: WellReply; still?: boolean } = {}) {
    const hero = { rosterId: 'hero', dexNo: 25, name: 'Pikachu', species: 'Pikachu' };
    const partner = { rosterId: 'partner', dexNo: 133, name: 'Eevee', species: 'Eevee' };
    const panTo = vi.fn(() => Promise.resolve());
    const wait = vi.fn(() => Promise.resolve());
    const director = new Proxy({ panTo, wait } as Record<string, unknown>, {
        get: (target, key: string) => target[key] ?? vi.fn(() => Promise.resolve()),
    });
    const actors: FakeActor[] = [];
    /** Each line block as the box got it, with the way the pair faced when it opened. */
    const blocks: { keys: string[]; partner?: string; hero?: string }[] = [];
    const byName = (species: string) => actors.find(actor => actor.species === species);
    const stage = {
        spawn: vi.fn(async (species: string, at: StagePoint, spawnOpts: Record<string, unknown> = {}) => {
            const actor = fakeActor(species, at, spawnOpts);
            actors.push(actor);
            return actor;
        }),
        destroyAll: vi.fn(),
    };
    const say = vi.fn(async (lines: unknown[]) => {
        blocks.push({
            // The fake translator answers each key with itself.
            keys: lines.map(line => (line as StoryLine).choice?.id ?? (line as StoryLine).text),
            partner: byName('Eevee')?.direction,
            hero: byName('Pikachu')?.direction,
        });
        return opts.reply ? { [WELL_REPLY_CHOICE.id]: opts.reply } : {};
    });
    const ctx = {
        scene: fakeScene(),
        stage,
        director,
        script: new StoryScript({ instant: (key: string) => key } as never, { hero, partner } as never),
        speciesName: (s: string) => s,
        say,
        reducedMotion: () => opts.still ?? true,
        setPlayerVisible: vi.fn(),
        playNightTheme: vi.fn(),
        restoreTheme: vi.fn(),
        restoreCamera: vi.fn(),
    } as unknown as Act2SquareContext;
    return { ctx, panTo, wait, stage, actors, blocks, partner: () => byName('Eevee')!, hero: () => byName('Pikachu')! };
}

describe("the well's scenes frame the well where it stands", () => {
    it('A2-5d "The old well" pans to the point it is handed', async () => {
        const { ctx, panTo } = wellContext();
        await playOldWell(ctx, { well: OLD_WELL_POINT, keptBellPromise: false });
        expect(panTo).toHaveBeenCalledWith(OLD_WELL_POINT, 0);
        expect(ctx.restoreCamera).toHaveBeenCalled();
    });

    it('A4-7d, Ho-Oh at the well, pans there too', async () => {
        const { ctx, panTo } = wellContext();
        await playWell(ctx, { well: OLD_WELL_POINT });
        expect(panTo).toHaveBeenCalledWith(OLD_WELL_POINT, 0);
        expect(ctx.restoreCamera).toHaveBeenCalled();
    });
});

describe('A2-5d "The old well": the Partner on the rim (CS-4)', () => {
    const seat = (mark: keyof typeof OLD_WELL_MARKS) => oldWellMark(OLD_WELL_POINT, mark);

    it('sits the Partner on the rim as a post, and stands the hero beside the well in place of the hidden walker', async () => {
        const { ctx, actors, partner, hero, stage } = wellContext();
        await playOldWell(ctx, { well: OLD_WELL_POINT, keptBellPromise: false });
        expect(actors.map(actor => actor.species).sort()).toEqual(['Eevee', 'Pikachu']);
        expect(stage.spawn).toHaveBeenCalledWith('Eevee', seat('partnerSeat'), expect.objectContaining({ footing: 'post' }));
        expect(stage.spawn).toHaveBeenCalledWith('Pikachu', seat('beside'), expect.objectContaining({ post: seat('heroSeat') }));
        // The hero is a walker (its spawn judged by the ground), with the rim seat as its one step off it.
        expect(hero().opts['footing']).toBeUndefined();
        expect(partner().opts['variant']).toBeDefined();
        expect(hero().opts['variant']).toBeDefined();
        expect(vi.mocked(ctx.setPlayerVisible).mock.calls[0]).toEqual([false]);
    });

    it('turns the Partner up toward the bell for the bell lines, and not before', async () => {
        const { ctx, blocks } = wellContext({ reply: 'met' });
        await playOldWell(ctx, { well: OLD_WELL_POINT, keptBellPromise: true });
        const open = blocks.find(block => block.keys[0] === 'story.act2.well.open.1')!;
        const bell = blocks.find(block => block.keys[0] === 'story.act2.well.bell.1')!;
        expect(open.partner).toBe('down');
        expect(open.hero).toBe('right');
        expect(bell.partner).toBe('up');
    });

    it('walks the hero onto the rim beside the Partner on the sit reply, before its line', async () => {
        const { ctx, hero, blocks } = wellContext({ reply: 'sit', still: false });
        await playOldWell(ctx, { well: OLD_WELL_POINT, keptBellPromise: false });
        expect(hero().walks).toEqual([seat('heroSeat')]);
        expect(hero().placeAt).not.toHaveBeenCalled();
        expect(hero().position).toEqual(seat('heroSeat'));
        expect(blocks.find(block => block.keys[0] === 'story.act2.well.reply.sit.1')).toBeDefined();
    });

    it.each(['unwish', 'met'] as const)('leaves the hero standing beside the well on %s', async reply => {
        const { ctx, hero } = wellContext({ reply, still: false });
        await playOldWell(ctx, { well: OLD_WELL_POINT, keptBellPromise: false });
        expect(hero().walkTo).not.toHaveBeenCalled();
        expect(hero().position).toEqual(seat('beside'));
    });

    it('under reduced motion, sets the hero down on the rim with no walk', async () => {
        const { ctx, hero, panTo, wait } = wellContext({ reply: 'sit', still: true });
        await playOldWell(ctx, { well: OLD_WELL_POINT, keptBellPromise: false });
        expect(hero().walkTo).not.toHaveBeenCalled();
        expect(hero().placeAt).toHaveBeenCalledWith(seat('heroSeat'));
        expect(panTo).toHaveBeenCalledWith(OLD_WELL_POINT, 0);
        expect(wait).toHaveBeenLastCalledWith(200);
    });

    it('at the close, the Partner faces the hero, then both look up while the camera holds on the bell', async () => {
        const { ctx, blocks, wait, partner } = wellContext({ reply: 'sit', still: false });
        await playOldWell(ctx, { well: OLD_WELL_POINT, keptBellPromise: false });
        const close = blocks.find(block => block.keys[0] === 'story.act2.well.close.1')!;
        // The hero sits to the Partner's left.
        expect(close.partner).toBe('left');
        expect(close.keys).toEqual(['story.act2.well.close.1', 'story.act2.well.close.2', 'story.act2.well.close.3']);
        const last = blocks.at(-1)!;
        expect(last.keys).toEqual(['story.act2.well.close.4']);
        expect(last).toMatchObject({ partner: 'up', hero: 'up' });
        expect(partner().faceToward).toHaveBeenCalled();
        expect(wait).toHaveBeenLastCalledWith(1400);
    });

    it('strikes the pair and gives the walker back, even when the box throws', async () => {
        const { ctx, stage } = wellContext();
        vi.mocked(ctx.say).mockRejectedValueOnce(new Error('box closed'));
        await expect(playOldWell(ctx, { well: OLD_WELL_POINT, keptBellPromise: false })).rejects.toThrow('box closed');
        expect(stage.destroyAll).toHaveBeenCalled();
        expect(vi.mocked(ctx.setPlayerVisible).mock.calls.at(-1)).toEqual([true]);
        expect(ctx.restoreCamera).toHaveBeenCalled();
    });

    it('declares the pair, walking and standing', () => {
        const hero = { rosterId: 'hero', dexNo: 25, name: 'Pikachu', species: 'Pikachu' };
        const partner = { rosterId: 'partner', dexNo: 133, name: 'Eevee', species: 'Eevee' };
        const script = new StoryScript({ instant: (key: string) => key } as never, { hero, partner } as never);
        expect(oldWellAnimations(script)).toEqual([
            { species: 'Pikachu', animations: CUTSCENE_WALK_ANIMATIONS },
            { species: 'Eevee', animations: CUTSCENE_WALK_ANIMATIONS },
        ]);
    });

    it("seats both on the rim, drawn in front of the well's ring, a short step from the cobbles beside it", () => {
        const rim = oldWellFootprint(ART.h);
        for (const mark of ['partnerSeat', 'heroSeat'] as const) {
            const at = seat(mark);
            expect(at.x).toBeGreaterThan(rim.x);
            expect(at.x).toBeLessThan(rim.x + rim.w);
            // Feet below the art's foot: the feet sort puts them over the ring, not behind it.
            expect(at.y + WALKER_FEET_DY).toBeGreaterThan(OLD_WELL_POINT.y + ART.h / 2);
        }
        expect(seat('heroSeat').x).toBeLessThan(seat('partnerSeat').x);
        const beside = seat('beside');
        expect(Math.hypot(seat('heroSeat').x - beside.x, seat('heroSeat').y - beside.y)).toBeLessThanOrEqual(BALANCE.walkUpPromptRadiusPx);
    });
});

/**
 * The ground audit (`hub-cutscene-ground.spec.ts`'s "every staged cast is
 * audited" reads this file's marker in `act2-well-cutscene.ts`): the scene
 * played on a real stage over both squares, from every arrival, with the
 * sit walk taken.
 */
describe('A2-5d "The old well" holds its cast to the square', () => {
    const sit = { say: async () => ({ [WELL_REPLY_CHOICE.id]: 'sit' }), reducedMotion: () => false };
    const play = (ctx: Record<string, unknown>) => playOldWell(ctx as unknown as Act2SquareContext, { well: OLD_WELL_POINT, keptBellPromise: true });

    for (const square of SQUARE_CASES) {
        it(`${square.name}: the pair stand where the walker could, and the hero's one step onto the rim is from the cobbles`, async () => {
            expect(await squareSceneFaults(square, play, sit)).toEqual([]);
            const run = await playOnSquare(square, square.layout.descriptor.spawnDefault, play, sit);
            expect(run.cast.map(actor => actor.species).sort()).toEqual(['Eevee', 'Pikachu']);
            const hero = run.cast.find(actor => actor.species === 'Pikachu')!;
            expect(onGround(squareGrid(square), hero.spawn)).toBe(true);
            expect(hero.walks.at(-1)?.legs.at(-1)).toEqual(oldWellMark(OLD_WELL_POINT, 'heroSeat'));
        });
    }
});
