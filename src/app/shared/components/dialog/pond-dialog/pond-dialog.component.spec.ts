import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DeferBlockBehavior, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';

import { PondDialogComponent } from './pond-dialog.component';
import {
    FishingService,
    type FishingHeldItem,
    type FishingReel,
    type FishingUiPhase,
} from '../../../../core/services/fishing/fishing.service';
import { TownRecordsService } from '../../../../core/services/town-records/town-records.service';
import { BALANCE } from '../../../config/balance.config';
import { FISHING_RODS } from '../../../config/fishing.config';
import { emptyFishingRecord } from '../../../lib/fishing/fishing-records';
import { LAKESIDE_AVAILABLE } from '../../../../features/fishing-3d/lakeside-capability';

/**
 * Playtest 2026-09-12, the owner's own session: "how does one fish?".
 *
 * The pond dialog used to open on a tab holding one line of flavour, a rod
 * name, two accessibility toggles and a Cast button — the cast→strike→reel
 * loop was only ever described inside the overlay you reach BY casting, and
 * the ticket counter at the top was a number with no story attached. So
 * these are legibility tests, not behaviour tests: they render the real
 * component against the REAL en.json and assert that a player standing at
 * the pond can read what this is, what to do now, and what opens later.
 *
 * Rendering against en.json is the point — a spec with a stub dictionary
 * would pass with the copy deleted.
 */

const EN_JSON = ['public/i18n/en.json', 'apps/pmd-online/public/i18n/en.json']
    .map(path => join(process.cwd(), path))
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

/** ngx-translate stand-in over the real en.json, with `{{x}}` params. */
const transStub = {
    instant: (key: string, params?: Record<string, unknown>) => {
        let value: string;
        try {
            value = lookup(key);
        } catch {
            return key;
        }
        return value.replace(/\{\{(\w+)\}\}/g, (_m, name: string) =>
            String(params?.[name] ?? `{{${name}}}`),
        );
    },
};

/** What the stubbed pond says Whiscash is holding — empty unless a test sets it. */
let held: FishingHeldItem[] = [];

const fishingStub = {
    patientFishing: signal(false),
    simpleReel: signal(false),
    phase: signal<FishingUiPhase>('idle'),
    reel: signal<FishingReel>('2d'),
    loadSettings: async () => undefined,
    contestSpeciesToday: () => null,
    gateContext: async () => ({
        pondUnlocked: true,
        rankTier: 1,
        totalCatches: 0,
        hasLinesBeat: false,
    }),
    start: async () => undefined,
    buyPrize: async () => 'refused' as const,
    heldForYou: async (): Promise<FishingHeldItem[]> => held,
    setPatientFishing: async () => undefined,
    setSimpleReel: async () => undefined,
};

const recordsStub = {
    getFishing: async () => emptyFishingRecord(),
};

async function render(opts: { lakeAvailable?: boolean } = {}) {
    await TestBed.configureTestingModule({
        imports: [PondDialogComponent],
        // Manual: the Lakeside view's chunk is three.js and a WebGL canvas,
        // neither of which this dialog's spec is about — the view has its own.
        deferBlockBehavior: DeferBlockBehavior.Manual,
        providers: [
            { provide: DialogRef, useValue: { close: vi.fn() } },
            { provide: TranslationService, useValue: transStub },
            { provide: FishingService, useValue: fishingStub },
            { provide: TownRecordsService, useValue: recordsStub },
            ...(opts.lakeAvailable === undefined
                ? []
                : [{ provide: LAKESIDE_AVAILABLE, useValue: () => opts.lakeAvailable }]),
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(PondDialogComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const openTab = (label: string) => {
        const tab = [...el.querySelectorAll<HTMLButtonElement>('button.tab')].find(button =>
            button.textContent?.trim().includes(label),
        );
        expect(tab, `no tab reading "${label}"`).toBeTruthy();
        tab!.click();
        fixture.detectChanges();
    };
    return { fixture, el, openTab };
}

describe('Whiscash Pond dialog — "how does one fish?"', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        held = [];
        fishingStub.reel.set('2d');
        fishingStub.phase.set('idle');
    });

    it('names what Whiscash is holding for you, and says nothing when he holds nothing', async () => {
        // Owner 2026-09-23: "the catch message plays, the item is nowhere".
        // An owed catch is somewhere — here, in words, on every tab.
        const quiet = await render();
        expect(quiet.el.querySelector<HTMLElement>('.held')!.hidden).toBe(true);
        TestBed.resetTestingModule();

        held = [
            { itemId: 'driftwood_table', qty: 1, name: 'Driftwood Table' },
            { itemId: 'oran_berry', qty: 2, name: 'Oran Berry' },
        ];
        const { el } = await render();
        const line = el.querySelector<HTMLElement>('.held')!;
        expect(line.hidden).toBe(false);
        expect(line.textContent?.trim()).toBe(
            lookup('story.fishing.ui.held').replace('{{items}}', 'Driftwood Table, Oran Berry ×2'),
        );
    });

    it('spells the whole cast → strike → reel → land loop out on the Fish tab', async () => {
        const { el } = await render();
        expect(el.textContent).toContain(lookup('story.fishing.ui.how.title'));
        const steps = [...el.querySelectorAll('.steps li')].map(li => li.textContent?.trim());
        expect(steps).toEqual([
            lookup('story.fishing.ui.how.1'),
            lookup('story.fishing.ui.how.2'),
            lookup('story.fishing.ui.how.3'),
            lookup('story.fishing.ui.how.4'),
        ]);
    });

    it('the loop is readable BEFORE casting — it sits above the Cast button', async () => {
        const { el } = await render();
        const cast = [...el.querySelectorAll<HTMLButtonElement>('button')].find(button =>
            button.textContent?.trim().includes(lookup('story.fishing.ui.cast')),
        );
        expect(cast, 'no Cast button').toBeTruthy();
        const steps = el.querySelector('.steps');
        expect(steps).not.toBeNull();
        // DOCUMENT_POSITION_FOLLOWING: the button comes after the steps.
        expect(steps!.compareDocumentPosition(cast!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('says where tickets come from, using the live BALANCE numbers', async () => {
        const { el } = await render();
        const help = lookup('story.fishing.ui.ticketsHelp')
            .replace('{{perCatch}}', String(BALANCE.fishTicketsPerCatch))
            .replace('{{cap}}', String(BALANCE.fishTicketCapPerDay))
            .replace('{{bonus}}', String(BALANCE.fishContestBonus));
        expect(el.textContent).toContain(help);
        // The copy must not hard-code the economy it is describing.
        expect(lookup('story.fishing.ui.ticketsHelp')).toContain('{{cap}}');
    });

    it('the Rods tab says what each rod DOES as well as what opens it', async () => {
        const { el, openTab } = await render();
        openTab(lookup('story.fishing.ui.tab.rods'));
        expect(el.textContent).toContain(lookup('story.fishing.ui.rodsHelp'));
        expect(el.textContent).toContain(lookup('story.fishing.ui.prizesHelp'));
        for (const rod of FISHING_RODS) {
            expect(el.textContent).toContain(lookup(rod.nameKey));
            expect(el.textContent, `${rod.id} has no description on screen`).toContain(
                lookup(rod.descKey),
            );
        }
        // `old` is the only rod a fresh pond opens; the other two must show
        // the requirement rather than nothing at all.
        expect(el.textContent).toContain(lookup('story.fishing.rod.good.gate'));
        expect(el.textContent).toContain(lookup('story.fishing.rod.super.gate'));
    });

    /**
     * Owner 2026-09-23 (WCAG 2.1.1): with no tickets, every prize button was
     * `disabled`, the rods are plain rows, and so NOTHING in Rods & Prizes
     * could take focus — the list below the fold was out of reach for the
     * keyboard and the pad. The panel is now the frame's scroll region, and
     * a prize you cannot afford yet is still a stop you can land on and read.
     */
    describe('Rods & Prizes with no tickets is reachable without a mouse', () => {
        it('the tab panel is the dialog scroll region, and stays a tabpanel', async () => {
            const { el, openTab } = await render();
            openTab(lookup('story.fishing.ui.tab.rods'));
            const panel = el.querySelector<HTMLElement>('.tab-panel')!;
            expect(panel.hasAttribute('data-pmd-scroll-region')).toBe(true);
            expect(panel.getAttribute('role')).toBe('tabpanel');
            expect(panel.hasAttribute('aria-labelledby')).toBe(true);
        });

        it('an unaffordable prize is aria-disabled, not disabled — still a stop', async () => {
            const { el, openTab } = await render();
            openTab(lookup('story.fishing.ui.tab.rods'));
            const prizes = [...el.querySelectorAll<HTMLButtonElement>('.tab-panel button')];
            expect(prizes.length).toBeGreaterThan(0);
            for (const prize of prizes) {
                expect(prize.disabled).toBe(false);
                expect(prize.getAttribute('aria-disabled')).toBe('true');
                // What DialogService's walk selects: a disabled button is not.
                expect(prize.matches('button:not([disabled])')).toBe(true);
            }
        });

        it('pressing one says why, and spends nothing', async () => {
            const buy = vi.spyOn(fishingStub, 'buyPrize');
            const { fixture, el, openTab } = await render();
            openTab(lookup('story.fishing.ui.tab.rods'));
            el.querySelector<HTMLButtonElement>('.tab-panel button')!.click();
            await fixture.whenStable();
            fixture.detectChanges();
            expect(buy).not.toHaveBeenCalled();
            expect(el.querySelector('.notice')?.textContent?.trim()).toBe(
                lookup('story.fishing.ui.cannotAfford'),
            );
            buy.mockRestore();
        });
    });

    /**
     * Doc 44 F3D-1 (D1): Lakeside 3D is a tab beside the 2D pond, offered
     * only where the device can draw it, and its view is a deferred chunk.
     */
    describe('the Lakeside 3D tab', () => {
        const lakeTab = (el: HTMLElement) =>
            [...el.querySelectorAll<HTMLButtonElement>('button.tab')].find(button =>
                button.textContent?.trim().includes(lookup('story.fishing.ui.tab.lake')),
            );

        it('is not offered on a device that fails the gate (jsdom has no WebGL2)', async () => {
            const { el } = await render();
            expect(lakeTab(el)).toBeUndefined();
        });

        it('is a named tab after the 2D ones, and the 2D pond stays the default', async () => {
            const { el } = await render({ lakeAvailable: true });
            const tab = lakeTab(el);
            expect(tab, 'no Lakeside tab').toBeTruthy();
            expect(tab!.getAttribute('role')).toBe('tab');
            expect(tab!.disabled).toBe(false);
            expect(tab!.textContent?.trim()).toContain(lookup('story.fishing.ui.tab.lake'));
            const tabs = [...el.querySelectorAll<HTMLButtonElement>('button.tab')];
            expect(tabs.at(-1)).toBe(tab);
            expect(tabs[0].getAttribute('aria-selected')).toBe('true');
        });

        it('opens a deferred view — nothing of the lake loads until the tab does', async () => {
            const { fixture, el, openTab } = await render({ lakeAvailable: true });
            expect(await fixture.getDeferBlocks()).toHaveLength(0);
            openTab(lookup('story.fishing.ui.tab.lake'));
            expect(await fixture.getDeferBlocks()).toHaveLength(1);
            expect(el.querySelector('app-lakeside-view')).toBeNull();
            const panel = el.querySelector<HTMLElement>('.tab-panel')!;
            expect(panel.getAttribute('role')).toBe('tabpanel');
            expect(panel.classList.contains('lake')).toBe(true);
        });

        /** Doc 44 §1.1 (F3D-5): no switching views mid-cast — the reels test different skills. */
        it('holds the lake tab while its line is out, says why, and lets go once the cast is over', async () => {
            const { fixture, el, openTab } = await render({ lakeAvailable: true });
            openTab(lookup('story.fishing.ui.tab.lake'));
            fishingStub.reel.set('3d');
            fishingStub.phase.set('wrangle');
            openTab(lookup('story.fishing.ui.tab.fish'));
            fixture.detectChanges();
            expect(lakeTab(el)!.getAttribute('aria-selected')).toBe('true');
            expect(el.querySelector('.notice')?.textContent).toContain(lookup('story.fishing.ui.lake.lineOut'));

            fishingStub.phase.set('landed');
            openTab(lookup('story.fishing.ui.tab.fish'));
            fixture.detectChanges();
            expect(lakeTab(el)!.getAttribute('aria-selected')).toBe('false');
        });
    });
});
