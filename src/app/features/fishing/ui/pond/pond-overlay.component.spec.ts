import { DeferBlockBehavior, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest';

import { PondOverlayComponent } from './pond-overlay.component';
import {
    FishingService,
    type FishingHeldItem,
    type FishingUiPhase,
} from '../../services/fishing.service';
import { PondOverlayService } from '../../services/pond-overlay.service';
import { DialogService, type DialogInputClaim } from '../../../../core/services/dialog/dialog.service';
import { TownRecordsService } from '../../../../core/services/town-ledger/town-records.service';
import { FISHING_RODS } from '../../../../shared/config/fishing/fishing.config';
import { CHAT_SAID_ID } from '../../../../shared/components/overlays/hud-dock/hud-dock.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { emptyFishingRecord } from '../../../../shared/lib/fishing-records/fishing-records';
import { LAKESIDE_AVAILABLE } from '../../view-3d/lakeside-capability';
import { enText } from '../../../../../testing/en-pack';

/**
 * Whiscash Pond in full view (owner playtest 2026-09-27): the lake covers the
 * screen, and Log and Rods & Prizes are buttons that open panels over it at
 * any time. These pin the surface — its name, its modal gate and input
 * claims, its panels and Escape — and the panels' copy against the real
 * en.json. The lake inside it has its own spec.
 *
 * Rendering against en.json is the point — a spec with a stub dictionary
 * would pass with the copy deleted.
 */

/** ngx-translate stand-in over the real en.json, with `{{x}}` params. */
const transStub = {
    instant: (key: string, params?: Record<string, unknown>) => {
        let value: string;
        try {
            value = enText(key);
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
    phase: signal<FishingUiPhase>('idle'),
    gameDay: signal('2026-12-06'),
    gateContext: async () => ({
        pondUnlocked: true,
        rankTier: 1,
        totalCatches: 0,
        hasLinesBeat: false,
    }),
    settled: async () => undefined,
    end: vi.fn(),
    leave: vi.fn(async () => undefined),
    buyPrize: vi.fn(async () => 'refused' as const),
    heldForYou: async (): Promise<FishingHeldItem[]> => held,
};

const recordsStub = {
    getFishing: vi.fn(async () => emptyFishingRecord()),
};

function fakeDialogs() {
    const claims: DialogInputClaim[] = [];
    const releases = { modal: vi.fn(), claims: [] as ReturnType<typeof vi.fn>[] };
    return {
        claims,
        releases,
        service: {
            holdModal: vi.fn(() => releases.modal),
            claimInput: vi.fn((claim: DialogInputClaim) => {
                claims.push(claim);
                const release = vi.fn(() => {
                    const index = claims.indexOf(claim);
                    if (index >= 0) claims.splice(index, 1);
                });
                releases.claims.push(release);
                return release;
            }),
            drivesInput: () => false,
        },
    };
}

let dialogs = fakeDialogs();

async function render(opts: { lakeAvailable?: boolean } = {}) {
    dialogs = fakeDialogs();
    await TestBed.configureTestingModule({
        imports: [PondOverlayComponent],
        // Manual: the lake is three.js and a WebGL canvas, neither of which
        // this surface's spec is about — the view has its own. (Its MODULE
        // still loads: see the beforeAll below.)
        deferBlockBehavior: DeferBlockBehavior.Manual,
        providers: [
            { provide: TranslationService, useValue: transStub },
            { provide: FishingService, useValue: fishingStub },
            { provide: TownRecordsService, useValue: recordsStub },
            { provide: DialogService, useValue: dialogs.service },
            ...(opts.lakeAvailable === undefined
                ? []
                : [{ provide: LAKESIDE_AVAILABLE, useValue: () => opts.lakeAvailable }]),
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(PondOverlayComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const button = (label: string) => {
        const found = [...el.querySelectorAll<HTMLButtonElement>('.bar button')].find(
            candidate => candidate.textContent?.trim() === label,
        );
        expect(found, `no button reading "${label}"`).toBeTruthy();
        return found!;
    };
    const openPanel = (label: string) => {
        button(label).click();
        fixture.detectChanges();
    };
    const panel = (id: 'log' | 'rods') => el.querySelector<HTMLElement>(`#pond-panel-${id}`)!;
    return { fixture, el, button, openPanel, panel };
}

describe('Whiscash Pond — the lake in full view', () => {
    // The @defer makes the pond's class metadata async, and compileComponents()
    // resolves it by running the block's own import() of the lake's chunk,
    // even under DeferBlockBehavior.Manual. Cold, that is a module fetch and
    // transform through vitest's main process, and the FIRST test paid for it
    // inside its 5 s budget: it timed out at load average ~80 (2026-10-05)
    // while passing in 280 ms on an idle box. Load the module here, so every
    // compileComponents() resolves it from the module cache.
    beforeAll(async () => {
        await import('../../view-3d/lakeside-view.component');
    });

    afterEach(() => {
        TestBed.resetTestingModule();
        held = [];
        fishingStub.phase.set('idle');
        fishingStub.end.mockClear();
        fishingStub.buyPrize.mockClear();
    });

    it('is a modal dialog named for the pond, with Log, Rods & Prizes, Fishing now and Leave as buttons — no tabs', async () => {
        const { el } = await render({ lakeAvailable: true });
        // The shared full-view chrome's root is the dialog (FullViewComponent).
        const root = el.querySelector<HTMLElement>('.pond .full-view')!;
        expect(root.getAttribute('role')).toBe('dialog');
        expect(root.getAttribute('aria-modal')).toBe('true');
        // The chat is over the lake, and its live region is outside this dialog.
        expect(root.getAttribute('aria-owns')).toBe(CHAT_SAID_ID);
        expect(el.querySelector(`#${root.getAttribute('aria-labelledby')}`)?.textContent?.trim()).toBe(
            enText('story.fishing.ui.title'),
        );
        expect([...el.querySelectorAll('.bar button')].map(b => b.textContent?.trim())).toEqual([
            enText('story.fishing.ui.button.log'),
            enText('story.fishing.ui.button.rods'),
            enText('story.fishing.ui.pier.button').replace('{{n}}', '0'),
            enText('story.fishing.ui.leave'),
        ]);
        expect(el.querySelector('[role="tab"], [role="tablist"], [role="tabpanel"]')).toBeNull();
        // Focus goes to the surface first; the lake moves it to Cast.
        expect(document.activeElement).toBe(root);
    });

    it('holds the "UI is up" gate and the pad for as long as it is up', async () => {
        const { fixture, el } = await render();
        expect(dialogs.service.holdModal).toHaveBeenCalledOnce();
        expect(dialogs.claims).toHaveLength(1);
        expect(dialogs.claims[0].element).toBe(el.querySelector('.pond .full-view'));
        // An A still down from the walk-up must not click Cast.
        expect(dialogs.claims[0].guardConfirm).toBe(true);
        fixture.destroy();
        expect(dialogs.releases.modal).toHaveBeenCalledOnce();
        expect(dialogs.claims).toHaveLength(0);
    });

    it('B leaves the pond, through the pad claim', async () => {
        await render();
        const close = vi.spyOn(TestBed.inject(PondOverlayService), 'close');
        dialogs.claims[0].cancel();
        expect(close).toHaveBeenCalledOnce();
    });

    it('defers the lake so three.js stays out of the main bundle', async () => {
        const { fixture, el } = await render({ lakeAvailable: true });
        expect(await fixture.getDeferBlocks()).toHaveLength(1);
        expect(el.querySelector('app-lakeside-view')).toBeNull();
    });

    it('explains an unavailable 3D view accessibly, and the panels still work', async () => {
        const { el, openPanel, panel } = await render({ lakeAvailable: false });
        expect(el.querySelector('.lake-unavailable')?.getAttribute('role')).toBe('status');
        expect(el.textContent).toContain(enText('story.fishing.ui.lake.unavailableTitle'));
        expect(el.textContent).toContain(enText('story.fishing.ui.lake.unavailable'));
        openPanel(enText('story.fishing.ui.button.log'));
        expect(panel('log').hidden).toBe(false);
    });

    it('names what Whiscash is holding for you, and says nothing when he holds nothing', async () => {
        // Owner 2026-09-23: "the catch message plays, the item is nowhere".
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
            enText('story.fishing.ui.held').replace('{{items}}', 'Driftwood Table, Oran Berry ×2'),
        );
    });

    describe('the side panels', () => {
        it('open over the lake at any time — mid-bite included — and the line stays out', async () => {
            const { el, openPanel, panel, button } = await render({ lakeAvailable: true });
            expect(panel('log').hidden).toBe(true);
            expect(panel('rods').hidden).toBe(true);

            fishingStub.phase.set('bite');
            openPanel(enText('story.fishing.ui.button.log'));
            expect(panel('log').hidden).toBe(false);
            expect(button(enText('story.fishing.ui.button.log')).getAttribute('aria-pressed')).toBe('true');
            expect(button(enText('story.fishing.ui.button.rods')).getAttribute('aria-pressed')).toBe('false');
            expect(fishingStub.end).not.toHaveBeenCalled();
            expect(el.textContent).not.toContain('Reel your line in');

            // One at a time: Rods replaces the Log.
            openPanel(enText('story.fishing.ui.button.rods'));
            expect(panel('log').hidden).toBe(true);
            expect(panel('rods').hidden).toBe(false);
            expect(fishingStub.end).not.toHaveBeenCalled();
        });

        it('each is a dialog named by its heading, takes the pad, and gives it back on Close', async () => {
            const { fixture, openPanel, panel, button } = await render();
            openPanel(enText('story.fishing.ui.button.log'));
            await fixture.whenStable();
            const log = panel('log');
            expect(log.getAttribute('role')).toBe('dialog');
            expect(log.querySelector(`#${log.getAttribute('aria-labelledby')}`)?.textContent?.trim()).toBe(
                enText('story.fishing.ui.button.log'),
            );
            expect(dialogs.claims.at(-1)?.element).toBe(log);
            // B shuts the panel, not the pond, and focus goes back to its button.
            dialogs.claims.at(-1)!.cancel();
            fixture.detectChanges();
            expect(log.hidden).toBe(true);
            expect(dialogs.claims).toHaveLength(1);
            expect(document.activeElement).toBe(button(enText('story.fishing.ui.button.log')));
        });

        it('Escape shuts an open panel first, then leaves the pond', async () => {
            const { fixture, openPanel, panel } = await render();
            const close = vi.spyOn(TestBed.inject(PondOverlayService), 'close');
            openPanel(enText('story.fishing.ui.button.rods'));
            const escape = () =>
                document.activeElement!.dispatchEvent(
                    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
                );
            escape();
            fixture.detectChanges();
            expect(panel('rods').hidden).toBe(true);
            expect(close).not.toHaveBeenCalled();
            escape();
            expect(close).toHaveBeenCalledOnce();
        });

        it('an Escape aimed at something outside the pond (a prompt over it) is not the pond\'s', async () => {
            await render();
            const close = vi.spyOn(TestBed.inject(PondOverlayService), 'close');
            const prompt = document.createElement('button');
            document.body.appendChild(prompt);
            onTestFinished(() => prompt.remove());
            prompt.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
            expect(close).not.toHaveBeenCalled();
        });

        it('Rods & Prizes says what each rod DOES as well as what opens it', async () => {
            const { panel, openPanel } = await render();
            openPanel(enText('story.fishing.ui.button.rods'));
            const rods = panel('rods');
            expect(rods.textContent).toContain(enText('story.fishing.ui.rodsHelp'));
            // How tickets are earned, the daily cap with its number (Discord, 2026-12-06).
            expect(rods.textContent).toContain(
                `up to ${BALANCE.fishTicketCapPerDay} a day`,
            );
            for (const rod of FISHING_RODS) {
                expect(rods.textContent).toContain(enText(rod.nameKey));
                expect(rods.textContent, `${rod.id} has no description on screen`).toContain(enText(rod.descKey));
            }
            // `old` is the only rod a fresh pond opens; the other two must show
            // the requirement rather than nothing at all.
            expect(rods.textContent).toContain(enText('story.fishing.rod.good.gate'));
            expect(rods.textContent).toContain(enText('story.fishing.rod.super.gate'));
        });

        /**
         * Owner 2026-09-23 (WCAG 2.1.1): with no tickets every prize button
         * was `disabled`, so NOTHING in Rods & Prizes could take focus. The
         * list is the panel's scroll region, and a prize you cannot afford
         * yet is still a stop you can land on and read.
         */
        it('the list is the panel\'s named scroll region', async () => {
            const { panel, openPanel } = await render();
            openPanel(enText('story.fishing.ui.button.rods'));
            const region = panel('rods').querySelector<HTMLElement>('.panel-body')!;
            expect(region.hasAttribute('data-pmd-scroll-region')).toBe(true);
            expect(region.getAttribute('aria-labelledby')).toBe('pond-panel-rods-title');
        });

        it('an unaffordable prize is aria-disabled, not disabled — and pressing it says why', async () => {
            const { fixture, panel, openPanel } = await render();
            openPanel(enText('story.fishing.ui.button.rods'));
            const prizes = [...panel('rods').querySelectorAll<HTMLButtonElement>('.panel-body button')];
            expect(prizes.length).toBeGreaterThan(0);
            for (const prize of prizes) {
                expect(prize.disabled).toBe(false);
                expect(prize.getAttribute('aria-disabled')).toBe('true');
            }
            prizes[0].click();
            await fixture.whenStable();
            fixture.detectChanges();
            expect(fishingStub.buyPrize).not.toHaveBeenCalled();
            expect(panel('rods').querySelector('.notice')?.textContent?.trim()).toBe(
                enText('story.fishing.ui.cannotAfford'),
            );
        });
    });

    it('shows today\'s tickets against the daily cap, and none counted from another day', async () => {
        recordsStub.getFishing.mockImplementationOnce(async () => ({
            ...emptyFishingRecord(),
            tickets: 30,
            ticketDayKey: '2026-12-06',
            ticketsToday: 7,
        }));
        const first = await render();
        const cap = BALANCE.fishTicketCapPerDay;
        expect(first.el.querySelector('.tickets-today')?.textContent?.trim()).toBe(`(7/${cap} today)`);
        TestBed.resetTestingModule();

        recordsStub.getFishing.mockImplementationOnce(async () => ({
            ...emptyFishingRecord(),
            tickets: 30,
            ticketDayKey: '2026-12-05',
            ticketsToday: cap,
        }));
        const next = await render();
        expect(next.el.querySelector('.tickets-today')?.textContent?.trim()).toBe(`(0/${cap} today)`);
    });

    it('re-reads the tickets once a catch has been written', async () => {
        const { fixture } = await render();
        recordsStub.getFishing.mockClear();
        fishingStub.phase.set('landed');
        fixture.detectChanges();
        await fixture.whenStable();
        expect(recordsStub.getFishing).toHaveBeenCalled();
    });
});
