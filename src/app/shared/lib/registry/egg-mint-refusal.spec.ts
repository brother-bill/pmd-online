import { REGISTER_CONFIG } from '@singularity/pmd-contracts';
import { isEggRosterFullRefusal } from './egg-mint-refusal';

/**
 * `pmdMintEgg`'s two 409s, as api-time words them (`pmd.service.ts`
 * `mintEgg`): only the full register is the player's to fix (doc 93 §5.3).
 */
describe('isEggRosterFullRefusal', () => {
    it("reads api-time's full-register 409 as the roster", () => {
        expect(
            isEggRosterFullRefusal({
                statusCode: 409,
                message: `the roster is full (${REGISTER_CONFIG.rosterCap}); the Egg waits until there is room`,
                error: 'Conflict',
            }),
        ).toBe(true);
    });

    it("keeps the not-yet 409 not yet", () => {
        expect(
            isEggRosterFullRefusal({
                statusCode: 409,
                message: 'the Egg from mission daily-2026-12-15-3 hatches at 2026-12-17T07:05:00.000Z',
                error: 'Conflict',
            }),
        ).toBe(false);
    });

    it('reads a message list, and nothing that is not a refusal body', () => {
        expect(isEggRosterFullRefusal({ message: ['the roster is full (1000)'] })).toBe(true);
        expect(isEggRosterFullRefusal(undefined)).toBe(false);
        expect(isEggRosterFullRefusal('the roster is full')).toBe(false);
        expect(isEggRosterFullRefusal({ message: 42 })).toBe(false);
    });
});
