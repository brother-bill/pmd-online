import { describe, expect, it, vi } from 'vitest';

import { GatheringLineService } from '../../services/gathering-line.service';
import { HubWorldScene } from './hub-world.scene';

/**
 * Every run launched from the square marks the departure (R73). The story
 * run (`launchStoryRun`) and the gate's `launchRun` never did, so while the
 * dungeon loaded behind the curtain the square still offered its walk-ups,
 * its roads and its click walk, and its cursor read keepers whose sheets the
 * dungeon's entry had swept. They all hand off through `changeScene`.
 */

interface StandIn {
    hubVisitId: number;
    departing: boolean;
    player: { inputLocked: boolean };
    sys: { isTransitioning: () => boolean; settings: { isTransition: boolean } };
    transitionToLazy: ReturnType<typeof vi.fn>;
    gatheringLine: GatheringLineService;
}

function square(options: { handsOff: boolean; locked?: boolean }): StandIn {
    const phaser = { outgoing: false };
    const hub = Object.assign(Object.create(HubWorldScene.prototype) as object, {
        hubVisitId: 3,
        departing: false,
        player: { inputLocked: options.locked ?? false },
        scene: { isActive: () => true, key: 'HubWorldScene' },
        sys: { isTransitioning: () => phaser.outgoing, settings: { isTransition: false } },
        transitionToLazy: vi.fn(async () => {
            // Phaser takes the handoff, or refuses it.
            if (options.handsOff) phaser.outgoing = true;
        }),
        gatheringLine: new GatheringLineService(),
    });
    return hub as unknown as StandIn;
}

const changeScene = (hub: StandIn) => (HubWorldScene.prototype.changeScene as (this: StandIn) => Promise<void>).call(hub);

describe('a run launched from the square marks its departure (R73)', () => {
    it('departs and locks the walker before the dungeon is asked for, and stays departed once handed off', async () => {
        const hub = square({ handsOff: true });
        hub.transitionToLazy.mockImplementationOnce(async () => {
            expect(hub.departing).toBe(true);
            expect(hub.player.inputLocked).toBe(true);
            hub.sys.isTransitioning = () => true;
        });
        await changeScene(hub);
        expect(hub.transitionToLazy).toHaveBeenCalledWith('DungeonScene');
        expect(hub.departing).toBe(true);
        expect(hub.player.inputLocked).toBe(true);
    });

    // Doc 66 §4: the "Gathering the party…" line is the square's, and the
    // handoff starting takes it down, whatever wait is still pending.
    it('takes the gathering line down before the dungeon is asked for', async () => {
        vi.useFakeTimers();
        try {
            const hub = square({ handsOff: true });
            void hub.gatheringLine.during(new Promise(() => undefined));
            await vi.advanceTimersByTimeAsync(10_000);
            expect(hub.gatheringLine.visible()).toBe(true);
            hub.transitionToLazy.mockImplementationOnce(async () => {
                expect(hub.gatheringLine.visible()).toBe(false);
            });
            await changeScene(hub);
            expect(hub.transitionToLazy).toHaveBeenCalledOnce();
        } finally {
            vi.useRealTimers();
        }
    });

    it('gives the square back when the handoff never happened', async () => {
        const hub = square({ handsOff: false });
        await changeScene(hub);
        expect(hub.departing).toBe(false);
        expect(hub.player.inputLocked).toBe(false);
    });

    it('leaves a lock it did not take where it found it', async () => {
        const hub = square({ handsOff: false, locked: true });
        await changeScene(hub);
        expect(hub.departing).toBe(false);
        expect(hub.player.inputLocked).toBe(true);
    });
});
