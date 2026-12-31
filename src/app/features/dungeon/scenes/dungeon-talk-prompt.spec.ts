import { describe, expect, it, vi } from 'vitest';

import { BALANCE } from '../../../shared/config/balance.config';
import { tileToWorld } from '../../../shared/config/dungeon-grid/dungeon.config';
import { DungeonScene } from './dungeon.scene';
import {
    STAIRS_BESIDE_SPOT_KEY,
    STAIRS_SPOT_KEY,
    dungeonTalkReach,
    isStairsSpot,
    facedTarget,
    stairsSpot,
    talkMove,
    talkSpot,
    type DungeonTalkTarget,
} from './dungeon-talk-prompt';

/**
 * The dungeon's walk-up prompt (owner 2026-12-02): who on a floor is talked
 * to from how far, and what Talk and an attack press do near them. The
 * prompt's drawing is `walk-up-prompt.spec.ts`.
 */

const CLIENT: DungeonTalkTarget = { key: 'client:m1', at: { x: 10, y: 10 }, species: 'Pelipper' };
const at = (x: number, y: number) => ({ x: tileToWorld(x), y: tileToWorld(y) });

describe('dungeon talk reach', () => {
    const spot = talkSpot(CLIENT, 'Talk to Pelipper');

    it('prompts from two tiles and no farther', () => {
        const reach = dungeonTalkReach(() => true);
        expect(reach.prompt(spot, at(10 + BALANCE.dungeonTalkPromptTiles, 10))).toBe(true);
        expect(reach.prompt(spot, at(10 + BALANCE.dungeonTalkPromptTiles + 1, 10))).toBe(false);
    });

    it('marks from farther, but only once the tile has been seen', () => {
        const far = at(10 + BALANCE.dungeonTalkMarkerTiles, 10);
        expect(dungeonTalkReach(() => true).marker(spot, far)).toBe(true);
        expect(dungeonTalkReach(() => false).marker(spot, far)).toBe(false);
        expect(dungeonTalkReach(() => true).marker(spot, at(10 + BALANCE.dungeonTalkMarkerTiles + 1, 10))).toBe(false);
    });

    it('talks from beside them and walks from farther', () => {
        expect(talkMove({ x: 9, y: 9 }, CLIENT.at)).toBe('talk');
        expect(talkMove({ x: 8, y: 10 }, CLIENT.at)).toBe('walk');
    });

    it('finds who the leader faces', () => {
        expect(facedTarget({ x: 9, y: 10 }, 'right', [CLIENT])).toBe(CLIENT);
        expect(facedTarget({ x: 9, y: 10 }, 'left', [CLIENT])).toBeNull();
    });
});

describe('an attack press near somebody to talk to', () => {
    type Fn = (...args: unknown[]) => unknown;
    const talkFacing = (DungeonScene.prototype as unknown as Record<string, Fn>)['talkFacing'];
    function scene(over: Record<string, unknown> = {}) {
        const playerAdapter = { id: 'leader' };
        return {
            player: { currentGridPosition: { x: 8, y: 10 } },
            turnEngine: { talkTo: vi.fn(async () => true) },
            crashReports: { reportRejection: () => () => undefined },
            talkTargets: () => [CLIENT],
            talkPrompt: { prompted: { key: CLIENT.key } },
            entityGrid: { getAt: () => null },
            playerAdapter,
            talkToTarget: vi.fn(),
            ...over,
        };
    }

    it('talks to the one it faces from beside them', () => {
        const s = scene({ player: { currentGridPosition: { x: 9, y: 10 } } });
        expect(talkFacing.call(s, 'right')).toBe(true);
        expect(s.turnEngine.talkTo).toHaveBeenCalledWith(CLIENT.at);
    });

    it('at nobody, while the prompt names them, talks (walking the last step) instead of swinging', () => {
        const s = scene();
        expect(talkFacing.call(s, 'up')).toBe(true);
        expect(s.talkToTarget).toHaveBeenCalledWith(CLIENT.key);
    });

    it('the mouse attack talks to the one it faces, and never walks to one the prompt names', () => {
        const beside = scene({ player: { currentGridPosition: { x: 9, y: 10 } } });
        expect(talkFacing.call(beside, 'right', 'mouse')).toBe(true);
        const s = scene();
        expect(talkFacing.call(s, 'up', 'mouse')).toBe(false);
        expect(s.talkToTarget).not.toHaveBeenCalled();
    });

    it('still swings at a body in the way, or with no prompt up', () => {
        expect(talkFacing.call(scene({ entityGrid: { getAt: () => ({ id: 'foe' }) } }), 'up')).toBe(false);
        expect(talkFacing.call(scene({ talkPrompt: { prompted: null } }), 'up')).toBe(false);
    });
});

describe('the staircase under the leader (#5511 part 2)', () => {
    const STAIRS = { x: 4, y: 6 };
    const spot = stairsSpot(STAIRS, 'Use the stairs');

    it('prompts only from on top of it, and never wears a marker', () => {
        const reach = dungeonTalkReach(() => true);
        expect(spot.key).toBe(STAIRS_SPOT_KEY);
        expect(reach.prompt(spot, at(4, 6))).toBe(true);
        expect(reach.prompt(spot, at(5, 6))).toBe(false);
        expect(reach.marker(spot, at(4, 6))).toBe(false);
        expect(reach.marker(spot, at(6, 6))).toBe(false);
    });

    type Fn = (...args: unknown[]) => unknown;
    const proto = DungeonScene.prototype as unknown as Record<string, Fn>;
    function scene(over: Record<string, unknown> = {}) {
        const offerStairs = vi.fn(async () => false);
        const s: Record<string, unknown> = {
            player: { currentGridPosition: { ...STAIRS } },
            playerAdapter: { id: 'leader' },
            run: { isActive: () => true },
            bossFloor: { bossScene: null },
            cutsceneActive: false,
            waitingAtStairs: false,
            turnEngine: {
                offerStairs,
                stairsOfferHere: () => 'plain',
                stairsOffer: () => ({ kind: 'plain', at: { ...STAIRS }, beside: false }),
                mpFloorDone: () => false,
                talkTo: vi.fn(),
            },
            dialogService: { hasOpenDialogs: () => false },
            crashReports: { reportRejection: () => () => undefined },
            talkTargets: () => [],
            talkPrompt: { prompted: { key: STAIRS_SPOT_KEY } },
            entityGrid: { getAt: () => null },
            talkToTarget: vi.fn(),
            ...over,
        };
        s['stairsAskable'] = proto['stairsAskable'];
        s['offerStairsHere'] = proto['offerStairsHere'];
        return { s, offerStairs };
    }

    it('asks the engine again, from the prompt or the menu', () => {
        const { s, offerStairs } = scene();
        proto['offerStairsHere'].call(s);
        expect(offerStairs).toHaveBeenCalledOnce();
    });

    it('is not offered on a boss scene, in a cutscene, while waiting on the stairs, down, or with nothing to ask', () => {
        const engine = (over: Record<string, unknown>) => ({
            offerStairs: vi.fn(), stairsOfferHere: () => 'plain', mpFloorDone: () => false, ...over,
        });
        for (const over of [
            { bossFloor: { bossScene: {} } },
            { cutsceneActive: true },
            { waitingAtStairs: true },
            { run: { isActive: () => false } },
            { turnEngine: engine({ mpFloorDone: () => true }) },
            { turnEngine: engine({ stairsOfferHere: () => null }) },
        ]) {
            const { s } = scene(over);
            expect(proto['stairsAskable'].call(s), JSON.stringify(Object.keys(over))).toBe(false);
            proto['offerStairsHere'].call(s);
            expect((s['turnEngine'] as { offerStairs: () => unknown }).offerStairs).not.toHaveBeenCalled();
        }
    });

    it('waits for a dialog that is already up', () => {
        const { s, offerStairs } = scene({ dialogService: { hasOpenDialogs: () => true } });
        proto['offerStairsHere'].call(s);
        expect(offerStairs).not.toHaveBeenCalled();
    });

    it('an attack press at nobody while the prompt names the stairs asks them; a body in the way still takes the swing', () => {
        const { s, offerStairs } = scene();
        expect(proto['talkFacing'].call(s, 'up')).toBe(true);
        expect(offerStairs).toHaveBeenCalledOnce();
        expect(s['talkToTarget']).not.toHaveBeenCalled();

        const foe = scene({ entityGrid: { getAt: () => ({ id: 'foe' }) } });
        expect(proto['talkFacing'].call(foe.s, 'up')).toBe(false);
        expect(foe.offerStairs).not.toHaveBeenCalled();
    });
});

describe('the floor\'s exit beside the leader, a teammate on it (ticket stairs-prompt-party)', () => {
    const STAIRS = { x: 4, y: 6 };
    const LEADER = { x: 3, y: 6 };
    const spot = stairsSpot(STAIRS, 'Use the stairs', true);

    it('is a stairs spot of its own, prompted from one tile and never wearing a marker', () => {
        const reach = dungeonTalkReach(() => true);
        expect(spot.key).toBe(STAIRS_BESIDE_SPOT_KEY);
        expect(isStairsSpot(spot.key)).toBe(true);
        expect(isStairsSpot(STAIRS_SPOT_KEY)).toBe(true);
        expect(isStairsSpot('client:m1')).toBe(false);
        expect(reach.prompt(spot, at(3, 6))).toBe(true);
        expect(reach.prompt(spot, at(3, 5))).toBe(true);
        expect(reach.prompt(spot, at(2, 6))).toBe(false);
        expect(reach.marker(spot, at(3, 6))).toBe(false);
    });

    type Fn = (...args: unknown[]) => unknown;
    const proto = DungeonScene.prototype as unknown as Record<string, Fn>;
    function scene(body: { id: string } | null) {
        const offerStairs = vi.fn(async () => false);
        const s: Record<string, unknown> = {
            player: { currentGridPosition: { ...LEADER } },
            playerAdapter: { id: 'leader' },
            run: { isActive: () => true },
            bossFloor: { bossScene: null },
            cutsceneActive: false,
            waitingAtStairs: false,
            turnEngine: {
                offerStairs,
                stairsOfferHere: () => 'plain',
                stairsOffer: () => ({ kind: 'plain', at: { ...STAIRS }, beside: true }),
                mpFloorDone: () => false,
                talkTo: vi.fn(),
            },
            dialogService: { hasOpenDialogs: () => false },
            crashReports: { reportRejection: () => () => undefined },
            talkTargets: () => [],
            talkPrompt: { prompted: { key: STAIRS_BESIDE_SPOT_KEY } },
            entityGrid: { getAt: () => body },
            talkToTarget: vi.fn(),
        };
        s['stairsAskable'] = proto['stairsAskable'];
        s['offerStairsHere'] = proto['offerStairsHere'];
        return { s, offerStairs };
    }

    it('Ⓐ at the teammate on the stairs asks the stairs, never a swing at them', () => {
        const { s, offerStairs } = scene({ id: 'peer-bbb' });
        expect(proto['talkFacing'].call(s, 'right')).toBe(true);
        expect(offerStairs).toHaveBeenCalledOnce();
    });

    it('Ⓐ at a body anywhere else still takes the swing', () => {
        const { s, offerStairs } = scene({ id: 'foe' });
        expect(proto['talkFacing'].call(s, 'up')).toBe(false);
        expect(offerStairs).not.toHaveBeenCalled();
    });
});
