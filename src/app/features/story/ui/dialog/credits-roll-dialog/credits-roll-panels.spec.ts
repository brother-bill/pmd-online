import { describe, expect, it } from 'vitest';
import type { CreditsRollData } from '../../../../../core/dialogs/credits-roll.dialog';
import type { CreditsData } from '../../../../../shared/lib/credits/notice-credits';
import { CREDITS } from '../../../../../shared/lib/credits/credits.generated';
import { creditsRollNames, creditsRollPanels, type CreditsRollPanel } from './credits-roll-panels';

const CREDITS_FIXTURE: CreditsData = {
    notices: [
        { heading: 'Third-party notices', blocks: [{ kind: 'text', text: [{ text: 'Prose, never a name.' }] }] },
        {
            heading: 'Code included',
            blocks: [
                {
                    kind: 'entries',
                    entries: [
                        {
                            work: [{ text: 'dungeon-mystery', href: 'https://x.test/dm' }],
                            fields: [
                                { label: 'Author', value: [{ text: 'EpicYoshiMaster' }] },
                                { label: 'Source', value: [{ text: 'https://x.test/dm', href: 'https://x.test/dm' }] },
                            ],
                        },
                    ],
                },
            ],
        },
        {
            heading: 'Libraries',
            blocks: [{ kind: 'entries', entries: [{ work: [{ text: 'Phaser' }], fields: [{ label: 'License', value: [{ text: 'MIT' }] }] }] }],
        },
    ],
    spriteArtists: { names: ['Audino', 'Bea', 'Cal', 'Dot', 'Eve'], unnamed: 3 },
    assetRoles: [{ role: 'composer', names: ['Arata Iiyoshi', 'Keisuke Ito'] }],
};

const DATA: CreditsRollData = {
    acts: [
        { title: 'Act 2', stills: [{ image: 'a.png', caption: 'one' }] },
        { title: 'Act 3', stills: [{ image: null, caption: 'two' }] },
    ],
    vows: [{ ordinal: 1, question: 'Would you?', answer: 'Yes.' }],
    told: [
        { speaker: 'Pal', text: 'So there is this beach.' },
        { speaker: 'Pal', text: 'Face-down in the sand.' },
        { speaker: 'Pal', text: 'It has a bell in it.' },
    ],
};

const kinds = (panels: readonly CreditsRollPanel[]) =>
    panels.map(panel => (panel.kind === 'told' ? `told:${panel.line.text}` : panel.kind === 'act' ? `act:${panel.act.title}` : panel.kind));

describe('creditsRollPanels (doc 71 A4-6a)', () => {
    it('rolls the title, a line, the stills, a line, the vows, a line, the names and the end, in that order', () => {
        const order = kinds(creditsRollPanels(DATA, CREDITS_FIXTURE, 40));
        expect(order).toEqual([
            'title',
            'told:So there is this beach.',
            'act:Act 2',
            'act:Act 3',
            'told:Face-down in the sand.',
            'vows',
            'told:It has a bell in it.',
            'names',
            'names',
            'names',
            'end',
        ]);
    });

    it('leaves out an empty block and keeps the lines in their order', () => {
        const order = kinds(creditsRollPanels({ acts: [{ title: 'Act 2', stills: [] }], vows: [], told: DATA.told }, CREDITS_FIXTURE, 40));
        expect(order.slice(0, 4)).toEqual(['title', 'told:So there is this beach.', 'told:Face-down in the sand.', 'told:It has a bell in it.']);
        expect(order).not.toContain('vows');
        expect(order).not.toContain('act:Act 2');
    });
});

describe('creditsRollNames: the name list out of the generated credits', () => {
    it('lists the artists, every file credit by role, and each authored work as "work — author", links dropped', () => {
        const lists = creditsRollNames(CREDITS_FIXTURE, 40);
        expect(lists).toEqual([
            { headingKey: 'story.settings.credits.spriteArtists', names: ['Audino', 'Bea', 'Cal', 'Dot', 'Eve'], continued: false, unnamed: 3 },
            { headingKey: 'story.settings.credits.fileCredits', names: ['composer: Arata Iiyoshi, Keisuke Ito'], continued: false },
            { heading: 'Code included', names: ['dungeon-mystery — EpicYoshiMaster'], continued: false },
        ]);
    });

    it('pages a long list, the heading on its first page and the unnamed count after its last', () => {
        const artists = creditsRollNames(CREDITS_FIXTURE, 2).filter(list => list.headingKey === 'story.settings.credits.spriteArtists');
        expect(artists.map(list => list.names)).toEqual([['Audino', 'Bea'], ['Cal', 'Dot'], ['Eve']]);
        expect(artists.map(list => list.continued)).toEqual([false, true, true]);
        expect(artists.map(list => list.unnamed)).toEqual([undefined, undefined, 3]);
    });

    it('names every artist the shipped credits list, and nobody twice', () => {
        const lists = creditsRollNames(CREDITS, 40);
        const artists = lists.filter(list => list.headingKey === 'story.settings.credits.spriteArtists').flatMap(list => list.names);
        expect(artists).toEqual(CREDITS.spriteArtists.names);
        expect(lists.every(list => list.names.length <= 40)).toBe(true);
    });
});
