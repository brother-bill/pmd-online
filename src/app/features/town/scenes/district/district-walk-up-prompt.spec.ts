import { describe, expect, it, vi } from 'vitest';

import { PlotScene } from '../../../home/scenes/plot.scene';
import { HubWorldScene } from '../hub-world/hub-world.scene';
import { GUILD_DESK_STATION } from '../hub-world/act3-north-cutscenes';
import { GuildGroundsScene } from './guild-grounds.scene';

/**
 * The walk-up rule on a town map (owner 2026-12-02): the `[E] …` prompt is a
 * control, so a click or a tap on its words does what its key does, and a
 * walk-up with a scene waiting wears a `!` over its head from farther away.
 * Driven through the real `DistrictScene` methods on prototype stand-ins, as
 * `district-click-walk.spec.ts` is. The prompt's own Phaser half (the press
 * stopped before the click walk sees it) is `walk-up-prompt.spec.ts`.
 */

type Fn = (...args: unknown[]) => unknown;
function method(proto: object, name: string): Fn {
    return (proto as Record<string, Fn>)[name];
}

describe('the town prompt as a control', () => {
    it('a press on the shown prompt uses the walk-up it names, as E does', () => {
        const useWalkUp = vi.fn();
        const scene = { interactPrompt: { visible: true }, nearestTarget: 'shop', useWalkUp };
        method(GuildGroundsScene.prototype, 'pressPrompt').call(scene);
        expect(useWalkUp).toHaveBeenCalledExactlyOnceWith('shop');
    });

    it('a press on a hidden prompt, or with nothing in reach, does nothing', () => {
        const useWalkUp = vi.fn();
        method(GuildGroundsScene.prototype, 'pressPrompt').call({ interactPrompt: { visible: false }, nearestTarget: 'shop', useWalkUp });
        method(GuildGroundsScene.prototype, 'pressPrompt').call({ interactPrompt: { visible: true }, nearestTarget: null, useWalkUp });
        expect(useWalkUp).not.toHaveBeenCalled();
    });

    it("on the plot, a press does what the plot's own interact key does", () => {
        const interact = vi.fn();
        method(PlotScene.prototype, 'pressPrompt').call({ interactPrompt: { visible: true }, interact });
        expect(interact).toHaveBeenCalledOnce();
        method(PlotScene.prototype, 'pressPrompt').call({ interactPrompt: { visible: false }, interact });
        expect(interact).toHaveBeenCalledOnce();
    });
});

describe('the town markers', () => {
    const body = (x: number, y: number, visible = true) => ({ sprite: { x, y, visible, displayHeight: 40, originY: 1 } });
    function scene(over: Record<string, unknown> = {}) {
        return {
            cutsceneActive: false,
            playerCard: { isOpen: () => false },
            isUiCaptured: () => false,
            nearestTarget: null as string | null,
            interactPrompt: { visible: false },
            stationNpcs: new Map([['guild', body(100, 200)], ['shop', body(300, 200)]]),
            interactables: { bodyOf: () => undefined },
            promptMarkerKeys: () => ['guild'],
            ...over,
        };
    }
    const spots = (s: object) => method(GuildGroundsScene.prototype, 'promptMarkerSpots').call(s) as { key: string; x: number; y: number; headPx: number }[];

    it('stands a marker over each waiting walk-up, at its head', () => {
        expect(spots(scene())).toEqual([expect.objectContaining({ key: 'guild', x: 100, y: 200, headPx: 40 })]);
    });

    it('hides them while a scene, a card or a dialog owns the screen', () => {
        expect(spots(scene({ cutsceneActive: true }))).toEqual([]);
        expect(spots(scene({ playerCard: { isOpen: () => true } }))).toEqual([]);
        expect(spots(scene({ isUiCaptured: () => true }))).toEqual([]);
    });

    it('gives way to the prompt once that walk-up is in reach, and skips a body not drawn', () => {
        expect(spots(scene({ nearestTarget: 'guild', interactPrompt: { visible: true } }))).toEqual([]);
        expect(spots(scene({ stationNpcs: new Map([['guild', body(100, 200, false)]]) }))).toEqual([]);
    });

    it('the square marks the guild desk while the induction waits, and nothing once it has played', () => {
        const keys = method(HubWorldScene.prototype, 'promptMarkerKeys');
        expect(keys.call({ guildWaiting: true })).toEqual([GUILD_DESK_STATION]);
        expect(keys.call({ guildWaiting: false })).toEqual([]);
        expect(method(GuildGroundsScene.prototype, 'promptMarkerKeys').call({})).toEqual([]);
    });

    it('the induction waits from the Team Alakazam sighting until it is recorded', async () => {
        const refresh = method(HubWorldScene.prototype, 'refreshGuildWaiting');
        const none = { hubVisitId: 1, guildWaiting: false, storyState: { hasBeat: async () => false } };
        await refresh.call(none);
        expect(none.guildWaiting).toBe(false);
        const waiting = { hubVisitId: 1, guildWaiting: false, storyState: { hasBeat: async (beat: string) => beat === 'act1.alakazam-sighting' } };
        await refresh.call(waiting);
        expect(waiting.guildWaiting).toBe(true);
        const done = { hubVisitId: 1, guildWaiting: true, storyState: { hasBeat: async () => true } };
        await refresh.call(done);
        expect(done.guildWaiting).toBe(false);
    });
});
