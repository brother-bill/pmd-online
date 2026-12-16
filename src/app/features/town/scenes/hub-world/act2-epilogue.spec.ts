import { describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';

import { StoryScript } from '../../../story/lib/story-script';
import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { emptyGateSnapshot } from '../../../../shared/lib/progression-gate/gate';
import { isCampaignActive, isCampaignComplete, playableBeats, type StorySnapshot } from '../../../story/lib/campaign';
import { runStoryMoment } from '../../../story/lib/story-director';
import { emptyCampaignsRecord } from '../../../story/lib/story-record';
import { BUILT_IN_STORY_CAMPAIGNS } from '../../../story/lib/campaigns';
import {
    ACT2_EPILOGUE_CAMPAIGN,
    KECLEON_CUSTOMER_GATE,
    KECLEON_DINNER_BEAT,
    KECLEON_MESSAGES_BEAT,
    MEWTWO_PAYOFF_BEAT,
    SALTLIGHT_EPILOGUE_BEAT,
} from '../../../story/lib/campaigns/act2-epilogue.campaign';
import { ACT3_BEATS, ACT3_CAMPAIGN } from '../../../story/lib/campaigns/act3.campaign';
import { getStoryQuest } from '../../../story/config/story-quests';
import { Scenes } from '../../../../shared/enums/scenes';
import { ACT2_DINNER_LINES, DINNER_MARKS, kecleonDinnerAnimations, playKecleonDinner } from './act2-kecleon-dinner';
import { LITTLE_DANCE_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import type { Act2SquareContext } from './act2-square-cutscenes';
import { ACT2_SALTLIGHT_EPILOGUE_LINES, playSaltlightEpilogue } from '../district/act2-saltlight-epilogue';
import { ACT2_FESTIVAL_CAST, ACT2_FESTIVAL_LINES, playLanternFestival } from '../district/act2-festival-cutscene';
import type { Act2LandingContext } from '../district/act2-landing-cutscenes';

/**
 * Act 2's epilogue (doc 68 A2-5e) and the festival crowd (A2-4b): the
 * epilogue is a campaign of its own after the act card, and each scene
 * speaks its line table in order. The scenes run over a fake Phaser scene
 * under reduced motion (every tween is instant), with a script whose text
 * is the key, so what the box would say is the table itself.
 */

function snapshotWith(beats: readonly string[]): StorySnapshot {
    return { ...emptyGateSnapshot(), beats: new Set(beats) };
}

/** Just enough Phaser for the staging kit: chainable shapes, instant tweens. */
function fakeScene(): Phaser.Scene {
    const shape = () => {
        const obj: Record<string, unknown> = { active: true, alpha: 0 };
        for (const method of ['setScrollFactor', 'setDepth', 'setAlpha', 'setY', 'setAngle', 'setPosition']) {
            obj[method] = () => obj;
        }
        obj['destroy'] = vi.fn();
        return obj;
    };
    const container = () => {
        const obj = shape();
        obj['setScale'] = () => obj;
        return obj;
    };
    return {
        cameras: { main: { width: 320, height: 180, zoom: 1, shake: vi.fn(), stopFollow: vi.fn(), centerOn: vi.fn(), fadeIn: vi.fn() } },
        add: { rectangle: shape, circle: container, ellipse: shape, container },
        tweens: {
            add: (config: { targets: object; onComplete?: () => void } & Record<string, unknown>) => {
                config.onComplete?.();
            },
            killTweensOf: vi.fn(),
        },
        time: { delayedCall: (_ms: number, fn: () => void) => fn() },
    } as unknown as Phaser.Scene;
}

const speaker = { rosterId: 'hero', dexNo: 1, name: 'Bulbasaur', species: 'Bulbasaur' };

function said() {
    const keys: string[] = [];
    const say = vi.fn(async (lines: (string | StoryLine)[]) => {
        for (const line of lines) keys.push(typeof line === 'string' ? line : line.text);
        return {};
    });
    return { keys, say };
}

const director = new Proxy({}, { get: () => vi.fn(() => Promise.resolve()) });
const script = () => new StoryScript({ instant: (key: string) => key } as never, { hero: speaker, partner: speaker } as never);
const keysOf = (...tables: readonly { key: string }[][]) => tables.flat().map(line => line.key);

describe('Act 2 epilogue campaign (doc 68 A2-5e)', () => {
    it('is built in, locked until Act 2 is complete, and requires nothing of Act 2', () => {
        expect(BUILT_IN_STORY_CAMPAIGNS).toContain(ACT2_EPILOGUE_CAMPAIGN);
        expect(isCampaignActive(ACT2_EPILOGUE_CAMPAIGN, snapshotWith(['act2.old-well']))).toBe(false);
        expect(isCampaignActive(ACT2_EPILOGUE_CAMPAIGN, snapshotWith(['act2.complete']))).toBe(true);
    });

    it('plays the dinner on the next square entry after the act card once both messages are carried, and Saltlight only at the Landing', () => {
        const done = snapshotWith(['act1.complete', 'act2.complete', KECLEON_MESSAGES_BEAT]);
        const square = runStoryMoment({ kind: 'hub-enter' }, done, emptyCampaignsRecord(), [ACT2_EPILOGUE_CAMPAIGN]);
        expect(square.due?.beat.id).toBe(KECLEON_DINNER_BEAT);
        expect(square.due?.delivery).toBe('home');

        const afterDinner = snapshotWith(['act2.complete', KECLEON_MESSAGES_BEAT, KECLEON_DINNER_BEAT]);
        const squareAgain = runStoryMoment({ kind: 'hub-enter' }, afterDinner, emptyCampaignsRecord(), [ACT2_EPILOGUE_CAMPAIGN]);
        expect(squareAgain.due).toBeNull();
        expect(squareAgain.nudgeKeys).toEqual(['story.campaign.nudge.saltlight-epilogue']);

        const landing = runStoryMoment({ kind: 'hub-enter', where: Scenes.DistrictSouth }, afterDinner, emptyCampaignsRecord(), [ACT2_EPILOGUE_CAMPAIGN]);
        expect(landing.due?.beat.id).toBe(SALTLIGHT_EPILOGUE_BEAT);
    });

    it('gates the dinner on the Kecleon board quest, the beat its second leg records when claimed', () => {
        expect(KECLEON_CUSTOMER_GATE).toEqual({ kind: 'beat', beat: KECLEON_MESSAGES_BEAT });
        expect(KECLEON_MESSAGES_BEAT).toBe('quest.kecleon-messages');
        // The leg that writes it: the reply carried back (doc 68 §2.7, "if
        // the team carried both messages"), which needs the first leg.
        expect(getStoryQuest('kecleon-messages-back')?.setsBeat).toBe(KECLEON_MESSAGES_BEAT);
        expect(getStoryQuest('kecleon-messages-back')?.requires.quest).toBe('kecleon-messages-out');

        const stranger = snapshotWith(['act1.complete', 'act2.complete']);
        const square = runStoryMoment({ kind: 'hub-enter' }, stranger, emptyCampaignsRecord(), [ACT2_EPILOGUE_CAMPAIGN]);
        expect(square.due).toBeNull();
    });

    it('is not due for a save that only opened the trade post (the old stand-in), and is due once the quest\'s beat is recorded', () => {
        const customer = ['act1.complete', 'act2.complete', 'square.post-intro'];
        const onlyCustomer = runStoryMoment({ kind: 'hub-enter' }, snapshotWith(customer), emptyCampaignsRecord(), [ACT2_EPILOGUE_CAMPAIGN]);
        expect(onlyCustomer.due).toBeNull();
        expect(playableBeats(ACT2_EPILOGUE_CAMPAIGN, snapshotWith(customer)).map(b => b.id)).not.toContain(KECLEON_DINNER_BEAT);

        const carried = snapshotWith([...customer, KECLEON_MESSAGES_BEAT]);
        expect(runStoryMoment({ kind: 'hub-enter' }, carried, emptyCampaignsRecord(), [ACT2_EPILOGUE_CAMPAIGN]).due?.beat.id).toBe(
            KECLEON_DINNER_BEAT,
        );
    });

    it('keeps the dinner for a save that played it under the old stand-in', () => {
        // Played before the quest existed: the beat stays recorded, so the
        // dinner is not due again, Act 3 says its "Same time Thursday?" line,
        // and the epilogue still completes on Saltlight and Mewtwo.
        const campaigns = [ACT2_EPILOGUE_CAMPAIGN, ACT3_CAMPAIGN];
        const fedEarly = snapshotWith(['act1.complete', 'act2.complete', 'square.post-intro', KECLEON_DINNER_BEAT]);
        expect(playableBeats(ACT2_EPILOGUE_CAMPAIGN, fedEarly).map(b => b.id)).not.toContain(KECLEON_DINNER_BEAT);
        expect(runStoryMoment({ kind: 'hub-enter' }, fedEarly, emptyCampaignsRecord(), campaigns).due?.beat.id).toBe(ACT3_BEATS.squareSkips);
    });

    it("puts the brothers' dinner before Act 3's opener, and drops it once that opener played without it", () => {
        const campaigns = [ACT2_EPILOGUE_CAMPAIGN, ACT3_CAMPAIGN];
        const carried = snapshotWith(['act1.complete', 'act2.complete', KECLEON_MESSAGES_BEAT]);
        expect(runStoryMoment({ kind: 'hub-enter' }, carried, emptyCampaignsRecord(), campaigns).due?.beat.id).toBe(KECLEON_DINNER_BEAT);
        const fed = snapshotWith(['act1.complete', 'act2.complete', KECLEON_MESSAGES_BEAT, KECLEON_DINNER_BEAT]);
        expect(runStoryMoment({ kind: 'hub-enter' }, fed, emptyCampaignsRecord(), campaigns).due?.beat.id).toBe(ACT3_BEATS.squareSkips);

        // The messages never carried: Act 3 opens without the dinner, and a
        // quest finished after that (too late) does not bring the dinner back.
        const stranger = snapshotWith(['act1.complete', 'act2.complete']);
        expect(runStoryMoment({ kind: 'hub-enter' }, stranger, emptyCampaignsRecord(), campaigns).due?.beat.id).toBe(ACT3_BEATS.squareSkips);
        const tooLate = snapshotWith(['act1.complete', 'act2.complete', ACT3_BEATS.squareSkips, KECLEON_MESSAGES_BEAT]);
        expect(playableBeats(ACT2_EPILOGUE_CAMPAIGN, tooLate).map(b => b.id)).not.toContain(KECLEON_DINNER_BEAT);
    });

    it('completes once Saltlight and Mewtwo have played; the dinner is optional', () => {
        expect(isCampaignComplete(ACT2_EPILOGUE_CAMPAIGN, snapshotWith(['act2.complete', KECLEON_DINNER_BEAT]))).toBe(false);
        expect(isCampaignComplete(ACT2_EPILOGUE_CAMPAIGN, snapshotWith(['act2.complete', SALTLIGHT_EPILOGUE_BEAT]))).toBe(false);
        expect(isCampaignComplete(ACT2_EPILOGUE_CAMPAIGN, snapshotWith(['act2.complete', SALTLIGHT_EPILOGUE_BEAT, MEWTWO_PAYOFF_BEAT]))).toBe(true);
        expect(
            isCampaignComplete(ACT2_EPILOGUE_CAMPAIGN, snapshotWith(['act2.complete', KECLEON_DINNER_BEAT, SALTLIGHT_EPILOGUE_BEAT, MEWTWO_PAYOFF_BEAT])),
        ).toBe(true);
    });

    it("hands Mewtwo's pay-off to Western Cave's boss floor after the act card, and nudges for it in the square", () => {
        const done = snapshotWith(['act1.mewtwo', 'act1.complete', 'act2.complete', SALTLIGHT_EPILOGUE_BEAT]);
        const cave = runStoryMoment({ kind: 'boss-floor', where: 'western-cave' }, done, emptyCampaignsRecord(), [ACT2_EPILOGUE_CAMPAIGN]);
        expect(cave.due?.beat.id).toBe(MEWTWO_PAYOFF_BEAT);
        // `home`: the delivery a boss floor plays (`DungeonScene.raiseDungeonMoment`).
        expect(cave.due?.delivery).toBe('home');
        const square = runStoryMoment({ kind: 'hub-enter' }, done, emptyCampaignsRecord(), [ACT2_EPILOGUE_CAMPAIGN]);
        expect(square.due).toBeNull();
        expect(square.nudgeKeys).toEqual(['story.campaign.nudge.mewtwo-epilogue']);

        // Another dungeon's boss floor never plays it (nothing there is its
        // home), and once played it is never due again.
        expect(runStoryMoment({ kind: 'boss-floor', where: 'mt-blaze' }, done, emptyCampaignsRecord(), [ACT2_EPILOGUE_CAMPAIGN]).due?.delivery).not.toBe('home');
        const heard = snapshotWith(['act1.mewtwo', 'act1.complete', 'act2.complete', SALTLIGHT_EPILOGUE_BEAT, MEWTWO_PAYOFF_BEAT]);
        expect(runStoryMoment({ kind: 'boss-floor', where: 'western-cave' }, heard, emptyCampaignsRecord(), [ACT2_EPILOGUE_CAMPAIGN]).due).toBeNull();
    });

    it("is never owed to a save that never met Mewtwo, and still comes to one whose epilogue was stamped complete before it existed", () => {
        const neverMet = snapshotWith(['act1.complete', 'act2.complete']);
        expect(runStoryMoment({ kind: 'boss-floor', where: 'western-cave' }, neverMet, emptyCampaignsRecord(), [ACT2_EPILOGUE_CAMPAIGN]).due).toBeNull();
        const stamped = snapshotWith(['act1.mewtwo', 'act1.complete', 'act2.complete', SALTLIGHT_EPILOGUE_BEAT, 'act2.epilogue.complete']);
        const owed = runStoryMoment({ kind: 'boss-floor', where: 'western-cave' }, stamped, emptyCampaignsRecord(), [ACT2_EPILOGUE_CAMPAIGN]).due;
        expect(owed?.beat.id).toBe(MEWTWO_PAYOFF_BEAT);
        expect(owed?.delivery).toBe('home');
    });
});

describe('the epilogue scenes speak their tables', () => {
    it("the Kecleon brothers' dinner: the pair at the table, and the hero's little dance on the tarts", async () => {
        const keys: string[] = [];
        const danced: { at: string | undefined; facing: string | undefined; reducedMotion: boolean | undefined }[] = [];
        const say = vi.fn(async (lines: (string | StoryLine)[]) => {
            for (const line of lines) {
                keys.push(typeof line === 'string' ? line : line.text);
                if (typeof line !== 'string') line.onShow?.();
            }
            return {};
        });
        const actor = (species: string) => ({
            cast: { species },
            sprite: { active: true },
            position: { x: 0, y: 0 },
            faceToward: vi.fn(),
            face: vi.fn(),
        });
        const hero = actor('Pikachu');
        const partner = actor('Eevee');
        const stage = {
            spawn: vi.fn(async (species: string, _at: { x: number; y: number }, _opts: { facing: string }) => (species === 'Pikachu' ? hero : partner)),
            remove: vi.fn(),
        };
        const dinnerDirector = {
            panTo: vi.fn(async () => undefined),
            emote: vi.fn(async () => undefined),
            dance: vi.fn(async (_actor: unknown, opts: { facing?: string; reducedMotion?: boolean }) => {
                danced.push({ at: keys.at(-1), facing: opts.facing, reducedMotion: opts.reducedMotion });
                return { hopped: false };
            }),
        };
        const pair = { hero: { ...speaker, species: 'Pikachu' }, partner: { ...speaker, species: 'Eevee' } };
        const ctx = {
            scene: fakeScene(),
            stage,
            director: dinnerDirector,
            script: new StoryScript({ instant: (key: string) => key } as never, pair as never),
            speciesName: (s: string) => s,
            say,
            npcAt: (key: string) => (key === 'shop' ? { x: 10, y: 10 } : { x: 50, y: 10 }),
            reducedMotion: () => true,
            setPlayerVisible: vi.fn(),
            restoreCamera: vi.fn(),
        } as unknown as Act2SquareContext;

        await playKecleonDinner(ctx);

        const L = ACT2_DINNER_LINES;
        expect(keys).toEqual(keysOf([...L.open], [...L.table], [...L.meal], [...L.morning], [...L.close]));
        // In front of the stall (the middle of the two counters), facing it.
        expect(stage.spawn.mock.calls.map(call => [call[0], call[1], call[2].facing])).toEqual([
            ['Pikachu', { x: 30 + DINNER_MARKS.hero.x, y: 10 + DINNER_MARKS.hero.y }, 'up'],
            ['Eevee', { x: 30 + DINNER_MARKS.partner.x, y: 10 + DINNER_MARKS.partner.y }, 'up'],
        ]);
        // Once, as the tarts line shows; the two-step alone under Reduce motion.
        expect(danced).toEqual([{ at: 'story.act2.epilogue.dinner.meal.2', facing: 'up', reducedMotion: true }]);
        expect(dinnerDirector.dance.mock.calls[0][0]).toBe(hero);
        expect(partner.faceToward).toHaveBeenCalledWith(hero.position);
        expect(stage.remove.mock.calls.map(call => call[0])).toEqual([hero, partner]);
        expect(ctx.setPlayerVisible).toHaveBeenNthCalledWith(1, false);
        expect(ctx.setPlayerVisible).toHaveBeenLastCalledWith(true);
        expect(ctx.restoreCamera).toHaveBeenCalled();
    });

    it("the Kecleon brothers' dinner declares the little dance for the hero, never for the Partner", () => {
        const pair = { hero: { ...speaker, species: 'Pikachu' }, partner: { ...speaker, species: 'Eevee' } };
        const decl = kecleonDinnerAnimations(new StoryScript({ instant: (key: string) => key } as never, pair as never));
        expect(decl.find(need => need.species === 'Pikachu')?.animations).toEqual(expect.arrayContaining([...LITTLE_DANCE_ANIMATIONS]));
        expect(decl.find(need => need.species === 'Eevee')?.animations).not.toContain('Hop');
        // One species for both: declared once, with the dance.
        const same = kecleonDinnerAnimations(script());
        expect(same).toHaveLength(1);
        expect(same[0].animations).toEqual(expect.arrayContaining([...LITTLE_DANCE_ANIMATIONS]));
    });

    it('Ampharos at Saltlight, over its painting (plain black on a scene that cannot load it)', async () => {
        const { keys, say } = said();
        const ctx = {
            scene: fakeScene(),
            director,
            script: script(),
            speciesName: (s: string) => s,
            say,
            stationAt: () => null,
            playerSprite: { x: 0, y: 0 },
            reducedMotion: () => true,
            restoreCamera: vi.fn(),
        } as unknown as Act2LandingContext;

        await playSaltlightEpilogue(ctx);

        const L = ACT2_SALTLIGHT_EPILOGUE_LINES;
        expect(keys).toEqual(keysOf([...L.open], [...L.why], [...L.meet], [...L.lit], [...L.bell], [...L.watch], [...L.thanks], [...L.close]));
    });
});

describe('the Lantern Festival crowd (doc 68 A2-4b, "every NPC in town has a lantern line")', () => {
    it('stands every crowd member on stage, and says each one\'s line once, in the box or in a bubble over them', async () => {
        const { keys, say } = said();
        const spawned: string[] = [];
        const stage = {
            spawn: vi.fn(async (species: string, at: { x: number; y: number }) => {
                spawned.push(species);
                return {
                    sprite: { ...at, active: true },
                    direction: 'down',
                    driver: { playNamed: vi.fn(), setIdle: vi.fn() },
                    faceToward: vi.fn(),
                    setAlpha: vi.fn(),
                    fadeTo: vi.fn(async () => undefined),
                };
            }),
            remove: vi.fn(),
            destroyAll: vi.fn(),
        };
        const bubbled: string[] = [];
        const ctx = {
            scene: fakeScene(),
            director,
            stage,
            script: script(),
            speciesName: (s: string) => s,
            say,
            stationAt: () => ({ x: 50, y: 50 }),
            playerSprite: { x: 0, y: 0 },
            reducedMotion: () => true,
            restoreCamera: vi.fn(),
            bubbleOver: vi.fn((_body: unknown, text: string) => {
                bubbled.push(text);
                return { destroy: vi.fn() };
            }),
        } as unknown as Act2LandingContext;

        await playLanternFestival(ctx, { celebiMet: false });

        const L = ACT2_FESTIVAL_LINES;
        const crowd = [...L.crowd, ...L.chatter];
        // One line each, spoken by a cast member the scene declares, all on stage.
        const speakers = crowd.map(line => line.who);
        expect(new Set(speakers).size).toBe(speakers.length);
        expect(speakers.length).toBeGreaterThanOrEqual(12);
        for (const who of speakers) {
            expect(Object.keys(ACT2_FESTIVAL_CAST)).toContain(who);
            expect(spawned).toContain(ACT2_FESTIVAL_CAST[who as keyof typeof ACT2_FESTIVAL_CAST].species);
        }
        // Boxed or bubbled, never both and never neither.
        for (const line of crowd) {
            const inBox = keys.filter(key => key === line.key).length;
            const inBubble = bubbled.filter(text => text === line.key).length;
            expect(inBox + inBubble, line.key).toBe(1);
        }
        // At most five voices in the box; the rest overhead.
        expect(L.crowd.length).toBeLessThanOrEqual(5);
        expect(bubbled).toEqual(expect.arrayContaining(L.chatter.map(line => line.key)));
        // The crowd speaks after Whiscash and before Jirachi.
        const first = keys.indexOf(L.crowd[0].key);
        expect(keys.indexOf(L.open[0].key)).toBeLessThan(first);
        expect(keys.indexOf(L.jirachi[0].key)).toBeGreaterThan(keys.indexOf(L.crowd[L.crowd.length - 1].key));
        // The boxed path is short: about sixteen lines at most, choice included.
        expect(keys.length).toBeLessThanOrEqual(16);
    });
});
