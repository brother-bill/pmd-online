import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { Scenes } from '../../../shared/enums/scenes';
import { ClubScene } from './club.scene';

/**
 * Follow answered in the Stadium, and the square does not open. The outdoor
 * maps lock the walker and fade out first, so they have something to give
 * back (`DistrictScene.leaveFor`). The club takes nothing: no lock, no fade.
 * What the handoff itself holds (`BaseScene.transitionTo`, the real one here)
 * goes with it, and the player is on the floor as before, free to walk out by
 * the door or to follow the next run.
 */

const settle = () => new Promise<void>(resolve => setTimeout(resolve, 0));
const RUN = { dungeonId: 'tiny-woods', runSeed: 1 };

function club(resolveSquare: () => Promise<unknown>) {
    /** The square, still running: Phaser takes no second start of it. */
    const square = { scene: { key: Scenes.HubWorld }, sys: { isActive: () => true, isTransitioning: () => false, settings: {} } };
    const reported: string[] = [];
    const fadeOut = vi.fn();
    const abandon = vi.fn();
    const confirm = vi.fn(async () => true);
    const input = { enabled: true };
    const scene = Object.assign(Object.create(ClubScene.prototype), {
        scene: { key: Scenes.Club, isActive: () => true, get: () => square, manager: { getScene: () => square, scenes: [] } },
        sys: { isActive: () => true, isTransitioning: () => false, settings: {} },
        load: { state: 0 },
        events: new EventEmitter(),
        input,
        cameras: { main: { fadeOut } },
        player: { inputLocked: false },
        sceneCatalog: { resolve: resolveSquare },
        sceneLoading: { begin: vi.fn(), abandon },
        logger: { warn: vi.fn(), info: vi.fn() },
        crashReports: {
            reportRejection: (where: string) => () => void reported.push(where),
            captureDegradation: (where: string) => void reported.push(where),
        },
        dialogs: { confirm, closeAll: vi.fn() },
        trans: { instant: (key: string) => key },
        run: { isActive: () => false },
        raidSchedule: { current: () => null, localWeek: () => ({ raid: { boss: 'Groudon' } }) },
    }) as ClubScene & Record<string, unknown>;
    const follow = async () => {
        scene['onPartyRunStart'](RUN);
        await settle();
    };
    return { scene, follow, reported, fadeOut, abandon, confirm, input };
}

describe('a follow out of the Stadium that does not happen', () => {
    it.each<[string, () => Promise<unknown>, string]>([
        ['never downloads', async () => { throw new Error('Failed to fetch dynamically imported module'); }, 'club/follow-run'],
        ['is refused', async () => class Square {}, 'scene/transition-refused'],
    ])('%s: the player still walks, and the next run is offered', async (_how, resolveSquare, report) => {
        const c = club(resolveSquare);
        await c.follow();
        expect(c.reported).toEqual([report]);
        expect(c.scene.acceptsInput).toBe(true);
        expect(c.input.enabled).toBe(true);
        expect((c.scene['player'] as { inputLocked: boolean }).inputLocked).toBe(false);
        expect(c.fadeOut).not.toHaveBeenCalled();
        // The curtain that went down for the square goes back up.
        if (report === 'scene/transition-refused') expect(c.abandon).toHaveBeenCalledWith(Scenes.HubWorld);

        await c.follow();
        expect(c.confirm).toHaveBeenCalledTimes(2);
    });
});
