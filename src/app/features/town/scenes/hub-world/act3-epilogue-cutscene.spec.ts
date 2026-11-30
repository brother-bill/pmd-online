import { describe, expect, it, vi } from 'vitest';
import { playOnSquare, SQUARE_CASES, squareSceneFaults, type SquareCase } from '../../../../../testing/square-stage-cases';
import type { CutsceneAnimationDecl, CutsceneStage, StageActor, StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { CUTSCENE_WALK_ANIMATIONS, SPRITE_STILL_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { StoryScript } from '../../../story/lib/story-script';
import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import {
    ACT3_NORTH_LINES,
    ALAKAZAM_CHARTER_CHOICE,
    CHARIZARD_LETTER_STAGING,
    CHARTER_PAY_SFX,
    CHARTER_STAGING,
    charizardLetterAnimations,
    overdueCharterAnimations,
    playCharizardLetter,
    playCharter,
    type CharterAnswer,
    type NorthDragon,
} from './act3-north-cutscenes';
import type { Act2SquareContext } from './act2-square-cutscenes';

/**
 * Act 3's epilogue on the square (doc 70 §10.1), staged: Charizard's letter
 * read at the job board, the pair in front of it, and the OVERDUE charter
 * settled at Persian's bank, the pair walking there.
 *
 * Both casts are held to the square's ground here, on both squares and from
 * every arrival point (`squareSceneFaults`, the scenes' `stage-audit`
 * marker in `act3-north-cutscenes.ts`), the charter's walk with motion on;
 * the rest is read off one recorded run.
 */

type Play = (ctx: Act2SquareContext) => Promise<unknown>;

interface Look {
    kind: 'pan' | 'cut';
    at: StagePoint;
}

interface RunOptions {
    reducedMotion?: boolean;
    hero?: Record<string, unknown>;
    /** The charter's answer (`alakazam-charter`); none: the box closed without one. */
    answer?: CharterAnswer;
}

const LIVE = SQUARE_CASES[0];
const keys = (table: readonly { key: string }[]) => table.map(entry => entry.key);
const markFrom = (origin: StagePoint, mark: { dx: number; dy: number }): StagePoint => ({ x: origin.x + mark.dx, y: origin.y + mark.dy });
const boardOf = (square: SquareCase): StagePoint => {
    const row = square.layout.stations.find(candidate => candidate.key === 'board')!;
    const at = square.anchors.get(row.anchor) ?? row;
    return { x: at.x, y: at.y };
};
const bankOf = (square: SquareCase): StagePoint => {
    const row = square.layout.stations.find(candidate => candidate.key === 'bank')!;
    const at = square.anchors.get(row.anchor) ?? row;
    return { x: at.x, y: at.y };
};
/** Plays every line's `onShow` as the box would, keeps what was said, and answers the charter's choice. */
function sayingBox(said: string[], answer?: CharterAnswer, onLine?: (key: string) => void) {
    return async (lines: (string | StoryLine)[]) => {
        for (const line of lines) {
            if (typeof line === 'string') continue;
            said.push(line.text);
            onLine?.(line.text);
            line.onShow?.();
        }
        return answer ? { [ALAKAZAM_CHARTER_CHOICE.id]: answer } : {};
    };
}

/** One run on a square, with the camera, director, box, sound and stage recorded. */
async function recordedRun(square: SquareCase, play: Play, opts: RunOptions = {}) {
    const said: string[] = [];
    const looks: Look[] = [];
    const lookAtLine = new Map<string, Look | undefined>();
    const facingAtLine = new Map<string, Map<string, string>>();
    const emotes: { over: string; glyph: string; line: string | undefined }[] = [];
    const spawns: { species: string; at: StagePoint; opts: Record<string, unknown> }[] = [];
    const actors: { species: string; actor: StageActor }[] = [];
    const removed: string[] = [];
    const order: string[] = [];
    const sfx: { key: string; line: string | undefined }[] = [];
    const playerVisible: boolean[] = [];
    const restoreCamera = vi.fn();
    const sprites = new Map<unknown, string>();
    const bankAt = bankOf(square);
    let line: string | undefined;
    const hero = { species: 'Pikachu', dexNo: 25, name: 'Hero', ...opts.hero };
    const partner = { species: 'Eevee', dexNo: 133, name: 'Partner' };
    const script = new StoryScript({ instant: (key: string) => key }, { hero, partner });
    const camera = {
        stopFollow: vi.fn(),
        centerOn: (x: number, y: number) => void looks.push({ kind: 'cut', at: { x, y } }),
    };
    const nameOf = (target: unknown): string => {
        const sprite = sprites.get(target);
        if (sprite) return sprite;
        const point = target as StagePoint;
        return point.x === bankAt.x && point.y === bankAt.y ? 'Persian (station)' : '?';
    };
    const director = {
        panTo: async (at: StagePoint) => void looks.push({ kind: 'pan', at: { x: at.x, y: at.y } }),
        emote: async (target: unknown, glyph: string) => void emotes.push({ over: nameOf(target), glyph, line }),
        wait: async () => undefined,
    };
    const run = await playOnSquare(
        square,
        square.layout.descriptor.spawnDefault,
        async ctx => {
            const stage = ctx['stage'] as CutsceneStage;
            const ensureLoaded = stage.ensureLoaded.bind(stage);
            stage.ensureLoaded = async (decl?: CutsceneAnimationDecl) => {
                order.push('ensureLoaded');
                await ensureLoaded(decl);
            };
            const spawn = stage.spawn.bind(stage);
            stage.spawn = async (species, at, spawnOpts = {}) => {
                order.push(`spawn ${species}`);
                spawns.push({ species, at: { ...at }, opts: { ...spawnOpts } });
                const actor: StageActor | null = await spawn(species, at, spawnOpts);
                if (actor) {
                    sprites.set(actor.sprite, species);
                    actors.push({ species, actor });
                }
                return actor;
            };
            const remove = stage.remove.bind(stage);
            stage.remove = (actor: StageActor) => {
                removed.push(sprites.get(actor.sprite) ?? '?');
                remove(actor);
            };
            const scene = new Proxy(ctx['scene'] as object, {
                get: (target, key) => (key === 'cameras' ? { main: camera } : Reflect.get(target, key)),
            });
            return play({ ...ctx, scene, director } as unknown as Act2SquareContext);
        },
        {
            script,
            reducedMotion: () => opts.reducedMotion ?? true,
            say: sayingBox(said, opts.answer, key => {
                line = key;
                lookAtLine.set(key, looks.at(-1));
                facingAtLine.set(key, new Map(actors.map(entry => [entry.species, entry.actor.direction])));
            }),
            playSfx: (key: string) => void sfx.push({ key, line }),
            setPlayerVisible: (visible: boolean) => void playerVisible.push(visible),
            restoreCamera,
        },
    );
    return { ...run, said, looks, lookAtLine, facingAtLine, emotes, spawns, removed, order, sfx, playerVisible, restoreCamera, script };
}

const letter = (dragon: NorthDragon = 'reshiram'): Play => ctx => playCharizardLetter(ctx, { dragon });
const charter = (canPay: boolean, charge: () => Promise<boolean> = async () => true): Play => ctx => playCharter(ctx, { canPay, charge });

for (const square of SQUARE_CASES) {
    describe(`Act 3's epilogue keeps to the ground: ${square.name}`, () => {
        for (const [name, play, reducedMotion] of [
            ['the letter', letter(), true],
            ['the charter, walked', charter(true), false],
            ['the charter, set down (reduced motion)', charter(false), true],
        ] as const) {
            it(`${name}: stands the pair on the ground, and walks it clear of every collider`, async () => {
                const overrides = { say: sayingBox([], 'pay'), reducedMotion: () => reducedMotion };
                const run = (ctx: Record<string, unknown>) => play(ctx as unknown as Act2SquareContext);
                expect(await squareSceneFaults(square, run, overrides)).toEqual([]);
                const { cast } = await playOnSquare(square, square.layout.descriptor.spawnDefault, run, overrides);
                // An early return cannot pass for clean ground.
                expect(cast.map(entry => entry.species).sort()).toEqual(['Eevee', 'Pikachu']);
                if (!reducedMotion) expect(cast.every(entry => entry.walks.length === 1)).toBe(true);
            });
        }
    });
}

describe("§10.1 Charizard's letter, staged", () => {
    const L = ACT3_NORTH_LINES.letter;

    it('says every line of the table in order, the P.S. by the dragon (no text changes)', async () => {
        for (const dragon of ['reshiram', 'zekrom'] as const) {
            const run = await recordedRun(LIVE, letter(dragon));
            expect(run.said).toEqual([...keys(L.open), ...keys(L.text), ...keys(L[dragon])]);
        }
    });

    it('declares Idle for the pair before the first spawn, and spawns nobody undeclared', async () => {
        const run = await recordedRun(LIVE, letter());
        expect(run.order[0]).toBe('ensureLoaded');
        const decl = charizardLetterAnimations(run.script);
        for (const need of decl) expect(need.animations).toEqual(SPRITE_STILL_ANIMATIONS);
        const declared = new Set(decl.map(need => need.species));
        for (const { species } of run.spawns) expect(declared.has(species), `${species} is spawned undeclared`).toBe(true);
    });

    it('spawns only the hero and the Partner (the narrator has no body), in front of the board and turned to it, the walker hidden', async () => {
        const run = await recordedRun(LIVE, letter(), { hero: { shiny: true } });
        const board = boardOf(LIVE);
        expect(run.spawns.map(entry => entry.species)).toEqual(['Pikachu', 'Eevee']);
        const [hero, partner] = run.spawns;
        expect(hero.at).toEqual(markFrom(board, CHARIZARD_LETTER_STAGING.hero));
        expect(partner.at).toEqual(markFrom(board, CHARIZARD_LETTER_STAGING.partner));
        expect(hero.at.x).toBeLessThan(partner.at.x);
        expect(hero.opts['variant']).toEqual({ shiny: true });
        expect(run.cast.every(entry => entry.walks.length === 0)).toBe(true);
        for (const species of ['Pikachu', 'Eevee']) expect(run.facingAtLine.get(L.open[0].key)?.get(species), species).toMatch(/^up/);
        expect(run.playerVisible).toEqual([false, true]);
    });

    it('holds the camera on the board: a pan, or a cut under reduced motion', async () => {
        for (const reducedMotion of [true, false]) {
            const run = await recordedRun(LIVE, letter(), { reducedMotion });
            const at = markFrom(boardOf(LIVE), CHARIZARD_LETTER_STAGING.camera);
            for (const key of [...keys(L.open), ...keys(L.text), ...keys(L.reshiram)]) {
                expect(run.lookAtLine.get(key), key).toEqual({ kind: reducedMotion ? 'cut' : 'pan', at });
            }
        }
    });

    it('turns the Partner back to the hero with a "…" before the P.S., and only then', async () => {
        const run = await recordedRun(LIVE, letter());
        expect(run.emotes).toEqual([{ over: 'Eevee', glyph: '…', line: L.text.at(-1)!.key }]);
        expect(run.facingAtLine.get(L.text.at(-1)!.key)?.get('Eevee')).toMatch(/^up/);
        // The Partner stands right of the hero: looking back is looking left.
        expect(run.facingAtLine.get(L.reshiram[0].key)?.get('Eevee')).toBe('left');
        expect(run.facingAtLine.get(L.reshiram[0].key)?.get('Pikachu')).toMatch(/^up/);
    });

    it('plays the lines over the square when the map has no board, staging nobody', async () => {
        const run = await recordedRun(LIVE, ctx => playCharizardLetter({ ...ctx, stationAt: () => null }, { dragon: 'reshiram' }));
        expect(run.spawns).toEqual([]);
        expect(run.said).toEqual([...keys(L.open), ...keys(L.text), ...keys(L.reshiram)]);
        expect(run.restoreCamera).toHaveBeenCalledOnce();
    });

    it('strikes the set and gives everything back when the box fails mid-scene', async () => {
        const playerVisible: boolean[] = [];
        const restoreCamera = vi.fn();
        const removed: unknown[] = [];
        let lines = 0;
        await expect(
            playOnSquare(
                LIVE,
                LIVE.layout.descriptor.spawnDefault,
                ctx => {
                    const stage = ctx['stage'] as CutsceneStage;
                    const remove = stage.remove.bind(stage);
                    stage.remove = actor => (removed.push(actor), remove(actor));
                    return playCharizardLetter(ctx as unknown as Act2SquareContext, { dragon: 'zekrom' });
                },
                {
                    say: async () => {
                        if (++lines === 2) throw new Error('box closed');
                        return {};
                    },
                    setPlayerVisible: (visible: boolean) => void playerVisible.push(visible),
                    restoreCamera,
                },
            ),
        ).rejects.toThrow('box closed');
        expect(removed).toHaveLength(2);
        expect(playerVisible).toEqual([false, true]);
        expect(restoreCamera).toHaveBeenCalledOnce();
    });
});

describe('§10.1 the OVERDUE charter, staged', () => {
    const L = ACT3_NORTH_LINES.charter;
    const fee = L.fee[0].key;
    const mochi = L.mochi.find(entry => entry.key === 'story.act3.charter.mochi.5')!.key;
    const beforeAsk = [...keys(L.open), ...keys(L.mochi), ...keys(L.fee)];

    it('says every line of the table in order, by the answer (no text changes)', async () => {
        const paid = await recordedRun(LIVE, charter(true), { answer: 'pay' });
        expect(paid.said).toEqual([...beforeAsk, ALAKAZAM_CHARTER_CHOICE.prompt, ...keys(L.pay)]);
        const short = await recordedRun(LIVE, charter(false), { answer: 'leave' });
        expect(short.said).toEqual([...beforeAsk, ...keys(L.short), ALAKAZAM_CHARTER_CHOICE.prompt, ...keys(L.leave)]);
    });

    it('declares Idle and Walk for the pair before the first spawn, and spawns nobody undeclared', async () => {
        const run = await recordedRun(LIVE, charter(true), { answer: 'pay' });
        expect(run.order[0]).toBe('ensureLoaded');
        const decl = overdueCharterAnimations(run.script);
        for (const need of decl) expect(need.animations).toEqual(CUTSCENE_WALK_ANIMATIONS);
        const declared = new Set(decl.map(need => need.species));
        for (const { species } of run.spawns) expect(declared.has(species), `${species} is spawned undeclared`).toBe(true);
    });

    it('declares a hero and Partner of one species once', () => {
        const same = { species: 'Eevee', dexNo: 133, name: 'Eevee' };
        const script = new StoryScript({ instant: (key: string) => key }, { hero: same, partner: same });
        expect(overdueCharterAnimations(script)).toEqual([{ species: 'Eevee', animations: CUTSCENE_WALK_ANIMATIONS }]);
        expect(charizardLetterAnimations(script)).toEqual([{ species: 'Eevee', animations: SPRITE_STILL_ANIMATIONS }]);
    });

    it('walks the pair from the walker to the street in front of the bank, the camera panning there; Persian is never staged', async () => {
        const run = await recordedRun(LIVE, charter(true), { answer: 'pay', reducedMotion: false, hero: { shiny: true } });
        const bank = bankOf(LIVE);
        const start = LIVE.layout.descriptor.spawnDefault;
        expect(run.spawns.map(entry => entry.species)).toEqual(['Pikachu', 'Eevee']);
        const [hero, partner] = run.spawns;
        expect(hero.at).toEqual({ x: start.x, y: start.y });
        expect(hero.opts['variant']).toEqual({ shiny: true });
        const heroCast = run.cast.find(entry => entry.species === 'Pikachu')!;
        const partnerCast = run.cast.find(entry => entry.species === 'Eevee')!;
        expect(heroCast.walks.map(walk => walk.asked)).toEqual([markFrom(bank, CHARTER_STAGING.hero)]);
        expect(partnerCast.walks.map(walk => walk.asked)).toEqual([markFrom(bank, CHARTER_STAGING.partner)]);
        expect(partner.at.x).toBeGreaterThan(hero.at.x);
        for (const key of [...beforeAsk, ...keys(L.pay)]) {
            expect(run.lookAtLine.get(key), key).toEqual({ kind: 'pan', at: markFrom(bank, CHARTER_STAGING.camera) });
        }
        // At the counter, both face Persian behind it.
        for (const species of ['Pikachu', 'Eevee']) expect(run.facingAtLine.get(L.open[0].key)?.get(species), species).toMatch(/^up/);
        expect(run.playerVisible).toEqual([false, true]);
    });

    it('sets the pair down at the counter under reduced motion: no walks, and a cut', async () => {
        const run = await recordedRun(LIVE, charter(true), { answer: 'pay', reducedMotion: true });
        const bank = bankOf(LIVE);
        const [hero, partner] = run.spawns;
        expect(hero.at).toEqual(markFrom(bank, CHARTER_STAGING.hero));
        expect(partner.at).toEqual(markFrom(bank, CHARTER_STAGING.partner));
        expect(run.cast.every(entry => entry.walks.length === 0)).toBe(true);
        expect(run.looks).toEqual([{ kind: 'cut', at: markFrom(bank, CHARTER_STAGING.camera) }]);
    });

    it('puts a "!" over the Partner at the mochi, a "!" over Persian as the fee is named, then the money sound and a "♪" over her on a payment', async () => {
        const charge = vi.fn(async () => true);
        const run = await recordedRun(LIVE, charter(true, charge), { answer: 'pay' });
        expect(charge).toHaveBeenCalledOnce();
        expect(run.emotes).toEqual([
            { over: 'Eevee', glyph: '!', line: mochi },
            { over: 'Persian (station)', glyph: '!', line: fee },
            { over: 'Persian (station)', glyph: '♪', line: L.pay[0].key },
        ]);
        // The sound, after the choice and before Persian's thanks.
        expect(run.sfx).toEqual([{ key: CHARTER_PAY_SFX, line: ALAKAZAM_CHARTER_CHOICE.prompt }]);
    });

    it('puts a "…" over the Partner when the team cannot pay, and no sound', async () => {
        const charge = vi.fn(async () => true);
        const run = await recordedRun(LIVE, charter(false, charge), { answer: 'pay' });
        expect(charge).not.toHaveBeenCalled();
        expect(run.emotes).toEqual([
            { over: 'Eevee', glyph: '!', line: mochi },
            { over: 'Persian (station)', glyph: '!', line: fee },
            { over: 'Eevee', glyph: '…', line: L.short[0].key },
        ]);
        expect(run.sfx).toEqual([]);
        expect(run.said.at(-1)).toBe(L.leave[0].key);
    });

    it('a leave, or a payment that fails, is a leave with no sound and no "♪"', async () => {
        for (const [answer, charge] of [
            ['leave', async () => true],
            ['pay', async () => false],
        ] as const) {
            const run = await recordedRun(LIVE, charter(true, charge), { answer });
            expect(run.sfx, answer).toEqual([]);
            expect(run.emotes.map(entry => entry.glyph), answer).toEqual(['!', '!']);
            expect(run.said.at(-1), answer).toBe(L.leave[0].key);
        }
    });

    it('returns the answer the hub records', async () => {
        const answers: unknown[] = [];
        for (const answer of ['pay', 'leave', undefined] as const) {
            await recordedRun(LIVE, async ctx => answers.push(await playCharter(ctx, { canPay: true, charge: async () => true })), { answer });
        }
        expect(answers).toEqual(['pay', 'leave', 'leave']);
    });

    it('strikes the set and gives everything back when the box fails mid-scene', async () => {
        const playerVisible: boolean[] = [];
        const restoreCamera = vi.fn();
        const removed: unknown[] = [];
        await expect(
            playOnSquare(
                LIVE,
                LIVE.layout.descriptor.spawnDefault,
                ctx => {
                    const stage = ctx['stage'] as CutsceneStage;
                    const remove = stage.remove.bind(stage);
                    stage.remove = actor => (removed.push(actor), remove(actor));
                    return playCharter(ctx as unknown as Act2SquareContext, { canPay: true, charge: async () => true });
                },
                {
                    reducedMotion: () => false,
                    say: async () => {
                        throw new Error('box closed');
                    },
                    setPlayerVisible: (visible: boolean) => void playerVisible.push(visible),
                    restoreCamera,
                },
            ),
        ).rejects.toThrow('box closed');
        expect(removed).toHaveLength(2);
        expect(playerVisible).toEqual([false, true]);
        expect(restoreCamera).toHaveBeenCalledOnce();
    });
});
