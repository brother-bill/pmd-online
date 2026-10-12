import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CREDITS } from './credits.generated';
import {
    CREDIT_SOURCE_FILES,
    assetRoles,
    buildCredits,
    parseInline,
    parseNotices,
    plainText,
    spriteArtists,
    type SpriteCollabRecord,
} from './notice-credits';

const read = (path: string): string => readFileSync(path, 'utf8');

describe('credits.generated.ts', () => {
    it('is exactly what the notices and attribution records produce today', () => {
        // An edit to THIRD_PARTY_NOTICES.md or a new attribution record
        // fails here until `pnpm run generate:credits` is re-run, so the
        // Credits screen cannot fall behind the notices it renders.
        const fresh = buildCredits({
            notices: read(CREDIT_SOURCE_FILES.notices),
            spriteCollab: JSON.parse(read(CREDIT_SOURCE_FILES.spriteCollab)),
            fileCredits: CREDIT_SOURCE_FILES.fileCredits.map(path => JSON.parse(read(path))),
        });
        expect(CREDITS, 'stale: run `pnpm run generate:credits`').toEqual(fresh);
    });

    it('credits every third-party work the notices list, with its author', () => {
        const works = CREDITS.notices.flatMap(section =>
            section.blocks.flatMap(block => (block.kind === 'entries' ? block.entries : [])),
        );
        const dungeonMystery = works.find(entry => plainText(entry.work).startsWith('dungeon-mystery'));
        expect(dungeonMystery?.fields.find(field => field.label === 'Author')?.value).toEqual([
            { text: 'EpicYoshiMaster' },
        ]);
        expect(works.some(entry => plainText(entry.work).startsWith('Phaser'))).toBe(true);
        expect(CREDITS.spriteArtists.names.length).toBeGreaterThan(100);
        expect(CREDITS.assetRoles.map(group => group.role)).toContain('composer');
    });

    it('links only to https', () => {
        const hrefs = JSON.stringify(CREDITS).match(/"href":"[^"]*"/g) ?? [];
        expect(hrefs.length).toBeGreaterThan(20);
        for (const href of hrefs) expect(href).toMatch(/^"href":"https:\/\//);
    });
});

describe('parseInline', () => {
    it('keeps links, drops emphasis and code marks', () => {
        expect(parseInline('**MIT** for `src/` — see [licence](https://x.test/L), ok')).toEqual([
            { text: 'MIT for src/ — see ' },
            { text: 'licence', href: 'https://x.test/L' },
            { text: ', ok' },
        ]);
    });

    it('links a bare URL without the sentence punctuation around it', () => {
        expect(parseInline('Tiled (https://x.test/tiled, GPL). See https://x.test/a.')).toEqual([
            { text: 'Tiled (' },
            { text: 'https://x.test/tiled', href: 'https://x.test/tiled' },
            { text: ', GPL). See ' },
            { text: 'https://x.test/a', href: 'https://x.test/a' },
            { text: '.' },
        ]);
    });

    it('never links a scheme other than https', () => {
        expect(parseInline('[a](javascript:alert(1)) [b](http://x.test)')).toEqual([{ text: 'a) b' }]);
    });
});

describe('parseNotices', () => {
    const notices = [
        '# Notices',
        '',
        'Intro line one',
        'and two.',
        '',
        '## Code',
        '',
        '| Work | Author | Licence | Source |',
        '|---|---|---|---|',
        '| A lib | Someone | MIT | https://x.test/a |',
        '| B data | — | Not stated \\| maybe | — |',
        'After the table.',
    ].join('\n');

    it('splits headings, joins paragraph lines, and turns table rows into entries', () => {
        expect(parseNotices(notices)).toEqual([
            { heading: 'Notices', blocks: [{ kind: 'text', text: [{ text: 'Intro line one and two.' }] }] },
            {
                heading: 'Code',
                blocks: [
                    {
                        kind: 'entries',
                        entries: [
                            {
                                work: [{ text: 'A lib' }],
                                fields: [
                                    { label: 'Author', value: [{ text: 'Someone' }] },
                                    { label: 'Licence', value: [{ text: 'MIT' }] },
                                    {
                                        label: 'Source',
                                        value: [{ text: 'https://x.test/a', href: 'https://x.test/a' }],
                                    },
                                ],
                            },
                            {
                                // An em dash is "nothing here", and an escaped pipe stays in its cell.
                                work: [{ text: 'B data' }],
                                fields: [{ label: 'Licence', value: [{ text: 'Not stated | maybe' }] }],
                            },
                        ],
                    },
                    { kind: 'text', text: [{ text: 'After the table.' }] },
                ],
            },
        ]);
    });
});

describe('spriteArtists', () => {
    it('names each artist used once, prefers a real name, and counts Discord-only ones', () => {
        const record: SpriteCollabRecord = {
            snapshotOrder: ['old', 'new'],
            snapshots: [
                { commit: 'new', artists: { a: { name: 'Zed' }, b: { name: '<@!222>' }, c: { name: '<@!333>' } } },
                { commit: 'old', artists: { a: { name: 'Zed (old)' }, b: { name: 'bea' }, d: { name: 'Unused' } } },
            ],
            assets: [
                { snapshots: [{ artists: ['a', 'b'] }, null] },
                { snapshots: [{ artists: ['a', 'c'] }] },
                { snapshots: null },
            ],
        };
        expect(spriteArtists(record)).toEqual({ names: ['bea', 'Zed'], unnamed: 1 });
    });
});

describe('assetRoles', () => {
    it('splits multi-person credits and groups them by role', () => {
        expect(
            assetRoles([
                { assets: [{ contributors: [{ role: 'composer', credit: 'B/A' }] }, { contributors: [] }] },
                { assets: [{ contributors: [{ role: 'composer', credit: 'A, C' }, { role: 'artist', credit: '@x' }] }] },
            ]),
        ).toEqual([
            { role: 'artist', names: ['@x'] },
            { role: 'composer', names: ['A', 'B', 'C'] },
        ]);
    });
});
