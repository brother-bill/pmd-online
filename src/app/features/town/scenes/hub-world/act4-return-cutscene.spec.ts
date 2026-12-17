import { describe, expect, it } from 'vitest';
import { playOnSquare, SQUARE_CASES, squareGrid, squareSceneFaults, type SquareCase } from '../../../../../testing/square-stage-cases';
import { onGround } from '../../../../../testing/stage-walk-audit';
import type { CutsceneStage, StageActor, StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { StoryScript } from '../../../story/lib/story-script';
import {
    ACT4_RETURN_DEX_NOS,
    ACT4_RETURN_VOICE_CAST,
    ACT4_SQUARE_DEX_NOS,
    ACT4_SQUARE_LINES,
    RETURN_CROSSING_CHOICE,
    RETURN_HILL_MARKS,
    RETURN_WELL_STAGING,
    act4SquareLines,
    playReturn,
    returnHillAnimations,
    returnPathStart,
    returnWellAnimations,
    type Act4SquareContext,
    type ReturnCrossing,
} from './act4-square-cutscenes';
import { oldWellMark } from './act2-well-cutscene';
import { OLD_WELL_POINT } from './square-old-well';
import { BELL_RING_SFX } from '../../../dungeon/scenes/keeper-scenes.act4';
import { HILL_SET } from './hill-set';
import { CUTSCENE_WALK_ANIMATIONS, LITTLE_DANCE_ANIMATIONS, SPRITE_STILL_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';

/**
 * A4-6c "The Return", staged in the square (story consistency report
 * 2026-11-29, §8.3; owner: "A reunion fix is good too"). The walker is
 * hidden from the first line, the Partner sits alone on the Old Well's rim,
 * the town's voices rise out of the well as lines on screen, each after its
 * speaker's name and each announced (doc 71 §9, §15 item 13; the rise
 * itself is `rising-voices.spec.ts`'s), the hero's kitchen asks the choice
 * to go back, the bell is heard before the hero is seen, and the hero comes
 * down the hill path to the well with it ringing. Then the pair sit on the
 * square's own hill, A1-6's set (`hill-set.ts`, doc 71 §15 item 13).
 *
 * The cast is held to the square's ground on both squares and from every
 * arrival point (`squareSceneFaults`, this file's `stage-audit` marker in
 * `act4-square-cutscenes.ts`); the rest is read off one recorded run.
 */

const play =
    (answer: ReturnCrossing | null, opts: { still?: boolean } = {}, story: { raikouWaiting?: boolean } = {}) =>
    (ctx: Record<string, unknown>) =>
        playReturn({ announce: () => undefined, ...ctx, reducedMotion: () => opts.still ?? false } as unknown as Act4SquareContext, {
            vow: 'remember',
            raikouWaiting: story.raikouWaiting ?? false,
            well: OLD_WELL_POINT,
        }).then(result => result);

interface Recorded {
    answer: ReturnCrossing | null;
    /** Spawns, walks, sounds, emotes and each line by key, in order. */
    order: string[];
    spawns: { species: string; at: StagePoint; opts: Record<string, unknown> }[];
    /** Every line the box showed, with its speaker's name and face. */
    lines: { key: string; name: string | undefined; dexNo: number | undefined; choice?: boolean }[];
    /** Every line said to a screen reader (the risen voices), in order. */
    announced: string[];
    /** The Partner's facing as each voice was announced. */
    partnerAtVoice: string[];
    /** The Partner's facing as each line showed. */
    partnerFacing: Map<string, string>;
    /** Was the walker visible as each line showed? */
    walkerAtLine: Map<string, boolean>;
    actors: Map<string, StageActor>;
    /** Every body staged, in order, with its spawn's options. */
    bodies: { species: string; actor: StageActor; opts: Record<string, unknown> }[];
}

async function recordedRun(
    square: SquareCase,
    answer: ReturnCrossing | null,
    opts: { still?: boolean } = {},
    story: { raikouWaiting?: boolean } = {},
): Promise<Recorded> {
    const order: string[] = [];
    const spawns: Recorded['spawns'] = [];
    const lines: Recorded['lines'] = [];
    const partnerFacing = new Map<string, string>();
    const walkerAtLine = new Map<string, boolean>();
    const actors = new Map<string, StageActor>();
    const announced: string[] = [];
    const partnerAtVoice: string[] = [];
    const bodies: Recorded['bodies'] = [];
    const sprites = new Map<unknown, string>();
    let walker = true;
    const director = {
        panTo: async () => undefined,
        wait: async () => undefined,
        sparkle: async () => undefined,
        emote: async (target: unknown, glyph: string) => void order.push(`emote ${glyph} ${sprites.get(target) ?? '?'}`),
        dance: async (actor: StageActor, danceOpts: { facing?: string; reducedMotion?: boolean }) => {
            order.push(`dance ${sprites.get(actor.sprite) ?? '?'} ${danceOpts.facing} ${danceOpts.reducedMotion ? 'still' : 'moving'}`);
            return { hopped: !danceOpts.reducedMotion };
        },
    };
    let result: ReturnCrossing | null = null;
    await playOnSquare(
        square,
        square.layout.descriptor.spawnDefault,
        async ctx => {
            const stage = ctx['stage'] as CutsceneStage;
            const spawn = stage.spawn.bind(stage);
            stage.spawn = async (species, at, spawnOpts = {}) => {
                order.push(`spawn ${species}`);
                spawns.push({ species, at: { ...at }, opts: { ...spawnOpts } });
                const actor = await spawn(species, at, spawnOpts);
                if (actor) {
                    sprites.set(actor.sprite, species);
                    // The latest body of a species: the hero's in the square comes after the kitchen's silhouette.
                    actors.set(species, actor);
                    bodies.push({ species, actor, opts: { ...spawnOpts } });
                    const walkTo = actor.walkTo.bind(actor);
                    actor.walkTo = async (target, speed) => {
                        order.push(`walk ${species}`);
                        await walkTo(target, speed);
                    };
                }
                return actor;
            };
            result = await play(answer, opts, story)({ ...ctx, director });
        },
        {
            // The speaker's tag as the box writes it, so a risen voice reads "Whiscash: story.act4.return.voice.1".
            script: new StoryScript({ instant: (key: string, params?: { name?: string }) => (key === 'story.box.speaker' ? `${params?.name}:` : key) }, {
                hero: { species: 'Pikachu', dexNo: 25, name: 'Hero' },
                partner: { species: 'Eevee', dexNo: 133, name: 'Partner' },
            }),
            announce: (text: string) => {
                order.push(`announce ${text}`);
                announced.push(text);
                partnerAtVoice.push(actors.get('Eevee')?.direction ?? '?');
            },
            say: async (said: (string | StoryLine)[]) => {
                for (const entry of said) {
                    if (typeof entry === 'string') continue;
                    order.push(`say ${entry.text}`);
                    lines.push({ key: entry.text, name: entry.speaker?.name, dexNo: entry.speaker?.dexNo, ...(entry.choice ? { choice: true } : {}) });
                    entry.onShow?.();
                    const partner = actors.get('Eevee');
                    if (partner) partnerFacing.set(entry.text, partner.direction);
                    walkerAtLine.set(entry.text, walker);
                    if (entry.choice) return answer ? { [RETURN_CROSSING_CHOICE.id]: answer } : {};
                }
                return {};
            },
            setPlayerVisible: (visible: boolean) => {
                walker = visible;
                order.push(`walker ${visible ? 'shown' : 'hidden'}`);
            },
            playSfx: (key: string) => void order.push(`sfx ${key}`),
        },
    );
    return { answer: result, order, spawns, lines, announced, partnerAtVoice, partnerFacing, walkerAtLine, actors, bodies };
}

const [LIVE] = SQUARE_CASES;
const at = (order: string[], entry: string) => order.indexOf(entry);

describe('A4-6c "The Return": staged at the Old Well', () => {
    for (const square of SQUARE_CASES) {
        it(`keeps the Partner and the hero to the ground on ${square.name}, from every arrival`, async () => {
            expect(await squareSceneFaults(square, play('go'))).toEqual([]);
            expect(await squareSceneFaults(square, play('go', { still: true }))).toEqual([]);
        });

        it(`sits the Partner on the rim and walks the hero down from the hill's side to the cobbles beside the well, on ${square.name}`, async () => {
            const run = await recordedRun(square, 'go');
            const partner = run.spawns.find(entry => entry.species === 'Eevee')!;
            expect(partner.at).toEqual(oldWellMark(OLD_WELL_POINT, 'partnerSeat'));
            expect(partner.opts['footing']).toBe('post');
            const hill = square.anchors.get('hill') ?? square.layout.hillPoint;
            const start = returnPathStart(OLD_WELL_POINT, hill);
            // The hero in the square, not the kitchen's silhouette: the one who walks.
            const hero = run.spawns.find(entry => entry.species === 'Pikachu' && entry.opts['walkSpeed'] === RETURN_WELL_STAGING.walkPxPerSec)!;
            expect(hero.at).toEqual(start);
            expect(onGround(squareGrid(square), start)).toBe(true);
            const walker = run.bodies.find(body => body.species === 'Pikachu' && body.opts['walkSpeed'] === RETURN_WELL_STAGING.walkPxPerSec);
            expect(walker?.actor.position).toEqual(oldWellMark(OLD_WELL_POINT, 'beside'));
            // Toward the hill: up and to the left of the well, and never further than the reach.
            expect(start.x).toBeLessThan(OLD_WELL_POINT.x);
            expect(start.y).toBeLessThan(OLD_WELL_POINT.y);
            expect(Math.hypot(start.x - OLD_WELL_POINT.x, start.y - OLD_WELL_POINT.y)).toBeLessThanOrEqual(RETURN_WELL_STAGING.pathReach + 1);
        });
    }

    it('hides the walker before the first line and keeps it hidden to the last, then gives it back', async () => {
        const run = await recordedRun(LIVE, 'go');
        expect(at(run.order, 'walker hidden')).toBeLessThan(at(run.order, 'say story.act4.return.open.1'));
        expect([...run.walkerAtLine.values()].every(visible => !visible)).toBe(true);
        expect(run.order.at(-1)).toBe('walker shown');
    });

    it('raises the voices out of the well instead of boxes, each after its speaker\'s name, and announces each in order', async () => {
        for (const raikouWaiting of [false, true]) {
            const run = await recordedRun(LIVE, 'go', {}, { raikouWaiting });
            const raikou = raikouWaiting ? 'waiting' : 'running';
            expect(run.announced).toEqual([
                'Whiscash: story.act4.return.voice.1',
                'Kecleon: story.act4.return.voice.2',
                'Magnemite: story.act4.return.voice.3',
                'Lapras: story.act4.return.voice.4',
                'Hoothoot: story.act4.return.voice.5',
                'Pachirisu: story.act4.return.voice.6',
                'Sableye: story.act4.return.voice.7',
                'Chime: story.act4.return.voice.8',
                'Miltank: story.act4.return.voice.9',
                'Lugia: story.act4.return.voice.10',
                `Raikou: story.act4.return.voice.raikou.${raikou}`,
                'Okidogi: story.act4.return.voice.11',
                'Ogerpon: story.act4.return.voice.12',
                'Jirachi: story.act4.return.voice.13',
            ]);
            // No voice is a box any more; the narration around them still is.
            expect(run.lines.filter(line => /return\.voice\./.test(line.key))).toEqual([]);
            expect(run.lines.map(line => line.key)).toContain('story.act4.return.narration.1');
        }
    });

    it('holds the risen voices over the lighthouse line\'s box: after the last voice and before the narration', async () => {
        const run = await recordedRun(LIVE, 'go');
        const lastVoice = at(run.order, 'announce Jirachi: story.act4.return.voice.13');
        const lighthouse = at(run.order, 'say story.act4.return.lighthouse.1');
        expect(at(run.order, 'say story.act4.return.open.3')).toBeLessThan(at(run.order, 'announce Whiscash: story.act4.return.voice.1'));
        expect(lighthouse).toBeGreaterThan(lastVoice);
        expect(at(run.order, 'say story.act4.return.narration.1')).toBe(lighthouse + 1);
    });

    it('has the Partner look into the well for the voices and for Uxie, and turn round at the ring', async () => {
        const run = await recordedRun(LIVE, 'go');
        expect(run.partnerAtVoice).toHaveLength(14);
        expect(run.partnerAtVoice.every(facing => facing === 'up')).toBe(true);
        expect(run.partnerFacing.get('story.act4.return.why.1')).toBe('up');
        expect(run.partnerFacing.get('story.act4.return.why.1b')).toBe('up');
        expect(run.partnerFacing.get('story.act4.return.bell.1')).not.toBe('up');
        expect(run.order).toContain('emote ! Eevee');
    });

    it('rings the bell before the hero is seen, then brings the hero down with a ♪ over them', async () => {
        const run = await recordedRun(LIVE, 'go');
        const ring = at(run.order, `sfx ${BELL_RING_SFX}`);
        const heard = at(run.order, 'say story.act4.return.bell.1');
        const hero = run.order.findIndex((entry, i) => i > heard && entry === 'spawn Pikachu' && run.order.slice(heard).includes(entry));
        expect(ring).toBeGreaterThan(at(run.order, 'say story.act4.return.across.reply.go'));
        expect(ring).toBeLessThan(heard);
        expect(hero).toBeGreaterThan(heard);
        expect(at(run.order, 'walk Pikachu')).toBeGreaterThan(hero);
        expect(run.order.indexOf('emote ♪ Pikachu', hero)).toBeGreaterThan(hero);
        expect(run.partnerFacing.get('story.act4.return.bell.2')).toBe('left');
        // Then the hill.
        expect(at(run.order, 'say story.act4.return.hill.1')).toBeGreaterThan(at(run.order, 'say story.act4.return.bell.2'));
    });

    it('asks the hero to choose in the kitchen, says that answer\'s own line, and resolves with it', async () => {
        for (const answer of RETURN_CROSSING_CHOICE.options) {
            const run = await recordedRun(LIVE, answer);
            expect(run.answer).toBe(answer);
            const keys = run.lines.map(line => line.key);
            const asked = run.lines.findIndex(line => line.choice);
            expect(keys[asked - 1]).toBe('story.act4.return.across.4');
            expect(keys[asked + 1]).toBe(`story.act4.return.across.reply.${answer}`);
            expect(keys[asked + 2]).toBe('story.act4.return.across.5');
            for (const other of RETURN_CROSSING_CHOICE.options.filter(option => option !== answer)) {
                expect(keys).not.toContain(`story.act4.return.across.reply.${other}`);
            }
        }
    });

    it('goes back on the first answer\'s line when the box closed unanswered, and resolves null', async () => {
        const run = await recordedRun(LIVE, null);
        expect(run.answer).toBeNull();
        expect(run.lines.map(line => line.key)).toContain('story.act4.return.across.reply.go');
        expect(run.lines.map(line => line.key)).toContain('story.act4.return.across.6');
    });

    it('says the toll out loud: Uxie\'s line after the rope, before why it was held back', async () => {
        const keys = (await recordedRun(LIVE, 'go')).lines.map(line => line.key);
        expect(keys.indexOf('story.act4.return.why.1b')).toBe(keys.indexOf('story.act4.return.why.1') + 1);
        expect(keys.indexOf('story.act4.return.why.2')).toBe(keys.indexOf('story.act4.return.why.1b') + 1);
    });

    it('under reduced motion sets the hero down beside the well with no walk', async () => {
        const run = await recordedRun(LIVE, 'go', { still: true });
        const hero = run.spawns.find(entry => entry.species === 'Pikachu' && entry.opts['walkSpeed'] === RETURN_WELL_STAGING.walkPxPerSec)!;
        expect(hero.at).toEqual(oldWellMark(OLD_WELL_POINT, 'beside'));
        expect(run.order).not.toContain('walk Pikachu');
    });

    it('declares the Partner standing and the hero walking, and warms the voices only for this scene', () => {
        const script = new StoryScript({ instant: (key: string) => key }, {
            hero: { species: 'Pikachu', dexNo: 25, name: 'Hero' },
            partner: { species: 'Eevee', dexNo: 133, name: 'Partner' },
        } as never);
        expect(returnWellAnimations(script)).toEqual([
            { species: 'Eevee', animations: [...SPRITE_STILL_ANIMATIONS] },
            { species: 'Pikachu', animations: [...CUTSCENE_WALK_ANIMATIONS] },
        ]);
        for (const member of Object.values(ACT4_RETURN_VOICE_CAST)) {
            expect(ACT4_RETURN_DEX_NOS).toContain(member.dexNo);
            expect(ACT4_SQUARE_DEX_NOS).not.toContain(member.dexNo);
        }
        for (const dexNo of ACT4_SQUARE_DEX_NOS) expect(ACT4_RETURN_DEX_NOS).toContain(dexNo);
    });

    it('resolves every Return line to a speaker the tables know (no voice falls back to the narrator)', () => {
        const script = new StoryScript({ instant: (key: string) => key }, {
            hero: { species: 'Pikachu', dexNo: 25, name: 'Hero' },
            partner: { species: 'Eevee', dexNo: 133, name: 'Partner' },
        } as never);
        const say = act4SquareLines(script, species => species);
        for (const table of Object.values(ACT4_SQUARE_LINES.return)) {
            const said = say(table);
            table.forEach((line, i) => {
                if (line.who === 'narrator') return;
                expect(said[i].speaker, line.key).toBeDefined();
            });
        }
    });
});

describe('A4-6c "The Return": the hill, on the square as A1-6 set it (doc 71 §15 item 13)', () => {
    const L = ACT4_SQUARE_LINES.return;
    const hillOf = (square: SquareCase) => square.anchors.get('hill') ?? square.layout.hillPoint;
    const seatOn = (square: SquareCase, mark: StagePoint): StagePoint => ({ x: hillOf(square).x + mark.x, y: hillOf(square).y + mark.y });

    for (const square of SQUARE_CASES) {
        it(`sits the pair in A1-6's two seats on the hill, facing the town, after the well, on ${square.name}`, async () => {
            const run = await recordedRun(square, 'go');
            const hero = run.spawns.filter(entry => entry.species === 'Pikachu').at(-1)!;
            const partner = run.spawns.filter(entry => entry.species === 'Eevee').at(-1)!;
            expect(hero.at).toEqual(seatOn(square, HILL_SET.hero));
            expect(partner.at).toEqual(seatOn(square, HILL_SET.partner));
            for (const body of [hero, partner]) expect(body.opts['facing']).toBe(HILL_SET.facing);
            const seated = run.order.lastIndexOf('spawn Pikachu');
            expect(seated).toBeGreaterThan(at(run.order, `say ${L.arrive.at(-1)!.key}`));
            expect(seated).toBeLessThan(at(run.order, `say ${L.hill[0].key}`));
        });
    }

    it('turns the Partner to the hero for the first thing on the hill and the vow, and leans in on the dance', async () => {
        const run = await recordedRun(LIVE, 'go');
        expect(run.partnerFacing.get(L.hill[0].key)).toBe(HILL_SET.facing);
        expect(run.partnerFacing.get(L.seen[0].key)).toBe('left');
        expect(run.partnerFacing.get(L.remember[0].key)).toBe('left');
        // "{{partner}} leans on you": a step toward the hero, after the line shows.
        const lean = run.order.lastIndexOf('walk Eevee');
        expect(lean).toBeGreaterThan(at(run.order, `say ${L.dance[1].key}`));
        expect(run.actors.get('Eevee')?.position).toEqual(seatOn(LIVE, RETURN_HILL_MARKS.lean));
        expect(run.actors.get('Eevee')?.direction).toBe('left');
    });

    it('has the hero do the little dance where they sit, on its line, the two-step alone under reduced motion', async () => {
        for (const still of [false, true]) {
            const run = await recordedRun(LIVE, 'go', { still });
            const dances = run.order.filter(entry => entry.startsWith('dance '));
            expect(dances).toEqual([`dance Pikachu ${HILL_SET.facing} ${still ? 'still' : 'moving'}`]);
            const danced = run.order.indexOf(dances[0]);
            expect(danced).toBeGreaterThan(at(run.order, `say ${L.dance[1].key}`));
        }
    });

    it('under reduced motion the lean is a cut, and nobody on the hill walks', async () => {
        const run = await recordedRun(LIVE, 'go', { still: true });
        expect(run.order).not.toContain('walk Eevee');
        expect(run.actors.get('Eevee')?.position).toEqual(seatOn(LIVE, RETURN_HILL_MARKS.lean));
        expect(run.lines.map(line => line.key)).toEqual((await recordedRun(LIVE, 'go')).lines.map(line => line.key));
    });

    it('declares the hill\'s pair: the hero sits and dances, the Partner walks (the lean)', () => {
        const script = new StoryScript({ instant: (key: string) => key }, {
            hero: { species: 'Pikachu', dexNo: 25, name: 'Hero' },
            partner: { species: 'Eevee', dexNo: 133, name: 'Partner' },
        } as never);
        expect(returnHillAnimations(script)).toEqual([
            { species: 'Pikachu', animations: [...SPRITE_STILL_ANIMATIONS, ...LITTLE_DANCE_ANIMATIONS] },
            { species: 'Eevee', animations: [...CUTSCENE_WALK_ANIMATIONS] },
        ]);
    });
});
