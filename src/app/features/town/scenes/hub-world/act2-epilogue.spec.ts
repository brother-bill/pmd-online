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
    SALTLIGHT_EPILOGUE_BEAT,
} from '../../../story/lib/campaigns/act2-epilogue.campaign';
import { ACT3_BEATS, ACT3_CAMPAIGN } from '../../../story/lib/campaigns/act3.campaign';
import { Scenes } from '../../../../shared/enums/scenes';
import { ACT2_DINNER_LINES, playKecleonDinner } from './act2-kecleon-dinner';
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
    return {
        cameras: { main: { width: 320, height: 180, shake: vi.fn() } },
        add: { rectangle: shape, circle: shape },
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

    it('plays the dinner on the next square entry after the act card for a Kecleon customer, and Saltlight only at the Landing', () => {
        const done = snapshotWith(['act1.complete', 'act2.complete', 'square.post-intro']);
        const square = runStoryMoment({ kind: 'hub-enter' }, done, emptyCampaignsRecord(), [ACT2_EPILOGUE_CAMPAIGN]);
        expect(square.due?.beat.id).toBe(KECLEON_DINNER_BEAT);
        expect(square.due?.delivery).toBe('home');

        const afterDinner = snapshotWith(['act2.complete', 'square.post-intro', KECLEON_DINNER_BEAT]);
        const squareAgain = runStoryMoment({ kind: 'hub-enter' }, afterDinner, emptyCampaignsRecord(), [ACT2_EPILOGUE_CAMPAIGN]);
        expect(squareAgain.due).toBeNull();
        expect(squareAgain.nudgeKeys).toEqual(['story.campaign.nudge.saltlight-epilogue']);

        const landing = runStoryMoment({ kind: 'hub-enter', where: Scenes.DistrictSouth }, afterDinner, emptyCampaignsRecord(), [ACT2_EPILOGUE_CAMPAIGN]);
        expect(landing.due?.beat.id).toBe(SALTLIGHT_EPILOGUE_BEAT);
    });

    it('gates the dinner on the trade post, the save\'s record of being a Kecleon customer', () => {
        expect(KECLEON_CUSTOMER_GATE).toEqual({ kind: 'beat', beat: 'square.post-intro' });
        const stranger = snapshotWith(['act1.complete', 'act2.complete']);
        const square = runStoryMoment({ kind: 'hub-enter' }, stranger, emptyCampaignsRecord(), [ACT2_EPILOGUE_CAMPAIGN]);
        expect(square.due).toBeNull();
    });

    it("puts a customer's dinner before Act 3's opener, and drops it once that opener played without it", () => {
        const campaigns = [ACT2_EPILOGUE_CAMPAIGN, ACT3_CAMPAIGN];
        const customer = snapshotWith(['act1.complete', 'act2.complete', 'square.post-intro']);
        expect(runStoryMoment({ kind: 'hub-enter' }, customer, emptyCampaignsRecord(), campaigns).due?.beat.id).toBe(KECLEON_DINNER_BEAT);
        const fed = snapshotWith(['act1.complete', 'act2.complete', 'square.post-intro', KECLEON_DINNER_BEAT]);
        expect(runStoryMoment({ kind: 'hub-enter' }, fed, emptyCampaignsRecord(), campaigns).due?.beat.id).toBe(ACT3_BEATS.squareSkips);

        // Never a customer: Act 3 opens without the dinner, and a trade post
        // opened after that does not bring the dinner back.
        const stranger = snapshotWith(['act1.complete', 'act2.complete']);
        expect(runStoryMoment({ kind: 'hub-enter' }, stranger, emptyCampaignsRecord(), campaigns).due?.beat.id).toBe(ACT3_BEATS.squareSkips);
        const lateCustomer = snapshotWith(['act1.complete', 'act2.complete', ACT3_BEATS.squareSkips, 'square.post-intro']);
        expect(playableBeats(ACT2_EPILOGUE_CAMPAIGN, lateCustomer).map(b => b.id)).not.toContain(KECLEON_DINNER_BEAT);
    });

    it('completes once Saltlight has played; the dinner is optional', () => {
        expect(isCampaignComplete(ACT2_EPILOGUE_CAMPAIGN, snapshotWith(['act2.complete', KECLEON_DINNER_BEAT]))).toBe(false);
        expect(isCampaignComplete(ACT2_EPILOGUE_CAMPAIGN, snapshotWith(['act2.complete', SALTLIGHT_EPILOGUE_BEAT]))).toBe(true);
        expect(isCampaignComplete(ACT2_EPILOGUE_CAMPAIGN, snapshotWith(['act2.complete', KECLEON_DINNER_BEAT, SALTLIGHT_EPILOGUE_BEAT]))).toBe(true);
    });
});

describe('the epilogue scenes speak their tables', () => {
    it("the Kecleon brothers' dinner", async () => {
        const { keys, say } = said();
        const ctx = {
            scene: fakeScene(),
            director,
            script: script(),
            speciesName: (s: string) => s,
            say,
            npcAt: () => ({ x: 10, y: 10 }),
            reducedMotion: () => true,
            restoreCamera: vi.fn(),
        } as unknown as Act2SquareContext;

        await playKecleonDinner(ctx);

        const L = ACT2_DINNER_LINES;
        expect(keys).toEqual(keysOf([...L.open], [...L.table], [...L.meal], [...L.morning], [...L.close]));
        expect(ctx.restoreCamera).toHaveBeenCalled();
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
        expect(keys).toEqual(keysOf([...L.open], [...L.meet], [...L.lit], [...L.bell], [...L.thanks], [...L.close]));
    });
});

describe('the Lantern Festival crowd (doc 68 A2-4b, "every NPC in town has a lantern line")', () => {
    it('gives every crowd member one line of its own, after the town and before Jirachi', async () => {
        const { keys, say } = said();
        const ctx = {
            scene: fakeScene(),
            director,
            script: script(),
            speciesName: (s: string) => s,
            say,
            stationAt: () => ({ x: 50, y: 50 }),
            playerSprite: { x: 0, y: 0 },
            reducedMotion: () => true,
            restoreCamera: vi.fn(),
        } as unknown as Act2LandingContext;

        await playLanternFestival(ctx, { celebiMet: false });

        const L = ACT2_FESTIVAL_LINES;
        const crowd = L.crowd.map(line => line.key);
        const at = keys.indexOf(crowd[0]);
        expect(keys.slice(at, at + crowd.length)).toEqual(crowd);
        expect(keys.indexOf(L.town[L.town.length - 1].key)).toBeLessThan(at);
        expect(keys.indexOf(L.jirachi[0].key)).toBeGreaterThan(at);

        // One line each, spoken by a cast member the scene declares.
        const speakers = L.crowd.filter(line => line.who !== 'narrator').map(line => line.who);
        expect(new Set(speakers).size).toBe(speakers.length);
        for (const who of speakers) expect(Object.keys(ACT2_FESTIVAL_CAST)).toContain(who);
        expect(speakers.length).toBeGreaterThanOrEqual(12);
    });
});
