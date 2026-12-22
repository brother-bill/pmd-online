import { afterEach, describe, expect, it, vi } from 'vitest';
import { GuildGroundsScene } from './guild-grounds.scene';

vi.mock('phaser', async () => (await import('../../../../../testing/phaser.mock')).phaserModuleMock());

afterEach(() => vi.restoreAllMocks());

/**
 * The quiz tent (doc 08 §6) on a full roster (doc 93 §5.3): a retake brings
 * a starter, so at `BALANCE.rosterCap` the tent says the remedy at the door
 * instead of offering a sitting whose starter could not join. The scene is
 * a prototype stand-in, as `onboarding-resume.spec.ts` drives the quiz.
 */
function tent(room: boolean) {
    const confirm = vi.fn(async () => false);
    const sayStory = vi.fn(async () => ({}));
    const stand = Object.assign(Object.create(GuildGroundsScene.prototype), {
        save: { canAddToRoster: vi.fn(async () => room) },
        dialogService: { confirm },
        storyText: (key: string) => key,
        sayStory,
        scene: { isActive: () => true, key: 'DistrictNorthScene' },
        dialogBusy: false,
    });
    return { open: () => stand['openQuizTent']() as Promise<void>, confirm, sayStory, stand };
}

describe('the quiz tent on a full roster (doc 93 §5.3)', () => {
    it('says the remedy line and offers no retake', async () => {
        const t = tent(false);
        await t.open();
        expect(t.confirm).not.toHaveBeenCalled();
        expect(t.sayStory).toHaveBeenCalledWith(['story.register.cap.full_hint']);
        expect(t.stand.dialogBusy).toBe(false);
    });

    it('offers the retake while there is room', async () => {
        const t = tent(true);
        await t.open();
        expect(t.confirm).toHaveBeenCalledTimes(1);
        expect(t.sayStory).not.toHaveBeenCalled();
    });
});
