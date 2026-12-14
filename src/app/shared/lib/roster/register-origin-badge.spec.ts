import { RegisterOriginSchema } from '@singularity/pmd-contracts';
import { registerOriginBadge } from './register-origin-badge';

describe('registerOriginBadge', () => {
    it('marks a Pokémon caught in Cobblemon and one from brobot, each with its own words and icon', () => {
        expect(registerOriginBadge('minecraft')).toEqual({ kind: 'minecraft', labelKey: 'story.register.mark.minecraft', icon: 'videogame_asset' });
        expect(registerOriginBadge('brobot')).toEqual({ kind: 'brobot', labelKey: 'story.register.mark.brobot', icon: 'chat_bubble_outline' });
    });

    it('marks no origin that is PMD\'s own, and nothing for none', () => {
        const own = RegisterOriginSchema.options.filter(origin => origin !== 'minecraft' && origin !== 'brobot');
        expect(own).toEqual(['starter', 'partner', 'raid', 'recruit', 'vault', 'event', 'filed', 'egg']);
        for (const origin of [...own, 'quiz', 'wild', 'boss', 'pond', 'gift', 'unfiled', '', null, undefined]) {
            expect(registerOriginBadge(origin), String(origin)).toBeNull();
        }
    });
});
