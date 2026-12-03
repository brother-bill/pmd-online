import { describe, expect, it } from 'vitest';
import { enInstant } from '../../../../../testing/en-pack';
import { RESCUE_CODE_CLIENT_UNKNOWN, localizeMissionClient, rescueCodeClient } from './rescue-code-client';

describe('rescue-code mission clients', () => {
    const t = (key: string, params?: Record<string, string>) => enInstant(key, params);
    const keys = (key: string, params?: Record<string, string>) => `${key} ${JSON.stringify(params ?? {})}`;

    it('stores the client as English text, as saves already hold it', () => {
        expect(rescueCodeClient('Bidoof')).toBe("Bidoof's team");
        expect(rescueCodeClient(null)).toBe(RESCUE_CODE_CLIENT_UNKNOWN);
    });

    it('shows a stored client through the packs', () => {
        expect(localizeMissionClient("Bidoof's team", keys)).toBe('story.rescue_code.client.species {"species":"Bidoof"}');
        expect(localizeMissionClient(RESCUE_CODE_CLIENT_UNKNOWN, keys)).toBe('story.rescue_code.client.unknown {}');
        expect(localizeMissionClient("Bidoof's team", t)).toBe("Bidoof's team");
    });

    it('leaves every other client alone: a species, or a real team name', () => {
        expect(localizeMissionClient('Bidoof', keys)).toBe('Bidoof');
        expect(localizeMissionClient('Team Sunrise', keys)).toBe('Team Sunrise');
    });
});
