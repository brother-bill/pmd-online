import { describe, expect, it, vi } from 'vitest';
import { stageDirection, type StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import type { StoryLine, StoryTextResult } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { StoryScript } from '../../../story/lib/story-script';
import { fakeCrashReports } from '../../../../../testing/fake-crash-reports';
import { playOnSquare, SQUARE_CASES, squareSceneFaults, type SquareCase } from '../../../../../testing/square-stage-cases';
import { GUILD_DESK_STATION } from './act3-north-cutscenes';
import {
    CHAT_INTRO_CAST,
    CHAT_INTRO_DEX_NOS,
    CHAT_INTRO_LINE,
    CHAT_INTRO_PAN_MS,
    CHAT_INTRO_SFX,
    playChatIntro,
    type ChatIntroContext,
} from './chat-intro-cutscene';
import { HubWorldScene } from './hub-world.scene';

/**
 * `square.chat-intro` (audit row 22), staged at the guild desk by
 * `playChatIntro`: the camera pans to Ampharos, the hero turns to him, the
 * badge sound and an "!" over him, his line, and the camera home and
 * following again. Ampharos is the desk's own keeper, so nobody is staged
 * (a `light` scene, as CS-10's Pelipper). Played over the square's ground
 * (`square-stage-cases.ts`), which is also this file's `// stage-audit`
 * registration in `chat-intro-cutscene.ts`.
 */

/** Where the desk's keeper stands on this square, as `HubWorldScene.stationNpcAt` reads it. */
function deskOf(square: SquareCase): StagePoint {
    const row = square.layout.stations.find(station => station.key === GUILD_DESK_STATION)!;
    const at = square.anchors.get(row.anchor) ?? row;
    return { x: at.x, y: at.y };
}

/** One run on `square`, the walker at its default spawn; every call the scene made, in order. */
async function run(
    opts: {
        still?: boolean;
        /** `live`: Ampharos's sprite is up; `hidden`: up but not visible; `none`: no sprite. */
        keeper?: 'live' | 'hidden' | 'none';
        desk?: boolean;
        square?: SquareCase;
        failSay?: boolean;
    } = {},
) {
    const square = opts.square ?? SQUARE_CASES[0];
    const walker = square.layout.descriptor.spawnDefault;
    const desk = deskOf(square);
    const keeperSprite = { x: desk.x, y: desk.y, displayHeight: 40, visible: opts.keeper !== 'hidden', active: true };
    const events: string[] = [];
    const lines: StoryLine[] = [];
    let error: unknown;
    const staged = await playOnSquare(square, walker, async ctx => {
        const director = {
            panTo: vi.fn(async (point: StagePoint, ms?: number) => void events.push(`pan ${Math.round(point.x)},${Math.round(point.y)} ${ms}`)),
            emote: vi.fn(async (target: object, glyph: string) => void events.push(`emote ${target === keeperSprite ? 'Ampharos' : 'someone'} ${glyph}`)),
        };
        const say = async (said: (string | StoryLine)[]): Promise<StoryTextResult> => {
            for (const line of said) {
                lines.push(line as StoryLine);
                events.push(`say ${(line as StoryLine).text}`);
            }
            if (opts.failSay) throw new Error('box torn down');
            return {};
        };
        try {
            await playChatIntro({
                ...(ctx as unknown as ChatIntroContext),
                director,
                say,
                desk: opts.desk === false ? null : desk,
                keeper: (opts.keeper ?? 'live') === 'none' ? null : keeperSprite,
                facePlayer: direction => void events.push(`face ${direction}`),
                playSfx: key => void events.push(`sfx ${key}`),
                restoreCamera: () => void events.push('follow'),
                reducedMotion: () => opts.still ?? false,
            });
        } catch (thrown) {
            error = thrown;
        }
    });
    return { ...staged, events, lines, error, walker, desk };
}

describe('square.chat-intro — Ampharos hands over the Quick Chat badge at the desk', () => {
    for (const square of SQUARE_CASES) {
        it(`stages nobody on ${square.name}, from every arrival, and its desk is manned`, async () => {
            expect(square.layout.stations.find(station => station.key === GUILD_DESK_STATION)?.npcId).toBeTruthy();
            const play = (ctx: Record<string, unknown>) =>
                playChatIntro({ ...(ctx as unknown as ChatIntroContext), desk: deskOf(square), keeper: { ...deskOf(square), displayHeight: 40 }, reducedMotion: () => false, facePlayer: () => undefined });
            expect(await squareSceneFaults(square, play)).toEqual([]);
            // Ampharos is the desk's own keeper: the scene spawns nobody.
            const { cast } = await playOnSquare(square, square.layout.descriptor.spawnDefault, play);
            expect(cast).toEqual([]);
        });
    }

    it('pans to Ampharos, turns the hero to him, plays the badge sound and an "!", says the line, then pans home and follows', async () => {
        const { events, walker, desk, error } = await run();
        expect(error).toBeUndefined();
        expect(events).toEqual([
            `pan ${desk.x},${desk.y} ${CHAT_INTRO_PAN_MS}`,
            `face ${stageDirection(desk.x - walker.x, desk.y - walker.y)}`,
            `sfx ${CHAT_INTRO_SFX}`,
            'emote Ampharos !',
            `say ${CHAT_INTRO_LINE}`,
            `pan ${walker.x},${walker.y} ${CHAT_INTRO_PAN_MS}`,
            'follow',
        ]);
    });

    it('says the line as Ampharos, with his portrait warmed', async () => {
        const { lines } = await run();
        expect(lines).toHaveLength(1);
        expect(lines[0].speaker).toEqual(expect.objectContaining({ dexNo: CHAT_INTRO_CAST.ampharos.dexNo, name: 'Ampharos' }));
        expect(CHAT_INTRO_DEX_NOS).toEqual([CHAT_INTRO_CAST.ampharos.dexNo]);
    });

    it('cuts instead of panning under reduced motion', async () => {
        const { events, walker, desk } = await run({ still: true });
        expect(events.filter(event => event.startsWith('pan'))).toEqual([`pan ${desk.x},${desk.y} 0`, `pan ${walker.x},${walker.y} 0`]);
        expect(events).toContain('emote Ampharos !');
        expect(events.at(-1)).toBe('follow');
    });

    it('with no keeper sprite (or a hidden one), the line plays over the desk with no glyph', async () => {
        for (const keeper of ['none', 'hidden'] as const) {
            const { events, desk } = await run({ keeper });
            expect(events[0]).toBe(`pan ${desk.x},${desk.y} ${CHAT_INTRO_PAN_MS}`);
            expect(events.some(event => event.startsWith('emote'))).toBe(false);
            expect(events).toContain(`say ${CHAT_INTRO_LINE}`);
            expect(events.at(-1)).toBe('follow');
        }
    });

    it('with no desk on the map, the line plays where the walker stands', async () => {
        const { events } = await run({ keeper: 'none', desk: false });
        expect(events).toEqual([`sfx ${CHAT_INTRO_SFX}`, `say ${CHAT_INTRO_LINE}`, 'follow']);
    });

    it('brings the camera home and following however the scene ends', async () => {
        const { events, error, walker } = await run({ failSay: true });
        expect(error).toBeInstanceOf(Error);
        expect(events.slice(-2)).toEqual([`pan ${walker.x},${walker.y} ${CHAT_INTRO_PAN_MS}`, 'follow']);
    });
});

/**
 * The desk's half (`HubWorldScene.openGuildStation`): the scene plays inside
 * `runStoryScene`, and the beat is recorded after it, once. Driven on a
 * stand-in through the prototype, as `hub-story-moments.spec.ts` does.
 */
describe('square.chat-intro at the desk — played in runStoryScene, recorded once', () => {
    function deskScene(due: boolean) {
        const held = new Set(['act1.guild-induction']);
        const events: string[] = [];
        const keeper = { x: 476, y: 340, displayHeight: 40, visible: true, active: true };
        const script = new StoryScript({ instant: (key: string) => key }, {
            hero: { species: 'Pikachu', dexNo: 25, name: 'Hero' },
            partner: { species: 'Eevee', dexNo: 133, name: 'Partner' },
        });
        const crashReports = fakeCrashReports();
        const sceneDirector = {
            panTo: vi.fn(async () => void events.push('pan')),
            emote: vi.fn(async () => void events.push('emote')),
        };
        const scene = Object.assign(Object.create(HubWorldScene.prototype), {
            crashReports,
            buildStoryScript: async () => script,
            storyState: {
                speciesName: (species: string) => species,
                hasBeat: async (beat: string) => held.has(beat),
                markBeat: vi.fn(async (beat: string) => void held.add(beat)),
            },
            storyDirector: { played: vi.fn(async (answer: { beat: { id: string } }) => void held.add(answer.beat.id)) },
            raiseStoryMoment: vi.fn(async () =>
                due && !held.has('square.chat-intro') ? { beat: { id: 'square.chat-intro' }, delivery: 'home' } : null,
            ),
            runStoryScene: vi.fn(async (_script: unknown, _portraits: unknown, play: () => Promise<unknown>) => {
                events.push('scene start');
                const result = await play();
                events.push('scene end');
                return result;
            }),
            sceneDirector,
            stations: [],
            stationNpcs: new Map([[GUILD_DESK_STATION, { sprite: keeper }]]),
            player: { sprite: { x: 400, y: 400 }, face: vi.fn() },
            effectiveReducedMotion: () => false,
            battleSfx: { play: vi.fn() },
            restoreCameraFollow: vi.fn(() => void events.push('follow')),
            sayStory: vi.fn(async (lines: StoryLine[]) => void events.push(...lines.map(line => `say ${line.text}`))),
            guildLineCursor: 0,
            // Act 1 over, so the standing line is the Guildmaster's own, not the guild's news.
            progress: { isCleared: (id: string) => id === 'surrounded-sea' },
        }) as HubWorldScene;
        return { scene, held, events, keeper, crashReports, sceneDirector };
    }

    const openGuild = (scene: HubWorldScene) =>
        (HubWorldScene.prototype as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)['openGuildStation'].apply(scene, []);

    for (const due of [true, false]) {
        it(`${due ? 'handed out by the director' : 'without the director'}: staged once, recorded once, after the scene`, async () => {
            const { scene, events, keeper, crashReports, sceneDirector } = deskScene(due);
            await openGuild(scene);
            await openGuild(scene);
            expect(crashReports.reported).toEqual([]);
            expect(scene['runStoryScene']).toHaveBeenCalledOnce();
            expect(vi.mocked(scene['runStoryScene']).mock.calls[0][1]).toEqual([...CHAT_INTRO_DEX_NOS]);
            expect(scene['player'].face).toHaveBeenCalledOnce();
            expect(scene['battleSfx'].play).toHaveBeenCalledExactlyOnceWith(CHAT_INTRO_SFX);
            expect(sceneDirector.emote).toHaveBeenCalledWith(keeper, '!');
            const recorded = due ? scene['storyDirector'].played : scene['storyState'].markBeat;
            expect(recorded).toHaveBeenCalledOnce();
            expect(due ? scene['storyState'].markBeat : scene['storyDirector'].played).not.toHaveBeenCalled();
            // The badge, inside the scene, and on the next visit the standing line.
            expect(events).toEqual([
                'scene start', 'pan', 'emote', `say ${CHAT_INTRO_LINE}`, 'pan', 'follow', 'scene end',
                'say story.act1.guild.done.1',
            ]);
        });
    }
});
