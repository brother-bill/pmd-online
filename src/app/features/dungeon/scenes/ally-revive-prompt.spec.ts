import { packText } from '../../../../testing/switchable-pack';
import { allyRevivePrompt } from './ally-revive-prompt';

describe('allyRevivePrompt', () => {
    it('names the seed in the language on screen (#7288)', () => {
        expect(allyRevivePrompt('Vulpix', (key, params) => packText('es', key, params)).body).toBe(
            '¿Usar una Semilla Revivir para reanimar a Vulpix?',
        );
        // Japanese has no item names yet, so the English one.
        expect(allyRevivePrompt('Vulpix', (key, params) => packText('ja', key, params)).body).toContain('Reviver Seed');
        expect(allyRevivePrompt('Vulpix', (key, params) => packText('en', key, params)).body).toBe(
            'Use a Reviver Seed to revive Vulpix?',
        );
    });
});
