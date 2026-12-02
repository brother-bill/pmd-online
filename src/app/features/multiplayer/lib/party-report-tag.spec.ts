import { parseDiagTag } from './parse';
import { mergeReportTag, mintReportTag, parseReportTag } from './party-report-tag';

/** The party's report tag (owner 2026-12-02): random, eight hex digits, the lower wins. */
describe('party report tag', () => {
    it('is eight lowercase hex digits from the random source', () => {
        expect(mintReportTag(bytes => bytes.fill(0xab))).toBe('abababab');
        expect(mintReportTag(bytes => bytes.fill(0x01))).toBe('01010101');
        for (let i = 0; i < 20; i++) expect(mintReportTag()).toMatch(/^[0-9a-f]{8}$/);
    });

    it('is not the share code, nor anything a share code could be read back from', () => {
        // Random, so two mints of one party code differ.
        const tags = new Set(Array.from({ length: 20 }, () => mintReportTag()));
        expect(tags.size).toBe(20);
    });

    it('reads only a tag, from the wire or a caller', () => {
        expect(parseReportTag('0a1b2c3d')).toBe('0a1b2c3d');
        for (const bad of ['0A1B2C3D', '0a1b2c3', '0a1b2c3d4', 'K7MQ2Z', 'zzzzzzzz', 12345678, null, undefined, {}]) {
            expect(parseReportTag(bad)).toBeNull();
        }
        expect(parseDiagTag({ t: '0a1b2c3d' })).toBe('0a1b2c3d');
        expect(parseDiagTag({ t: 'K7MQ2Z' })).toBeNull();
        expect(parseDiagTag(['0a1b2c3d'])).toBeNull();
        expect(parseDiagTag('0a1b2c3d')).toBeNull();
        expect(parseDiagTag(null)).toBeNull();
    });

    it('keeps whichever there is, and the lower of two, so every member converges', () => {
        expect(mergeReportTag(null, null)).toBeNull();
        expect(mergeReportTag(null, '0000beef')).toBe('0000beef');
        expect(mergeReportTag('0000beef', null)).toBe('0000beef');
        expect(mergeReportTag('0000beef', '00000001')).toBe('00000001');
        expect(mergeReportTag('00000001', '0000beef')).toBe('00000001');
    });
});
