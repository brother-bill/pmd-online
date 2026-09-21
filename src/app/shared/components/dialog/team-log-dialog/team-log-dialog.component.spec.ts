import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TeamLogDialogComponent } from './team-log-dialog.component';
import { FeatureGateService } from '../../../../core/services/town/feature-gate.service';
import { TOWN_FEATURES } from '../../../config/town-features';
import type { TownFeatureId } from '../../../config/town-features';
import { HubChatterService } from '../../../../core/services/story/hub-chatter.service';
import type { OverheardLine } from '../../../../core/services/story/hub-chatter.service';
import { TownRecordsService } from '../../../../core/services/town-records/town-records.service';
import { bloomKey, emptyGardenRecord } from '../../../lib/home/garden';
import type { PmdGardenRecord } from '../../../lib/home/garden';

/**
 * The real en.json, so the Charter page also fails when a feature's
 * `.name` / `.hint` / `.open` subtree goes missing.
 */
const EN_JSON = ['public/i18n/en.json', 'apps/pmd-online/public/i18n/en.json']
    .map(p => join(process.cwd(), p))
    .find(existsSync);
const EN = JSON.parse(readFileSync(EN_JSON!, 'utf-8')) as Record<string, unknown>;

function lookup(key: string): string {
    let node: unknown = EN;
    for (const part of key.split('.')) {
        node = (node as Record<string, unknown> | undefined)?.[part];
    }
    if (typeof node !== 'string') throw new Error(`missing en.json key: ${key}`);
    return node;
}

/** ngx-translate stand-in over the real en.json; unknown keys echo back. */
const transStub = {
    instant: (key: string) => {
        try {
            return lookup(key);
        } catch {
            return key;
        }
    },
};

/** Stub FeatureGateService: every feature evaluated to one fixed state. */
function gatesStub(rememberedIds: TownFeatureId[]) {
    const rows = TOWN_FEATURES.map(def => ({
        def,
        remembered: rememberedIds.includes(def.id),
    }));
    return { snapshot: async () => rows };
}

/**
 * Stub TownRecordsService: just the Garden Ledger the page reads (doc 31
 * §2.1, D4). A stub and not the real service because the real one reaches
 * SaveService → RxDB, and this dialog's subject is what it DRAWS from a
 * record, not where the record is kept.
 */
function recordsStub(garden: PmdGardenRecord = emptyGardenRecord()) {
    return { garden: async () => garden };
}

async function render(
    rememberedIds: TownFeatureId[],
    overheard: OverheardLine[] = [],
    garden: PmdGardenRecord = emptyGardenRecord(),
) {
    await TestBed.configureTestingModule({
        imports: [TeamLogDialogComponent],
        providers: [
            { provide: DialogRef, useValue: { close: vi.fn() } },
            { provide: TranslationService, useValue: transStub },
            { provide: FeatureGateService, useValue: gatesStub(rememberedIds) },
            { provide: HubChatterService, useValue: { overheard: signal(overheard) } },
            { provide: TownRecordsService, useValue: recordsStub(garden) },
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(TeamLogDialogComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
}

describe('TeamLogDialogComponent', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('renders every registry feature as a row, from config alone', async () => {
        const { el } = await render([]);
        const rows = el.querySelectorAll('.feature-row');
        expect(rows.length).toBe(TOWN_FEATURES.length);
        for (const feature of TOWN_FEATURES) {
            expect(el.textContent).toContain(lookup(`${feature.keyBase}.name`));
        }
    });

    it('a forgotten feature shows the state as text plus its keeper hint', async () => {
        const { el } = await render([]);
        const first = el.querySelector('.feature-row')!;
        expect(first.textContent).toContain(lookup('story.square.log.state.forgotten'));
        expect(first.textContent).toContain(lookup(`${TOWN_FEATURES[0].keyBase}.hint`));
        expect(first.textContent).not.toContain(
            lookup(`${TOWN_FEATURES[0].keyBase}.open`),
        );
    });

    it('a remembered feature shows Remembered and its standing line', async () => {
        const { el } = await render(['chat']);
        const first = el.querySelector('.feature-row')!;
        expect(first.textContent).toContain(lookup('story.square.log.state.remembered'));
        expect(first.textContent).toContain(lookup('story.square.chat.open'));
        expect(first.textContent).not.toContain(lookup('story.square.chat.hint'));
        // Mixed board: the others still read Forgotten
        expect(el.textContent).toContain(lookup('story.square.log.state.forgotten'));
    });

    it('has a Charter/Garden/Town tablist; the Town tab shows the keyed placeholder', async () => {
        const { fixture, el } = await render([]);
        const tabs = el.querySelectorAll('[role="tablist"] [role="tab"]');
        // Three since D4 added the Garden Ledger (doc 31 §2.1), and Town is
        // the LAST one — asserting the index rather than the label is what
        // makes a re-ordered strip fail here instead of in a player's hands.
        expect(tabs.length).toBe(3);
        expect(el.querySelector('.town-placeholder')).toBeNull();
        (tabs[2] as HTMLButtonElement).click();
        fixture.detectChanges();
        expect(el.querySelector('.town-placeholder')?.textContent).toContain(
            lookup('story.square.log.town.placeholder'),
        );
        expect(el.querySelector('.feature-row')).toBeNull();
    });

    it('the Town tab reprints overheard chatter as text (the a11y copy)', async () => {
        const { fixture, el } = await render([], [
            { speaker: 'shop', speakerName: 'Kecleon (Provisions)', text: "It's eighty." },
            { speaker: 'tmshop', speakerName: 'Kecleon (TMs)', text: 'It is seventy-five.' },
        ]);
        const tabs = el.querySelectorAll('[role="tablist"] [role="tab"]');
        (tabs[2] as HTMLButtonElement).click();
        fixture.detectChanges();
        // The timed bubbles are gone; the words are still readable here.
        expect(el.querySelector('.town-placeholder')).toBeNull();
        const log = el.querySelector('.overheard');
        expect(log?.getAttribute('role')).toBe('log');
        expect(log?.querySelectorAll('li').length).toBe(2);
        expect(log?.textContent).toContain('Kecleon (Provisions)');
        expect(log?.textContent).toContain('It is seventy-five.');
    });

    it('the Garden page lists every species-colour, found and unfound (doc 31 §2.1)', async () => {
        const record: PmdGardenRecord = {
            ...emptyGardenRecord(),
            firstBloom: { [bloomKey('daisy', 'red')]: '2026-09-14' },
        };
        const { fixture, el } = await render([], [], record);
        (el.querySelectorAll('[role="tablist"] [role="tab"]')[1] as HTMLButtonElement).click();
        fixture.detectChanges();

        // Five species headings, and nineteen rows — the whole catalogue,
        // not just what has been grown. A collection page that hid its gaps
        // could not tell a player what is left (the fish record's rule).
        expect(el.querySelectorAll('.garden-species').length).toBe(5);
        expect(el.querySelectorAll('.garden-row').length).toBe(19);

        const found = [...el.querySelectorAll('.garden-row')].filter(row =>
            row.textContent?.includes(lookup('story.home.garden.ledger.found')),
        );
        expect(found.length).toBe(1);
        // State is text plus a glyph, never colour alone (WCAG 1.4.1) —
        // which matters twice over on a page whose rows ARE colours.
        expect(found[0].textContent).toContain(lookup('story.home.garden.colour.red'));
        expect(found[0].textContent).toContain('2026-09-14');

        // The four hybrids are marked as rare, and none of them is found.
        const rare = [...el.querySelectorAll('.garden-hybrid')];
        expect(rare.length).toBe(4);
        // Nothing is a full set yet, so no species wears the completion mark.
        expect(el.querySelector('.garden-complete')).toBeNull();
    });

    it('marks a species complete only when every one of its colours is grown', async () => {
        // Hibiscus is the three-colour species and has no hybrid — the short
        // set, and the one a spec can finish without breeding to `222`.
        const record: PmdGardenRecord = {
            ...emptyGardenRecord(),
            firstBloom: {
                [bloomKey('hibiscus', 'white')]: '2026-09-12',
                [bloomKey('hibiscus', 'red')]: '2026-09-13',
                [bloomKey('hibiscus', 'orange')]: '2026-09-14',
            },
        };
        const { fixture, el } = await render([], [], record);
        (el.querySelectorAll('[role="tablist"] [role="tab"]')[1] as HTMLButtonElement).click();
        fixture.detectChanges();

        const marks = el.querySelectorAll('.garden-complete');
        expect(marks.length).toBe(1);
        expect(marks[0].textContent).toContain(lookup('story.home.garden.ledger.complete'));
        const heading = [...el.querySelectorAll('.garden-species')].find(h =>
            h.textContent?.includes(lookup('story.home.garden.species.hibiscus')),
        );
        expect(heading?.textContent).toContain('3 / 3');
    });

    it('rows are focusable buttons (keyboard/pad walkable, touch tappable)', async () => {
        const { el } = await render([]);
        const row = el.querySelector('.feature-row');
        expect(row?.tagName).toBe('BUTTON');
    });

    /**
     * Doc 29 §7 predicted this spec would have to be rewritten — "its spec
     * asserts a full row count, which a windowed list deliberately violates".
     * It does not, because this page is not a chooser (§7a's third row) and
     * was not windowed: nothing on a Charter row can be pressed, eight fixed
     * rows cannot overflow, and a 210-character hint cannot be clamped into
     * a uniform row without losing text no page can reach. What IS asserted
     * is the conclusion — no rail, no windowing directive, and no scroller of
     * this dialog's own, so the frame body keeps the scroll.
     */
    it('is not a windowed list: no rail, and the body keeps the scroll', async () => {
        const { el } = await render([]);
        expect(el.querySelector('app-pmd-cursor-rail')).toBeNull();
        // The ONE arrow owner is the shared tab strip's tablist, which owns
        // Left/Right along the tabs. Nothing in the pages below claims the
        // arrows, which is the assertion that matters here.
        expect(el.querySelectorAll('[data-pmd-arrow-owner]')).toHaveLength(1);
        expect(el.querySelector('[data-pmd-arrow-owner]')!.getAttribute('role')).toBe('tablist');
        // Every Charter row is rendered — the whole registry, not a window.
        expect(el.querySelectorAll('.feature-row').length).toBe(TOWN_FEATURES.length);
        const frame = el.querySelector('app-pmd-dialog-frame')!;
        expect(frame.classList.contains('scroll-child')).toBe(false);
        expect(frame.classList.contains('scroll-none')).toBe(false);
    });
});
