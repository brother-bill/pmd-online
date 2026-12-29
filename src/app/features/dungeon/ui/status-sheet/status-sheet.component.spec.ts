import { describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { describeStatus, rosterStatusSubject } from '../../lib/status/describe-status';
import type { StatusReport } from '../../lib/status/describe-status';
import { StatusSheetComponent } from './status-sheet.component';
import type { StatusSheetPart } from './status-sheet.component';
import { enText } from '../../../../../testing/en-pack';

/**
 * The one stats view (owner, 2026-12-03), against the REAL en.json. The two
 * hosts (the Status panel, the team desk) are fenced in their own specs; this
 * is what the sheet itself promises whoever hosts it.
 */

const transStub = {
    instant: (key: string, params?: Record<string, unknown>) =>
        enText(key).replace(/\{\{(\w+)\}\}/g, (_match, name: string) =>
            String(params?.[name] ?? `{{${name}}}`),
        ),
};

function render(report: StatusReport, part: StatusSheetPart = 'full', headingLevel = 3) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [{ provide: TranslationService, useValue: transStub }],
    });
    const fixture = TestBed.createComponent(StatusSheetComponent);
    fixture.componentRef.setInput('report', report);
    fixture.componentRef.setInput('part', part);
    fixture.componentRef.setInput('headingLevel', headingLevel);
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
}

const words = (el: Element | null) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

const DOSED = describeStatus(
    rosterStatusSubject({
        species: 'Bulbasaur',
        dexNo: 1,
        level: 20,
        heldItem: 'power_band',
        statBoosts: { def: 1, maxHp: 4 },
    }),
);

describe('the status sheet', () => {
    it('lists the bag items that help, each with what it does, right under the stats (owner 2026-12-29)', () => {
        const charmander = { species: 'Charmander', dexNo: 4, level: 10 };
        const bag = { rows: ['fiery_heart', 'flame_bangle'].map(itemId => ({ itemId, qty: 1 })), bindings: [] };
        const report = describeStatus(rosterStatusSubject(charmander, bag));
        report.bagItems[1].lent = true;
        const { fixture, el } = render(report);
        try {
            const section = el.querySelector('[data-testid="status-bag-items"]')!;
            expect(words(section.querySelector('[role="heading"]'))).toBe('Items in the bag that help');
            expect([...section.querySelectorAll('li')].map(words)).toEqual([
                'Fiery Heart Attack +5 and Sp. Atk +5',
                "Flame Bangle (in another player's bag) Water damage heals instead.",
            ]);
            // Item text is English in every language, and says so (WCAG 3.1.2).
            expect([...section.querySelectorAll('.row-effect')].map(line => line.getAttribute('lang'))).toEqual([null, 'en']);
            const headings = [...el.querySelectorAll('.block-title')].map(words);
            expect(headings.slice(0, 2)).toEqual(['Stats', 'Items in the bag that help']);
        } finally {
            fixture.destroy();
        }
    });

    it('has no such section when no bag item helps', () => {
        const { fixture, el } = render(DOSED);
        try {
            expect(el.querySelector('[data-testid="status-bag-items"]')).toBeNull();
        } finally {
            fixture.destroy();
        }
    });

    it('says how many vitamins of the most in words, inside each stat one can raise', () => {
        const { fixture, el } = render(DOSED);
        try {
            const def = DOSED.baseStats.find(row => row.stat === 'def')!;
            expect(words(el.querySelector('[data-stat="def"]'))).toBe(
                `Defense ${def.value} Vitamins: 1 of ${def.vitaminMost}`,
            );
            // None drunk: the most it takes all the same. Speed takes none.
            const atk = DOSED.baseStats.find(row => row.stat === 'atk')!;
            expect(words(el.querySelector('[data-stat="atk"]'))).toBe(`Attack ${atk.value} Vitamins: 0 of ${atk.vitaminMost}`);
            expect(words(el.querySelector('[data-stat="speed"]'))).not.toContain('Vitamins');
            expect(words(el.querySelector('[data-testid="status-hp"]'))).toBe(
                `${DOSED.hp} / ${DOSED.maxHp} HP Vitamins: 4 of ${DOSED.maxHpVitaminMost}`,
            );
        } finally {
            fixture.destroy();
        }
    });

    it('draws HP and the five stats as six tiles, each a name and a number (owner 2026-12-23)', () => {
        const { fixture, el } = render(DOSED);
        try {
            const tiles = [...el.querySelectorAll('.stat-tiles > li')];
            expect(tiles.map(tile => words(tile.querySelector('.tile-name')))).toEqual([
                'HP', 'Attack', 'Defense', 'Sp. Atk', 'Sp. Def', 'Speed',
            ]);
            expect(tiles.map(tile => words(tile.querySelector('.tile-value')))).toEqual([
                `${DOSED.hp} / ${DOSED.maxHp}`,
                ...DOSED.baseStats.map(row => String(row.value)),
            ]);
            // Every one a vitamin can raise says how many of the most.
            expect(tiles.map(tile => !!tile.querySelector('.vitamin'))).toEqual([true, true, true, true, true, false]);
        } finally {
            fixture.destroy();
        }
    });

    it.each([
        ['es', '{{hp}} / {{max}} PS', 'PS'],
        ['ja', 'HP {{hp}} / {{max}}', 'HP'],
    ])('keeps the HP sentence in the %s pack\'s own order, cut into name and numbers', (_lang, sentence, name) => {
        const instant = transStub.instant;
        const spy = vi.spyOn(transStub, 'instant').mockImplementation((key, params) =>
            key === 'story.status.hp'
                ? sentence.replace('{{hp}}', String(params!['hp'])).replace('{{max}}', String(params!['max']))
                : instant(key, params),
        );
        const { fixture, el } = render(DOSED);
        try {
            const tile = el.querySelector('[data-testid="status-hp"]')!;
            expect(words(tile)).toBe(
                `${sentence.replace('{{hp}}', String(DOSED.hp)).replace('{{max}}', String(DOSED.maxHp))} Vitamins: 4 of ${DOSED.maxHpVitaminMost}`,
            );
            expect(words(tile.querySelector('.tile-name'))).toBe(name);
        } finally {
            fixture.destroy();
            spy.mockRestore();
        }
    });

    it('shows the card part as the HP line and five stats, with no heading and no modifiers', () => {
        const { fixture, el } = render(DOSED, 'stats');
        try {
            expect(el.querySelectorAll('.stat-cell')).toHaveLength(DOSED.baseStats.length);
            expect(el.querySelector('.stat-tile')).toBeNull();
            expect(el.querySelectorAll('[role="heading"]')).toHaveLength(0);
            expect(words(el)).not.toContain('Power Band');
            expect(el.querySelector('[tabindex]')).toBeNull();
        } finally {
            fixture.destroy();
        }
    });

    it('puts its headings at the level the host asks for, groups one below', () => {
        const { fixture, el } = render(DOSED, 'full', 4);
        try {
            const levels = [...el.querySelectorAll('[role="heading"]')].map(h =>
                h.getAttribute('aria-level'),
            );
            expect(levels[0]).toBe('4');
            expect(levels).toContain('5');
            expect(levels.every(level => level === '4' || level === '5')).toBe(true);
            // Not the dialog's initial focus unless the host says so.
            expect(el.querySelector('[cdkFocusInitial]')).toBeNull();
        } finally {
            fixture.destroy();
        }
    });

    it("lists a roster member's IQ skills, each with its effect, under their own heading", () => {
        // Charmander (group C) at 100 IQ: Brick Tough among others.
        const report = describeStatus(rosterStatusSubject({ species: 'Charmander', dexNo: 4, level: 10, iq: 100 }));
        const { fixture, el } = render(report);
        try {
            const section = el.querySelector('[data-testid="status-iq-skills"]')!;
            expect(words(section.querySelector('[role="heading"]'))).toBe('IQ skills');
            const rows = [...section.querySelectorAll('li.skill')];
            expect(rows.map(row => words(row.querySelector('.row-name')))).toEqual(
                report.iqSkills!.map(skill => skill.name),
            );
            expect(rows.map(row => words(row))).toContain(
                `Brick Tough ${report.iqSkills!.find(s => s.name === 'Brick Tough')!.effect}`,
            );
            // Read-only: nothing in it takes focus.
            expect(section.querySelector('button, [tabindex]')).toBeNull();
        } finally {
            fixture.destroy();
        }
    });

    it('says "(off)" in words inside a switched-off skill\'s own item (owner 2026-12-10)', () => {
        const report = describeStatus(
            rosterStatusSubject({ species: 'Charmander', dexNo: 4, level: 10, iq: 100, iqSkillsOff: ['Brick Tough'] }),
        );
        const { fixture, el } = render(report);
        try {
            const rows = [...el.querySelectorAll('[data-testid="status-iq-skills"] li.skill')];
            const brick = rows.find(row => words(row.querySelector('.row-name')) === 'Brick Tough')!;
            expect(words(brick)).toBe(
                `Brick Tough (off) ${report.iqSkills!.find(s => s.name === 'Brick Tough')!.effect}`,
            );
            // Only that one says it.
            expect(rows.filter(row => row.querySelector('.skill-off'))).toEqual([brick]);
        } finally {
            fixture.destroy();
        }
    });

    it('says where more IQ skills come from at IQ 0', () => {
        const report = describeStatus(rosterStatusSubject({ species: 'Charmander', dexNo: 4, level: 10, iq: 0 }));
        const { fixture, el } = render(report);
        try {
            expect(words(el.querySelector('[data-testid="status-iq-skills"] .rows'))).toContain('Item Gatherer');
            expect(words(el.querySelector('[data-testid="status-iq-skills"] .quiet'))).toContain('Spinda’s Café juice bar');
        } finally {
            fixture.destroy();
        }
    });
});
