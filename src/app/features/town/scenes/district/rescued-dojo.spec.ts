import { afterEach, describe, expect, it, vi } from 'vitest';

import type { PmdRunState } from '../../../../core/services/database/database.service';
import { DOJO_BOUTS } from '../../../../shared/config/dojo/dojo.config';
import type { RescueJob } from '../../../dungeon/services/rescue.service';
import { GuildGroundsScene } from './guild-grounds.scene';

vi.mock('phaser', async () => (await import('../../../../../testing/phaser.mock')).phaserModuleMock());

afterEach(() => vi.restoreAllMocks());

const sos = { id: 'tiny-woods', dungeonId: 'tiny-woods', status: 'awaiting-rescue', rescueJobId: 7 } as PmdRunState;

function dojo(states: PmdRunState[], jobs: Pick<RescueJob, 'id' | 'status'>[], active = () => true) {
    const said: string[] = [];
    const capturedWhileAsking: boolean[] = [];
    const startDojoBout = vi.fn(() => true);
    const grounds = Object.assign(Object.create(GuildGroundsScene.prototype) as object, {
        selectOpen: false,
        scene: { isActive: active },
        db: { listRunStates: async () => states },
        rescue: { listMine: async () => { capturedWhileAsking.push(grounds.selectOpen); return jobs; } },
        gatheringLine: { during: (work: Promise<unknown>) => work },
        run: { startDojoBout },
        dialogService: { closeAll: vi.fn() },
        confirmLevelSync: async () => true,
        transitionToLazy: async () => undefined,
        runDisplayName: (id: string) => id,
        storyText: (key: string) => key,
        sayStory: async (lines: string[]) => void said.push(...lines),
    }) as { selectOpen: boolean };
    const launch = () => (GuildGroundsScene.prototype as unknown as {
        launchDojoBout(this: object, choice: { boutId: string; unrestricted: boolean }): Promise<string>;
    }).launchDojoBout.call(grounds, { boutId: DOJO_BOUTS[0].id, unrestricted: false });
    return { launch, said, startDojoBout, capturedWhileAsking, grounds };
}

/** Marowak sent a rescued team's player away until the run was resumed: its row still says `awaiting-rescue`. */
describe("Marowak's dojo and the player's own SOS", () => {
    it('a rescued team is not down: the bout starts', async () => {
        const at = dojo([sos], [{ id: 7, status: 'rescued' }]);
        expect(await at.launch()).toBe('started');
        expect(at.said).toEqual([]);
        expect(at.startDojoBout).toHaveBeenCalledOnce();
        // Nothing else on the grounds opened while the board was asked
        expect(at.capturedWhileAsking).toEqual([true]);
        expect(at.grounds.selectOpen).toBe(false);
    });

    it.each([
        ['still open', [{ id: 7, status: 'open' as const }]],
        ['unknown, with no answer', []],
    ])('a team whose SOS is %s keeps the player off the mat', async (_, jobs) => {
        const at = dojo([sos], jobs);
        expect(await at.launch()).toBe('blocked');
        expect(at.said).toEqual(['story.hub.sos.down.1', 'story.square.dojo.sos.2']);
        expect(at.startDojoBout).not.toHaveBeenCalled();
    });

    it('starts nothing once the player has left the grounds', async () => {
        const at = dojo([sos], [{ id: 7, status: 'rescued' }], () => false);
        expect(await at.launch()).toBe('blocked');
        expect(at.startDojoBout).not.toHaveBeenCalled();
    });
});
