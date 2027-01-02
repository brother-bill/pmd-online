import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LIB_ICON_NAMES } from '@singularity/ngx-ui';
import { PLAYER_BADGES as CONTRACT_BADGES, PlayerCardSchema } from '@singularity/pmd-contracts';
import en from '../../../../../public/i18n/en.json';
import es from '../../../../../public/i18n/es.json';
import ja from '../../../../../public/i18n/ja.json';
import { PLAYER_BADGES, PLAYER_BADGE_VIEWS, cardBadges, isPlayerBadge, playerBadgesOf } from './player-badges';

/**
 * Which badges a player card shows (#6137): only the ids in `PLAYER_BADGES`,
 * in the server's order, Helper once whoever says it, and nothing (never an
 * error) from an api-time that predates badges.
 */

const ids = (views: readonly { id: string }[]) => views.map(view => view.id);

const CARD = { userId: 7, teamName: 'Team Blaze', alias: 'Brave Charizard #4821', aliasAvatar: 'Charizard', leaderSpecies: 'Charizard', rankTier: 3 };

describe('playerBadgesOf', () => {
    it('shows the known ids in the order the card gives them', () => {
        expect(ids(playerBadgesOf(['playtester', 'sos-rescuer', 'helper']))).toEqual(['playtester', 'sos-rescuer', 'helper']);
    });

    it('ignores an id this build does not know, and shows the rest', () => {
        expect(ids(playerBadgesOf(['founder', 'sos-rescuer', 'event-2027']))).toEqual(['sos-rescuer']);
    });

    it('reads an absent or empty list as no badges', () => {
        expect(playerBadgesOf(undefined)).toEqual([]);
        expect(playerBadgesOf(null)).toEqual([]);
        expect(playerBadgesOf([])).toEqual([]);
    });

    it('never throws on a list that is not one, or on entries that are not ids', () => {
        expect(playerBadgesOf('helper' as unknown as string[])).toEqual([]);
        expect(ids(playerBadgesOf([1, null, { id: 'helper' }, 'playtester']))).toEqual(['playtester']);
    });

    it('shows a repeated id once', () => {
        expect(ids(playerBadgesOf(['helper', 'helper', 'playtester', 'helper']))).toEqual(['helper', 'playtester']);
    });

    describe('the Helper flag merges with the helper id', () => {
        it('a Helper the list already has shows once, where the list put it', () => {
            expect(ids(playerBadgesOf(['helper', 'sos-rescuer'], true))).toEqual(['helper', 'sos-rescuer']);
        });

        it('a Helper only the flag knows of goes last', () => {
            expect(ids(playerBadgesOf(['sos-rescuer'], true))).toEqual(['sos-rescuer', 'helper']);
            expect(ids(playerBadgesOf(undefined, true))).toEqual(['helper']);
        });

        it('no flag adds nothing', () => {
            expect(ids(playerBadgesOf(['playtester'], false))).toEqual(['playtester']);
        });
    });

    it('reads a card from an api-time without badges, through the contract, as none', () => {
        expect(cardBadges(PlayerCardSchema.parse(CARD))).toBeUndefined();
        expect(playerBadgesOf(cardBadges(PlayerCardSchema.parse(CARD)))).toEqual([]);
    });
});

describe('cardBadges', () => {
    it("reads a card's badge list, in its order", () => {
        expect(cardBadges({ ...CARD, badges: ['playtester', 'founder'] })).toEqual(['playtester', 'founder']);
    });

    it('reads no card, no list or a list that is not one as none', () => {
        expect(cardBadges(null)).toBeUndefined();
        expect(cardBadges(undefined)).toBeUndefined();
        expect(cardBadges(CARD)).toBeUndefined();
        expect(cardBadges({ ...CARD, badges: 'helper' })).toBeUndefined();
    });
});

describe('PLAYER_BADGES', () => {
    it('is the contract’s list, the three service badges of doc 100 §6 included, and knows no other id', () => {
        expect(PLAYER_BADGES).toBe(CONTRACT_BADGES);
        expect([...PLAYER_BADGES]).toEqual(expect.arrayContaining(['rescue-regular', 'board-regular', 'raid-veteran']));
        expect(PLAYER_BADGES.every(isPlayerBadge)).toBe(true);
        expect(isPlayerBadge('founder')).toBe(false);
        expect(isPlayerBadge('')).toBe(false);
    });
});

describe('PLAYER_BADGE_VIEWS', () => {
    it('tells the four Weekly Trial badges apart by name and by icon (doc 87 §10.2)', () => {
        const trial = (['trial-explorer', 'trial-expert', 'trial-master', 'trial-veteran'] as const).map(id => PLAYER_BADGE_VIEWS[id]);
        expect(new Set(trial.map(view => view.icon)).size).toBe(4);
        expect(trial.map(view => en.story['player-card'].badges[view.id as 'trial-expert'].name)).toEqual([
            'Trial Explorer', 'Trial Expert', 'Trial Master', 'Trial Veteran',
        ]);
    });

    it('has one view for every badge the contract lists, and no other', () => {
        expect(Object.keys(PLAYER_BADGE_VIEWS).sort()).toEqual([...PLAYER_BADGES].sort());
        for (const id of PLAYER_BADGES) expect(PLAYER_BADGE_VIEWS[id].id).toBe(id);
    });

    it('draws each with an icon ngx-ui has, and a different one for each', () => {
        const icons = PLAYER_BADGES.map(id => PLAYER_BADGE_VIEWS[id].icon);
        for (const icon of icons) expect(LIB_ICON_NAMES).toContain(icon);
        expect(new Set(icons).size).toBe(icons.length);
    });

    it('names and explains each badge in every language pack', () => {
        const read = (pack: unknown, key: string) =>
            key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], pack);
        const keys = [
            'story.player-card.badges.label',
            'story.player-card.badges.badge',
            ...PLAYER_BADGES.flatMap(id => [PLAYER_BADGE_VIEWS[id].nameKey, PLAYER_BADGE_VIEWS[id].aboutKey]),
        ];
        for (const [lang, pack] of Object.entries({ en, es, ja })) {
            const names = PLAYER_BADGES.map(id => read(pack, PLAYER_BADGE_VIEWS[id].nameKey));
            expect(new Set(names).size, `${lang} names`).toBe(names.length);
            for (const key of keys) expect(typeof read(pack, key), `${lang} ${key}`).toBe('string');
            expect(read(pack, 'story.player-card.badges.badge'), lang).toContain('{{name}}');
        }
    });

    it('calls the `helper` badge Staff, on the card and in the Zosma roster (owner, 2026-12-23)', () => {
        expect(PLAYER_BADGE_VIEWS.helper.id).toBe('helper');
        expect(en.story['player-card'].badges.helper).toEqual({ name: 'Staff', about: 'Volunteers on the PMD Online team.' });
        expect(es.story['player-card'].badges.helper.name).toBe('Staff');
        for (const [lang, pack] of Object.entries({ en, es, ja })) {
            expect(pack.story.zosma.roster.helper, lang).toBe(pack.story['player-card'].badges.helper.name);
        }
    });
});

/**
 * Each badge's accent (`player-badges.component.ts`) is a light token read
 * over the navy panel: text at AA (4.5:1) against both ends of the panel's
 * gradient, the darker of which is also the flat fill.
 */
describe('badge accents keep AA contrast on the panel', () => {
    const styles = readFileSync(join(import.meta.dirname, '../../../../styles.scss'), 'utf8');
    const token = (name: string): string => {
        const match = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})\\s*;`).exec(styles);
        if (!match) throw new Error(`--${name} not found in styles.scss`);
        return match[1];
    };
    const luminance = (hex: string) => {
        const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
            .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrast = (a: string, b: string) => {
        const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
        return (hi + 0.05) / (lo + 0.05);
    };
    const component = readFileSync(join(import.meta.dirname, '../../components/player-badges/player-badges.component.ts'), 'utf8');
    const accents = [...component.matchAll(/--player-badge-accent:\s*var\(--([\w-]+)\)/g)].map(match => match[1]);

    it('uses three accents, so a badge is told apart by its name and never by color', () => {
        expect(new Set(accents)).toEqual(new Set(['pmd-info', 'pmd-warn', 'pmd-ok']));
    });

    for (const panel of ['pmd-panel-top', 'pmd-panel-bg']) {
        it(`reads every accent at 4.5:1 or more on --${panel}`, () => {
            for (const accent of accents) {
                expect(contrast(token(accent), token(panel)), accent).toBeGreaterThanOrEqual(4.5);
            }
        });
    }
});
