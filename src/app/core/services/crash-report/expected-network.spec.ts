import { SPRITE_FALLBACK_WHERE, spriteFallbackMessage, type SpriteFaultReason } from '../../../shared/lib/pokemon-sprite/sprite-fallback';
import { SAVE_CLOSED_BY_VERSIONCHANGE_REPORT, SAVE_CLOSED_REPORT, SAVE_REOPENED_REPORT } from '../database/save-database-closed';
import { ALWAYS_SENT_WHERES, EXPECTED_NETWORK_KINDS, EXPECTED_NETWORK_KIND_IDS, expectedNetworkKind } from './expected-network';

describe('expected-network kinds (owner 2026-12-03)', () => {
    it('names each kind once', () => {
        expect(new Set(EXPECTED_NETWORK_KIND_IDS).size).toBe(EXPECTED_NETWORK_KINDS.length);
    });

    it("holds the sprite rows to the game host's own message, whatever the species and coat", () => {
        const reasons: SpriteFaultReason[] = ['no-manager', 'manifest-missing', 'missing-variant', 'no-playable-animation'];
        for (const reason of reasons) {
            const message = spriteFallbackMessage({ reason, species: '0025', variant: 'Shiny' });
            expect(expectedNetworkKind(SPRITE_FALLBACK_WHERE, message)).toBe(`sprite-fallback:${reason}`);
        }
        // Never reported, so never listed.
        expect(expectedNetworkKind(SPRITE_FALLBACK_WHERE, spriteFallbackMessage({ reason: 'destroyed-manager', species: '0025', variant: 'none' })))
            .toBeNull();
    });

    it('lists nothing else: an unlisted degradation is not a kind', () => {
        expect(expectedNetworkKind('district/painting-missing', 'Map painting did not load (x.png)')).toBeNull();
        expect(expectedNetworkKind(SAVE_CLOSED_REPORT.where, SAVE_CLOSED_REPORT.message)).toBeNull();
    });

    it('counts the save closed by a versionchange (a newer build retired it), and no other close', () => {
        expect(expectedNetworkKind(SAVE_CLOSED_BY_VERSIONCHANGE_REPORT.where, SAVE_CLOSED_BY_VERSIONCHANGE_REPORT.message))
            .toBe('save-closed:versionchange');
        expect(expectedNetworkKind(SAVE_CLOSED_REPORT.where, SAVE_CLOSED_REPORT.message)).toBeNull();
        expect(expectedNetworkKind(SAVE_REOPENED_REPORT.where, SAVE_REOPENED_REPORT.message)).toBeNull();
    });

    it('always sends the save closing and reopening under the tab', () => {
        expect(ALWAYS_SENT_WHERES).toEqual([SAVE_CLOSED_REPORT.where, SAVE_REOPENED_REPORT.where]);
    });
});
