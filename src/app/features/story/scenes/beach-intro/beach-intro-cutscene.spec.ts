import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StageActor } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import type { StoryLine } from '../../ui/dialog/story-text-dialog/story-text-dialog.component';
import { StoryScript } from '../../lib/story-script';
import { BALANCE } from '../../../../shared/config/balance.config';
import { BEACH_STAGE, beachArt } from './beach-stage';
import { centredWorldView, offViewPoint } from '../../../../shared/lib/cutscene-stage/off-view';
import { GAME_HEIGHT, MAX_GAME_ASPECT } from '../../../../core/components/phaser-game/game-aspect';
import {
    COLD_OPEN,
    beachIntroAnimations,
    beachIntroConversation,
    playBeachIntro,
} from './beach-intro-cutscene';
import type { BeachIntroContext } from './beach-intro-cutscene';

/**
 * The cold open's script against a stage double: what is said, in what
 * order, by whom, and what survives when the theater does not. The staging
 * itself (tweens, sprites) is Phaser's and is not re-proved here.
 */
const cast = {
    hero: { species: 'Charmander', dexNo: 4, name: 'Charmander', rosterId: 'h' },
    partner: { species: 'Pikachu', dexNo: 25, name: 'Pikachu', rosterId: 'p' },
};
const script = new StoryScript({ instant: (key: string) => key }, cast);

/** The widest game there is (22:9), where the black past the art is widest. */
const WIDE_VIEW = centredWorldView(GAME_HEIGHT * MAX_GAME_ASPECT, GAME_HEIGHT, BEACH_STAGE.zoom, {
    x: BEACH_STAGE.width / 2,
    y: BEACH_STAGE.height / 2,
});

/** A sprite drawn wider than the off-view floor, so its own width decides. */
const WIDE_SPRITE_PX = BALANCE.cutsceneOffView.spriteWidthFloorPx + 40;

function actor(at: { x: number; y: number }) {
    const sprite = { x: at.x, y: at.y, displayWidth: WIDE_SPRITE_PX };
    const walksFrom: { x: number; y: number }[] = [];
    return {
        spawnedAt: { ...at },
        walksFrom,
        sprite,
        shadow: {},
        driver: { setAsleep: vi.fn() },
        get position() {
            return { x: sprite.x, y: sprite.y };
        },
        face: vi.fn(),
        faceToward: vi.fn(),
        placeAt: vi.fn((to: { x: number; y: number }) => {
            sprite.x = to.x;
            sprite.y = to.y;
        }),
        walkTo: vi.fn(async (to: { x: number; y: number }) => {
            walksFrom.push({ x: sprite.x, y: sprite.y });
            sprite.x = to.x;
            sprite.y = to.y;
        }),
    };
}

function harness(spawn?: BeachIntroContext['stage']['spawn']) {
    const said: StoryLine[][] = [];
    const events: string[] = [];
    const actors: ReturnType<typeof actor>[] = [];
    const ctx: BeachIntroContext = {
        stage: {
            spawn:
                spawn ??
                (async (_species, at) => {
                    const made = actor(at);
                    actors.push(made);
                    return made as unknown as StageActor;
                }),
        },
        director: {
            wait: vi.fn(async () => undefined),
            exclaim: vi.fn(async () => undefined),
            emote: vi.fn(async () => undefined),
        },
        script,
        points: BEACH_STAGE,
        offView: (mark, cast = []) => offViewPoint(WIDE_VIEW, mark, cast.map(a => a?.sprite.displayWidth ?? 0), { art: beachArt(BEACH_STAGE) }),
        say: vi.fn(async (lines: (string | StoryLine)[]) => {
            said.push(lines as StoryLine[]);
            events.push(`say:${(lines as StoryLine[]).map(line => line.text).join('|')}`);
            return {};
        }),
        hold: <T,>(work: () => Promise<T>) => work(),
        playSfx: vi.fn((key: string) => void events.push(`sfx:${key}`)),
        stopMusic: vi.fn(() => void events.push('music:stop')),
        playDuskTheme: vi.fn(() => void events.push('music:dusk')),
        fadeUp: vi.fn(async () => void events.push('fadeUp')),
        uncover: vi.fn(() => void events.push('uncover')),
    };
    return { ctx, said, events, actors };
}

const coldOpenKeys = COLD_OPEN.map(line => line.key);

afterEach(() => {
    vi.useRealTimers();
});

describe('playBeachIntro — the cold open', () => {
    it('opens on black and silence: a sound, then its subtitle, with no speaker', async () => {
        const { ctx, said, events } = harness();
        await playBeachIntro(ctx);

        expect(events[0]).toBe('music:stop');
        const opening = said.slice(0, COLD_OPEN.length).map(batch => batch.map(line => line.text));
        expect(opening).toEqual(coldOpenKeys.map(key => [key]));
        for (const batch of said.slice(0, COLD_OPEN.length)) {
            expect(batch[0].speaker).toBeUndefined();
        }
        // Every cue sounds before the line that names it, none after.
        for (const line of COLD_OPEN) {
            const lineAt = events.indexOf(`say:${line.key}`);
            for (const cue of line.sfx) {
                const cueAt = events.lastIndexOf(`sfx:${cue.key}`, lineAt);
                expect(cueAt).toBeGreaterThan(-1);
                expect(cueAt).toBeLessThan(lineAt);
            }
        }
        // …and the beach is not seen until the subtitles are over.
        expect(events.indexOf('fadeUp')).toBeGreaterThan(events.indexOf(`say:${coldOpenKeys.at(-1)}`));
        expect(events.indexOf('music:dusk')).toBeLessThan(events.indexOf('fadeUp'));
    });

    it('stages the Partner finding the hero, says the whole conversation in order, and hands both on', async () => {
        const { ctx, said, actors } = harness();
        const pair = await playBeachIntro(ctx);

        const [hero, partner] = actors;
        expect(hero.spawnedAt).toEqual(BEACH_STAGE.hero);
        // Behind the art's east edge, not the camera's: the 22:9 view shows
        // black past both ends of the art, which the stage curtains, and a
        // walk on from the view's edge crossed all of it (owner R1). The
        // Partner waits past the art by its own drawn width, inside the view.
        const artRight = BEACH_STAGE.width;
        const viewRight = WIDE_VIEW.x + WIDE_VIEW.width;
        expect(partner.spawnedAt.x).toBeGreaterThan(artRight);
        expect(partner.spawnedAt.y).toBe(BEACH_STAGE.partnerEntry.y);
        expect(partner.walksFrom[0].x).toBeGreaterThanOrEqual(artRight + WIDE_SPRITE_PX);
        expect(partner.walksFrom[0].x).toBeLessThan(viewRight);
        expect(partner.walksFrom[0].y).toBe(BEACH_STAGE.partnerEntry.y);
        // Collapsed on the sand until the Partner's shouting lands.
        expect(hero.driver.setAsleep.mock.calls.map(([asleep]) => asleep)).toEqual([true, false]);
        expect(partner.walkTo).toHaveBeenCalledWith(BEACH_STAGE.partnerStop, expect.any(Number));
        expect(ctx.director.exclaim).toHaveBeenCalledWith(partner.sprite);
        expect(ctx.director.exclaim).toHaveBeenCalledWith(hero.sprite);

        const spoken = said.slice(COLD_OPEN.length).flat().map(line => line.text);
        expect(spoken).toEqual(beachIntroConversation(script).map(line => line.text));
        expect(ctx.uncover).not.toHaveBeenCalled();
        // The seam: both still standing on the stage for the plea, and the
        // beach has not faded out — nobody has left yet.
        expect(pair).toEqual({ hero, partner });
        expect(hero.walkTo).not.toHaveBeenCalled();
    });

    it('lets the hero and the Partner introduce themselves by name', () => {
        const lines = beachIntroConversation(script);
        const speakers = new Set(lines.map(line => line.speaker?.name));
        expect(speakers).toEqual(new Set(['Charmander', 'Pikachu']));
        expect(lines.some(line => line.text === 'story.act1.intro.names.1')).toBe(true);
        // Ends on the introductions: the seam the tutorial rescue opens in.
        // The way off the beach is the plea's answer now.
        expect(lines.at(-1)?.text).toBe('story.act1.intro.names.6');
        expect(lines.some(line => line.text === 'story.act1.intro.leave.1')).toBe(false);
    });

    it('survives a sprite that will not load as dialog over the uncovered beach', async () => {
        const { ctx, said, events } = harness(async () => null);
        expect(await playBeachIntro(ctx)).toBeNull();

        expect(said.slice(0, COLD_OPEN.length).map(batch => batch[0].text)).toEqual(coldOpenKeys);
        expect(said.slice(COLD_OPEN.length)).toHaveLength(1);
        expect(said.at(-1)!.map(line => line.text)).toEqual(
            beachIntroConversation(script).map(line => line.text),
        );
        expect(events.slice(-2)).toEqual(['uncover', `say:${said.at(-1)!.map(l => l.text).join('|')}`]);
    });

    it('falls back on the deadline when the render loop wedges mid-staging', async () => {
        vi.useFakeTimers();
        // The hero's sprite never arrives: a loop that never steps.
        const { ctx, said } = harness(() => new Promise(() => undefined));
        const done = playBeachIntro(ctx);
        await vi.advanceTimersByTimeAsync(BALANCE.beachIntro.theaterDeadlineMs + 1);
        expect(await done).toBeNull();

        expect(ctx.uncover).toHaveBeenCalledTimes(1);
        expect(said.at(-1)!.map(line => line.text)).toEqual(
            beachIntroConversation(script).map(line => line.text),
        );
    });

    it('declares the sleep pose for the hero and a walk for both', () => {
        expect(beachIntroAnimations(script)).toEqual([
            { species: 'Charmander', animations: ['Idle', 'Walk', 'Sleep'] },
            { species: 'Pikachu', animations: ['Idle', 'Walk'] },
        ]);
    });
});
