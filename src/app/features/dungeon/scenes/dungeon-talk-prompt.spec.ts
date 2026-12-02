import { describe, expect, it, vi } from 'vitest';

import { BALANCE } from '../../../shared/config/balance.config';
import { tileToWorld } from '../../../shared/config/dungeon-grid/dungeon.config';
import { DungeonScene } from './dungeon.scene';
import { dungeonTalkReach, facedTarget, talkMove, talkSpot, type DungeonTalkTarget } from './dungeon-talk-prompt';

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

    it('still swings at a body in the way, or with no prompt up', () => {
        expect(talkFacing.call(scene({ entityGrid: { getAt: () => ({ id: 'foe' }) } }), 'up')).toBe(false);
        expect(talkFacing.call(scene({ talkPrompt: { prompted: null } }), 'up')).toBe(false);
    });
});
