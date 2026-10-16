import { plotEditTarget, sameDeed } from './plot-edit-gate';
import type { PlotEditGateInput } from './plot-edit-gate';

/**
 * The decorate gate (doc 22 §6.4): the viewer's OWN slot on a friend's road,
 * by account id, and nothing else. MP-1 holds everywhere around it.
 */
const input = (patch: Partial<PlotEditGateInput> = {}): PlotEditGateInput => ({
    viewerUserId: 5,
    hostUserId: 328,
    hostName: 'Team 328',
    slot: 1,
    plot: { owner: { userId: 5 }, mayDecorate: true },
    ...patch,
});

describe('plotEditTarget (doc 22 §6.4)', () => {
    it('opens my own deed on a friend\'s road', () => {
        expect(plotEditTarget(input())).toEqual({ host: 328, hostName: 'Team 328', slot: 1, mayDecorate: true });
    });

    it('still names my deed without "May decorate" — frozen, so Pack up has somewhere to stand', () => {
        expect(plotEditTarget(input({ plot: { owner: { userId: 5 }, mayDecorate: false } })))
            .toEqual({ host: 328, hostName: 'Team 328', slot: 1, mayDecorate: false });
    });

    it('stays shut for everything else', () => {
        // Another holder's slot.
        expect(plotEditTarget(input({ plot: { owner: { userId: 6 }, mayDecorate: true } }))).toBeNull();
        // An unsold slot (the show home), or one never read.
        expect(plotEditTarget(input({ plot: { owner: null, mayDecorate: false } }))).toBeNull();
        expect(plotEditTarget(input({ plot: null }))).toBeNull();
        // A guest.
        expect(plotEditTarget(input({ viewerUserId: null }))).toBeNull();
        // A road with no account behind it: a model home, a live host without plots.
        expect(plotEditTarget(input({ hostUserId: null }))).toBeNull();
        // My own road: every slot there is a friend's.
        expect(plotEditTarget(input({ hostUserId: 5 }))).toBeNull();
    });

    it('a permission change is the same deed; another slot or road is not', () => {
        const open = plotEditTarget(input())!;
        const frozen = plotEditTarget(input({ plot: { owner: { userId: 5 }, mayDecorate: false } }))!;
        expect(sameDeed(open, frozen)).toBe(true);
        expect(sameDeed(open, { ...open, slot: 2 })).toBe(false);
        expect(sameDeed(open, { ...open, host: 9 })).toBe(false);
        expect(sameDeed(open, null)).toBe(false);
        expect(sameDeed(null, null)).toBe(false);
    });
});
