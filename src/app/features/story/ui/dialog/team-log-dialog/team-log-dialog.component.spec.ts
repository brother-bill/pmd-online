import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { TeamLogDialogComponent } from './team-log-dialog.component';
import { FeatureGateService } from '../../../../town/services/feature-gate.service';
import { TOWN_FEATURES } from '../../../../../shared/config/town/town-features';
import type { TownFeatureId } from '../../../../../shared/config/town/town-features';
import { HubChatterService } from '../../../services/hub-chatter.service';
import type { OverheardLine } from '../../../services/hub-chatter.service';
import { TownRecordsService } from '../../../../../core/services/town-ledger/town-records.service';
import { bloomKey, emptyGardenRecord } from '../../../../../shared/lib/garden/garden';
import { FLOWER_SPECIES_DEFS } from '../../../../../shared/config/flower-genetics';
import type { PmdGardenRecord } from '../../../../../shared/types/records/garden';
import { enText } from '../../../../../../testing/en-pack';
import { formatLocalDateTime } from '../../../../../shared/lib/time/local-time';
import { StoryDirectorService } from '../../../services/story-director.service';
import type { WaitingStoryRun } from '../../../config/story-runs.config';
import type { StoryJournalRow } from '../../../lib/story-journal';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { SceneLedgerDialogComponent } from '../scene-ledger-dialog/scene-ledger-dialog.component';
import { LAST_RUN_LOG_DIALOG } from '../../../../../core/dialogs/last-run-log.dialog';
import { EMPTY_VOW_LOG, vowLogRows, type VowLog } from '../../../lib/vow-log';
import type { StoryKeyItemsView } from '../../../services/story-director.service';
import { heldKeyItems } from '../../../../../shared/config/story-key-items.config';

/**
 * The real en.json, so the Charter page also fails when a feature's
 * `.name` / `.hint` / `.open` subtree goes missing.
 */

/** ngx-translate stand-in over the real en.json; unknown keys echo back. */
const transStub = {
    instant: (key: string, params?: Record<string, unknown>) => {
        try {
            return enText(key).replace(/\{\{\s*(\w+)\s*\}\}/g, (whole, name: string) =>
                params && name in params ? String(params[name]) : whole);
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

/** The Story page's rows (doc 68 §3.6), as the director would hand them over. */
const JOURNAL: StoryJournalRow[] = [
    { id: 'act1', nameKey: 'story.campaign.act1.name', status: 'complete', done: 8, total: 8 },
    {
        id: 'act2',
        nameKey: 'story.campaign.act2.name',
        status: 'in-progress',
        done: 3,
        total: 20,
        next: { key: 'story.square.log.story.next.boss-again', dungeonId: 'wish-cave' },
    },
    {
        id: 'act3',
        nameKey: 'story.campaign.act3.name',
        status: 'locked',
        done: 0,
        total: 30,
        unlock: { key: 'story.square.log.story.unlock.after', campaignNameKey: 'story.campaign.act2.name' },
    },
];

const dialogOpen = vi.fn();
/** A dialog another feature owns, opened by its key (`DialogService.openDialog`). */
const dialogOpenByKey = vi.fn();

async function render(
    rememberedIds: TownFeatureId[],
    overheard: OverheardLine[] = [],
    garden: PmdGardenRecord = emptyGardenRecord(),
    waiting: WaitingStoryRun[] = [],
    vowLog: VowLog = EMPTY_VOW_LOG,
    keyItems: StoryKeyItemsView = { items: [], names: null },
) {
    dialogOpen.mockReset();
    dialogOpenByKey.mockReset();
    await TestBed.configureTestingModule({
        imports: [TeamLogDialogComponent],
        providers: [
            { provide: DialogRef, useValue: { close: vi.fn() } },
            { provide: TranslationService, useValue: transStub },
            { provide: FeatureGateService, useValue: gatesStub(rememberedIds) },
            { provide: HubChatterService, useValue: { overheard: signal(overheard) } },
            { provide: TownRecordsService, useValue: recordsStub(garden) },
            {
                provide: StoryDirectorService,
                useValue: {
                    journal: async () => JOURNAL,
                    waitingStoryRuns: async () => waiting,
                    vowLog: async () => vowLog,
                    keyItems: async () => keyItems,
                },
            },
            { provide: DialogService, useValue: { open: dialogOpen, openDialog: dialogOpenByKey } },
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
            expect(el.textContent).toContain(enText(`${feature.keyBase}.name`));
        }
    });

    it('a forgotten feature shows the state as text plus its keeper hint', async () => {
        const { el } = await render([]);
        const first = el.querySelector('.feature-row')!;
        expect(first.textContent).toContain(enText('story.square.log.state.forgotten'));
        expect(first.textContent).toContain(enText(`${TOWN_FEATURES[0].keyBase}.hint`));
        expect(first.textContent).not.toContain(
            enText(`${TOWN_FEATURES[0].keyBase}.open`),
        );
    });

    it('a remembered feature shows Remembered and its standing line', async () => {
        const { el } = await render(['chat']);
        const first = el.querySelector('.feature-row')!;
        expect(first.textContent).toContain(enText('story.square.log.state.remembered'));
        expect(first.textContent).toContain(enText('story.square.chat.open'));
        expect(first.textContent).not.toContain(enText('story.square.chat.hint'));
        // Mixed board: the others still read Forgotten
        expect(el.textContent).toContain(enText('story.square.log.state.forgotten'));
    });

    it('has a Charter/Garden/Town/Story/Key items tablist; the Town tab shows the keyed placeholder', async () => {
        const { fixture, el } = await render([]);
        const tabs = el.querySelectorAll('[role="tablist"] [role="tab"]');
        // Three since D4 added the Garden Ledger (doc 31 §2.1), four since
        // the Story page (doc 68 §3.6) joined LAST, so Town stays third:
        // asserting the index rather than the label is what makes a
        // re-ordered strip fail here instead of in a player's hands. Five
        // since the Key items page (doc 71 §15 items 6, 15) joined after it.
        expect(tabs.length).toBe(5);
        expect(tabs[3].textContent).toContain(enText('story.square.log.tab.story'));
        expect(tabs[4].textContent).toContain(enText('story.square.log.tab.keys'));
        expect(el.querySelector('.town-placeholder')).toBeNull();
        (tabs[2] as HTMLButtonElement).click();
        fixture.detectChanges();
        expect(el.querySelector('.town-placeholder')?.textContent).toContain(
            enText('story.square.log.town.placeholder'),
        );
        expect(el.querySelector('.feature-row')).toBeNull();
    });

    it('the Story tab lists each campaign with its state as text, and progress while in it', async () => {
        const { fixture, el } = await render([]);
        (el.querySelectorAll('[role="tablist"] [role="tab"]')[3] as HTMLButtonElement).click();
        fixture.detectChanges();
        const rows = el.querySelectorAll('.feature-row');
        expect(rows.length).toBe(JOURNAL.length);
        expect(rows[0].textContent).toContain(enText('story.campaign.act1.name'));
        expect(rows[0].textContent).toContain(enText('story.square.log.story.state.complete'));
        expect(rows[1].textContent).toContain(enText('story.square.log.story.state.in-progress'));
        // The stub fills `{{name}}` params, so the progress line reads as the player sees it.
        expect(rows[1].querySelector('.feature-keeper')?.textContent)
            .toMatch(new RegExp(enText('story.square.log.story.progress').replace(/\{\{\w+\}\}/g, '\\d+')));
        expect(rows[0].querySelector('.feature-keeper')).toBeNull();
    });

    it('a scene its clock holds says when it opens, in the player’s own time', async () => {
        const opensAt = new Date('2026-12-26T00:00:00Z');
        const held: StoryJournalRow = { ...JOURNAL[1], next: { key: 'story.square.log.story.next.dusk', opensAt } };
        const before = JOURNAL[1];
        JOURNAL[1] = held;
        try {
            const { fixture, el } = await render([]);
            (el.querySelectorAll('[role="tablist"] [role="tab"]')[3] as HTMLButtonElement).click();
            fixture.detectChanges();
            const next = el.querySelector('[data-team-log-next]')?.textContent ?? '';
            expect(next).toContain(formatLocalDateTime(opensAt));
            expect(next).not.toContain('{{');
        } finally {
            JOURNAL[1] = before;
        }
    });

    it('the Story tab says where the next scene waits, and what opens a locked act (dec7)', async () => {
        const { fixture, el } = await render([]);
        (el.querySelectorAll('[role="tablist"] [role="tab"]')[3] as HTMLButtonElement).click();
        fixture.detectChanges();
        const rows = el.querySelectorAll('.feature-row');
        // The dungeon's name and the act's name are resolved in the line.
        const next = rows[1].querySelector('[data-team-log-next]')?.textContent ?? '';
        expect(next).toContain(enText('dungeon.name.wish-cave'));
        expect(next).not.toContain('{{');
        expect(rows[1].querySelector('[data-team-log-unlock]')).toBeNull();
        const unlock = rows[2].querySelector('[data-team-log-unlock]')?.textContent ?? '';
        expect(unlock).toContain(enText('story.campaign.act2.name'));
        expect(unlock).not.toContain('{{');
        expect(rows[2].textContent).toContain(enText('story.square.log.story.state.locked'));
        expect(rows[0].querySelector('[data-team-log-next], [data-team-log-unlock]')).toBeNull();
    });

    describe('In your own words (doc 68 §3.4, doc 70 §14 item 13, doc 71 §15 item 12)', () => {
        async function storyTab(vowLog: VowLog) {
            const rendered = await render([], [], emptyGardenRecord(), [], vowLog);
            (rendered.el.querySelectorAll('[role="tablist"] [role="tab"]')[3] as HTMLButtonElement).click();
            rendered.fixture.detectChanges();
            return rendered;
        }

        it('lists each answered vow and what was kept, under its heading, in the answer\'s own words', async () => {
            const rows = vowLogRows({
                choices: { 'vow-1': 'later', 'vow-2': 'look', 'vow-3': 'thanks' },
                beats: new Set(['act4.unbinding']),
            });
            const { el } = await storyTab({ rows, partner: 'Cyndaquil' });
            const heading = el.querySelector('h3[data-team-log-vows]');
            expect(heading?.textContent?.trim()).toBe(enText('story.square.log.story.vows.heading'));
            // After the campaign rows and the "more" hint: the page's last section.
            const hints = [...el.querySelectorAll('.town-hint')];
            const more = hints.find(hint => hint.textContent?.includes(enText('story.square.log.story.more')));
            expect(more!.compareDocumentPosition(heading!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
            const vowRows = [...el.querySelectorAll('[data-team-log-vow]')];
            expect(vowRows.map(row => row.getAttribute('data-team-log-vow'))).toEqual(['vow-1', 'vow-2', 'kept', 'vow-3']);
            const read = vowRows.map(row => [
                row.querySelector('.feature-name')?.textContent?.trim(),
                row.querySelector('.vow-answer')?.textContent?.trim(),
            ]);
            expect(read).toEqual([
                [enText('story.square.log.story.vows.lake'), 'Ask me again at the end.'],
                // Vow 2's "look" names the Partner.
                [enText('story.square.log.story.vows.wells'), '(Look at Cyndaquil.)'],
                [enText('story.square.log.story.vows.kept'), 'Keep it.'],
                [enText('story.square.log.story.vows.left'), 'Thank you for wishing.'],
            ]);
            // Read-only, like the journal's rows: a stop for the roving walk, no action.
            for (const row of vowRows) expect(row.tagName).toBe('BUTTON');
            expect(el.textContent).not.toContain('{{');
        });

        it('shows only the vows answered so far', async () => {
            const { el } = await storyTab({ rows: vowLogRows({ choices: { 'vow-1': 'yes' }, beats: new Set() }), partner: 'Pikachu' });
            const vowRows = [...el.querySelectorAll('[data-team-log-vow]')];
            expect(vowRows.map(row => row.getAttribute('data-team-log-vow'))).toEqual(['vow-1']);
            expect(vowRows[0]!.textContent).toContain('Yes.');
        });

        it('is absent before the first vow', async () => {
            const { el } = await storyTab(EMPTY_VOW_LOG);
            expect(el.querySelector('[data-team-log-vows]')).toBeNull();
            expect(el.querySelector('[data-team-log-vow]')).toBeNull();
            expect(el.textContent).not.toContain(enText('story.square.log.story.vows.heading'));
        });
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

    it('reprints a line as plain text, the story box\'s markup tags taken out (#5072 R32)', async () => {
        const { fixture, el } = await render([], [
            { speaker: 'shop', speakerName: 'Kecleon (Provisions)', text: 'The [key]Old Well[/key] is open.' },
        ]);
        const tabs = el.querySelectorAll('[role="tablist"] [role="tab"]');
        (tabs[2] as HTMLButtonElement).click();
        fixture.detectChanges();
        const text = el.querySelector('.overheard-text')?.textContent;
        expect(text).toBe('The Old Well is open.');
    });

    it('the Garden page lists every species-colour, found and unfound (doc 31 §2.1)', async () => {
        const record: PmdGardenRecord = {
            ...emptyGardenRecord(),
            firstBloom: { [bloomKey('daisy', 'red')]: '2026-09-14' },
        };
        const { fixture, el } = await render([], [], record);
        (el.querySelectorAll('[role="tablist"] [role="tab"]')[1] as HTMLButtonElement).click();
        fixture.detectChanges();

        // A heading a species and a row a species-colour (the art
        // order's twelve new breeds since 2026-11-18) — the whole catalogue,
        // not just what has been grown. A collection page that hid its gaps
        // could not tell a player what is left (the fish record's rule).
        // The Gracidea is retired, and this save never grew one.
        const species = Object.values(FLOWER_SPECIES_DEFS).filter(def => !def.retired);
        expect(el.querySelectorAll('.garden-species').length).toBe(species.length);
        expect(el.querySelectorAll('.garden-row app-flower-picture').length).toBe(el.querySelectorAll('.garden-row').length);
        expect(el.querySelectorAll('.garden-row').length).toBe(species.reduce((sum, def) => sum + def.colours.length, 0));

        const found = [...el.querySelectorAll('.garden-row')].filter(row =>
            row.textContent?.includes(enText('story.home.garden.ledger.found')),
        );
        expect(found.length).toBe(1);
        // State is text plus a glyph, never colour alone (WCAG 1.4.1) —
        // which matters twice over on a page whose rows ARE colours.
        expect(found[0].textContent).toContain(enText('story.home.garden.colour.red'));
        expect(found[0].textContent).toContain('2026-09-14');

        // Every hybrid is marked as rare (one a species that has one), and
        // none of them is found.
        const rare = [...el.querySelectorAll('.garden-hybrid')];
        expect(rare.length).toBe(species.reduce((sum, def) => sum + def.hybrids.length, 0));
        // Nothing is a full set yet, so no species wears the completion mark.
        expect(el.querySelector('.garden-complete')).toBeNull();
    });

    it('marks a radiant species in words, and lists the seed bags (v2)', async () => {
        const record: PmdGardenRecord = {
            ...emptyGardenRecord(),
            radiant: { daisy: '2026-11-18' },
            seedBags: [{ species: 'rose', genes: '101' }, { species: 'daisy', genes: '222+' }],
        };
        const { fixture, el } = await render([], [], record);
        (el.querySelectorAll('[role="tablist"] [role="tab"]')[1] as HTMLButtonElement).click();
        fixture.detectChanges();

        const headings = [...el.querySelectorAll('.garden-species')];
        const radiant = headings.filter(heading => heading.querySelector('.garden-radiant'));
        expect(radiant).toHaveLength(1);
        expect(radiant[0].textContent).toContain(enText('story.home.garden.species.daisy'));
        expect(radiant[0].textContent).toContain(enText('story.home.garden.radiant'));

        expect(el.querySelector('.garden-bags')?.textContent).toContain(enText('story.home.garden.ledger.seed-bags'));
        const bags = [...el.querySelectorAll('.garden-bag-row')];
        expect(bags).toHaveLength(2);
        expect(bags[0].textContent).toContain(enText('story.home.garden.species.rose'));
        expect(bags[0].textContent).toContain(enText('story.home.garden.colour.pink'));
        expect(bags[0].querySelector('.garden-radiant')).toBeNull();
        expect(bags[1].textContent).toContain(enText('story.home.garden.radiant'));
    });

    it('says there are no seed bags when there are none', async () => {
        const { fixture, el } = await render([], [], emptyGardenRecord());
        (el.querySelectorAll('[role="tablist"] [role="tab"]')[1] as HTMLButtonElement).click();
        fixture.detectChanges();
        expect(el.querySelectorAll('.garden-bag-row')).toHaveLength(0);
        expect(el.textContent).toContain(enText('story.home.garden.ledger.seed-bags-empty'));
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
        expect(marks[0].textContent).toContain(enText('story.home.garden.ledger.complete'));
        const heading = [...el.querySelectorAll('.garden-species')].find(h =>
            h.textContent?.includes(enText('story.home.garden.species.hibiscus')),
        );
        expect(heading?.textContent).toContain('3 / 3');
    });

    it('the Story page opens the scene ledger (R86) from a lib button', async () => {
        const { fixture, el } = await render([]);
        expect(el.querySelector('[data-testid="team-log-scenes"]')).toBeNull();
        (el.querySelectorAll('[role="tablist"] [role="tab"]')[3] as HTMLButtonElement).click();
        fixture.detectChanges();
        const open = el.querySelector<HTMLButtonElement>('[data-testid="team-log-scenes"]')!;
        expect(open.tagName).toBe('BUTTON');
        expect(open.hasAttribute('libgamebtn')).toBe(true);
        expect(open.textContent?.trim()).toBe(enText('story.ledger.open'));
        open.click();
        expect(dialogOpen).toHaveBeenCalledWith(SceneLedgerDialogComponent);
    });

    it('opens the last expedition\'s log over itself from a footer lib button, on every page (owner 2026-12-06)', async () => {
        const { fixture, el } = await render([]);
        const tabs = [...el.querySelectorAll<HTMLButtonElement>('[role="tablist"] [role="tab"]')];
        expect(tabs).toHaveLength(5);
        for (const tab of tabs) {
            tab.click();
            fixture.detectChanges();
            const open = el.querySelectorAll<HTMLButtonElement>('[data-testid="team-log-last-run"]');
            expect(open).toHaveLength(1);
            // In the frame's footer, under whichever page is up, not inside one.
            expect(open[0].closest('.frame-foot')).not.toBeNull();
            expect(open[0].closest('[role="tabpanel"]')).toBeNull();
        }
        const open = el.querySelector<HTMLButtonElement>('[data-testid="team-log-last-run"]')!;
        expect(open.tagName).toBe('BUTTON');
        expect(open.type).toBe('button');
        expect(open.hasAttribute('libgamebtn')).toBe(true);
        expect(open.disabled).toBe(false);
        expect(open.textContent?.trim()).toBe(enText('story.dungeon.lastLog.open'));
        open.click();
        expect(dialogOpenByKey).toHaveBeenCalledExactlyOnceWith(LAST_RUN_LOG_DIALOG);
        // Over this dialog: nothing closes the Team Log on the way.
        expect(TestBed.inject(DialogRef).close).not.toHaveBeenCalled();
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

    it('the Story tab names a story run left for later as waiting, and where to start it (R74)', async () => {
        const { fixture, el } = await render([], [], emptyGardenRecord(), [{ runId: 'rascal-chase', campaignId: 'act2' }]);
        (el.querySelectorAll('[role="tablist"] [role="tab"]')[3] as HTMLButtonElement).click();
        fixture.detectChanges();
        const rows = el.querySelectorAll('.feature-row');
        // Above the campaigns.
        expect(rows.length).toBe(JOURNAL.length + 1);
        const waiting = rows[0];
        expect(waiting.hasAttribute('data-team-log-waiting')).toBe(true);
        expect(waiting.textContent).toContain('The Back Lanes');
        expect(waiting.textContent).toContain(enText('story.square.log.story.state.waiting'));
        expect(waiting.textContent).toContain("Team Rascal's trail is still warm.");
        expect(waiting.textContent).toContain(enText('story.square.log.story.waiting.where'));
    });

    it('with nothing left for later, the Story tab lists the campaigns alone', async () => {
        const { fixture, el } = await render([]);
        (el.querySelectorAll('[role="tablist"] [role="tab"]')[3] as HTMLButtonElement).click();
        fixture.detectChanges();
        expect(el.querySelector('[data-team-log-waiting]')).toBeNull();
    });

    describe('the Key items page (doc 71 §15 items 6, 15; §21 item 6)', () => {
        const NAMES = { player: 'Pip', partner: 'Ember' };
        const openKeys = (fixture: { detectChanges(): void }, el: HTMLElement) => {
            (el.querySelectorAll('[role="tablist"] [role="tab"]')[4] as HTMLButtonElement).click();
            fixture.detectChanges();
        };

        it('says the team carries nothing yet, and lists no row, before any item is given', async () => {
            const { fixture, el } = await render([]);
            openKeys(fixture, el);
            expect(el.querySelector('.town-placeholder')?.textContent).toContain(
                enText('story.square.log.keys.placeholder'),
            );
            expect(el.querySelector('[data-team-log-key-item]')).toBeNull();
        });

        it('lists each item given as a read-only lib row in a list, held or passed on, as text', async () => {
            const items = heldKeyItems(
                new Set(['act4.okidogi', 'act4.munkidori', 'act4.fezandipiti', 'act4.ogerpon', 'act4.enamorus', 'act4.farewell']),
            );
            const { fixture, el } = await render([], [], emptyGardenRecord(), [], EMPTY_VOW_LOG, { items, names: NAMES });
            openKeys(fixture, el);
            expect(el.querySelector('.town-hint')?.textContent).toContain(enText('story.square.log.keys.hint'));
            const rows = [...el.querySelectorAll<HTMLButtonElement>('[data-team-log-key-item]')];
            expect(rows.map(row => row.querySelector('.feature-name')?.textContent?.trim())).toEqual([
                'Cornerstone Mask',
                'Wellspring Mask',
                'Hearthflame Mask',
                "Enamorus's Ribbon",
                "Ember's Bell",
            ]);
            for (const row of rows) {
                expect(row.tagName).toBe('BUTTON');
                expect(row.hasAttribute('libgamebtn')).toBe(true);
                expect(row.closest('ul')?.getAttribute('role')).toBe('list');
                expect(row.parentElement?.tagName).toBe('LI');
            }
            // The masks went back at Ogerpon's beat: passed on, with the line.
            expect(rows[0].textContent).toContain(enText('story.square.log.keys.state.passed-on'));
            expect(rows[0].textContent).toContain('Returned to Ogerpon.');
            // The ribbon before the festival: the Partner carries it.
            expect(rows[3].textContent).toContain(enText('story.square.log.keys.state.held'));
            expect(rows[3].textContent).toContain('Carried by Ember');
            // The Partner's bell: the hero carries it, its line names the Partner.
            expect(rows[4].textContent).toContain('Carried by Pip');
            expect(rows[4].querySelector('.feature-line')?.textContent).toContain('Ember held it');
        });

        it('ties the ribbon to the Partner\'s lantern after the festival', async () => {
            const items = heldKeyItems(new Set(['act4.enamorus', 'act4.festival']));
            const { fixture, el } = await render([], [], emptyGardenRecord(), [], EMPTY_VOW_LOG, { items, names: NAMES });
            openKeys(fixture, el);
            const row = el.querySelector('[data-team-log-key-item]')!;
            expect(row.textContent).toContain("Tied to Ember's lantern, loosely.");
            expect(row.textContent).not.toContain('Carried by');
        });
    });
});
