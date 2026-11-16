import { describe, expect, it, vi } from 'vitest';
import { playHomeArrival, homeArrivalAnimations } from './home-arrival-cutscene';
import type { HomeArrivalContext } from './home-arrival-cutscene';
import { StoryScript } from './story-script';

function setup(withActor = true) {
    const script = new StoryScript({ instant: key => key }, {
        hero: { species: 'Charmander', dexNo: 4, name: 'Hero' },
        partner: { species: 'Squirtle', dexNo: 7, name: 'Partner', shiny: true },
    });
    const actor = { walkTo: vi.fn(async () => undefined), face: vi.fn(), sprite: {} };
    const stage = { spawn: vi.fn(async () => withActor ? actor : null) };
    const say = vi.fn(async (_lines: unknown[]) => ({}));
    const ctx = {
        stage, script, partnerStart: { x: 20, y: 60 }, eastRoad: { x: 150, y: 40 },
        director: { emote: vi.fn(async () => undefined), panTo: vi.fn(async () => undefined) }, say,
    };
    return { ctx: ctx as unknown as HomeArrivalContext, stage, actor, say, script };
}

describe('home welcome', () => {
    it('walks the partner to the east road and points before the pact', async () => {
        const { ctx, stage, actor, say, script } = setup();
        await playHomeArrival(ctx);
        expect(stage.spawn).toHaveBeenCalledWith('Squirtle', ctx.partnerStart, {
            facing: 'right', variant: { shiny: true },
        });
        expect(actor.walkTo).toHaveBeenCalledWith(ctx.eastRoad);
        expect(actor.face).toHaveBeenCalledWith('right');
        expect(ctx.director.emote).toHaveBeenCalledWith(actor.sprite, '!');
        expect(say).toHaveBeenCalledTimes(2);
        expect(say.mock.calls[1][0]).toHaveLength(4);
        expect(homeArrivalAnimations(script)[0].species).toBe('Squirtle');
    });

    it('keeps the full dialogue when the staged sprite cannot load', async () => {
        const { ctx, say } = setup(false);
        await playHomeArrival(ctx);
        expect(say).toHaveBeenCalledTimes(2);
        expect(ctx.director.emote).not.toHaveBeenCalled();
    });
});
