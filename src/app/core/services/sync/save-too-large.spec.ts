import { PmdSaveBlobSchema, REGISTER_CONFIG, SAVE_ERRORS, SAVE_LIMITS } from '@singularity/pmd-contracts';
import { SaveTooLargeError, rosterBoundRefused, saveSizeFields } from './save-too-large';

/**
 * The size refusal's report names the fields over their bounds (follow-up of
 * PMD-ONLINE-CV, 2026-12-16), read off the zod issues of this device's own
 * parse, so the next one is diagnosed from Sentry.
 */
describe('saveSizeFields', () => {
    it('names each list once, its positions as *, with the bound', () => {
        const error = {
            issues: [
                { code: 'too_big', origin: 'array', maximum: 256, path: ['missions'] },
                { code: 'too_big', origin: 'string', maximum: 64, path: ['roster', 3, 'species'] },
                { code: 'too_big', origin: 'string', maximum: 64, path: ['roster', 9, 'species'] },
                { code: 'custom', params: { saveLimit: true }, path: ['profile', 'storyFlags'] },
            ],
        };
        expect(saveSizeFields(error)).toEqual([
            'missions (max 256)',
            'profile.storyFlags',
            'roster.*.species (max 64)',
        ]);
    });

    it('reads a real refusal of the save schema', () => {
        const parsed = PmdSaveBlobSchema.safeParse({
            profile: { teamName: 'T'.repeat(SAVE_LIMITS.teamNameMax + 1) },
        });
        expect(parsed.success).toBe(false);
        expect(saveSizeFields(parsed.error)).toContain(`profile.teamName (max ${SAVE_LIMITS.teamNameMax})`);
    });

    it('names nothing for an error that is not a zod error', () => {
        expect(saveSizeFields(new Error('network'))).toEqual([]);
        expect(saveSizeFields(null)).toEqual([]);
    });
});

describe('SaveTooLargeError', () => {
    it('keeps the keyed message, and adds the fields when there are any', () => {
        expect(new SaveTooLargeError('server', null).message).toBe(`${SAVE_ERRORS.tooLarge}: refused by server`);
        const error = new SaveTooLargeError('schema', null, ['missions (max 256)']);
        expect(error.message).toBe(`${SAVE_ERRORS.tooLarge}: refused by schema at missions (max 256)`);
        expect(error.fields).toEqual(['missions (max 256)']);
    });

    it('names at most five fields and counts the rest', () => {
        const fields = Array.from({ length: 7 }, (_, i) => `field${i}`);
        expect(new SaveTooLargeError('schema', null, fields).message).toBe(
            `${SAVE_ERRORS.tooLarge}: refused by schema at field0, field1, field2, field3, field4 and 2 more`,
        );
    });
});

describe('rosterBoundRefused (doc 93 §5.3)', () => {
    it("reads the roster's own length bound off the issue", () => {
        const error = { issues: [{ code: 'too_big', origin: 'array', maximum: REGISTER_CONFIG.rosterCap, path: ['roster'] }] };
        expect(rosterBoundRefused(error)).toBe(REGISTER_CONFIG.rosterCap);
    });

    it("leaves a roster entry's field and every other list to the general line", () => {
        expect(
            rosterBoundRefused({
                issues: [
                    { code: 'too_big', origin: 'string', maximum: 64, path: ['roster', 3, 'species'] },
                    { code: 'too_big', origin: 'array', maximum: 256, path: ['missions'] },
                ],
            }),
        ).toBeNull();
        expect(rosterBoundRefused(new Error('network'))).toBeNull();
    });
});
