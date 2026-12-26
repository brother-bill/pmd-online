import { signal } from '@angular/core';
import { DeferBlockBehavior, TestBed, type ComponentFixture } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';

import { enText } from '../../../../../testing/en-pack';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { DialogService, type DialogInputClaim } from '../../../../core/services/dialog/dialog.service';
import { GraphicsSettingsService } from '../../../../core/services/graphics/graphics-settings.service';
import { TownRecordsService } from '../../../../core/services/town-ledger/town-records.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { emptyFishingRecord } from '../../../../shared/lib/fishing-records/fishing-records';
import { graphicsPreset, type GraphicsPreset } from '../../../../shared/lib/graphics/graphics-settings';
import { PortraitLoaderService } from '../../../../shared/lib/portraits/portrait-loader.service';
import { ChatService } from '../../../multiplayer/services/chat.service';
import { PartyInviteService, type PartyInviteOutcome } from '../../../multiplayer/services/party-invite.service';
import { PartySessionService } from '../../../multiplayer/services/party-session.service';
import { FISHING_POOLS } from '../../config/fishing-pools.generated';
import type { PierPeer } from '../../lib/pier/pier-anglers';
import { FishingService, type FishingUiPhase } from '../../services/fishing.service';
import { PondOverlayService } from '../../services/pond-overlay.service';
import { PondOverlayComponent } from './pond-overlay.component';

/**
 * The pond's "Fishing now" button and panel (doc 108 §7), over the real
 * `PierService`: only the town's peers, the mutes and the invites are stood
 * in for. The words are en.json's.
 */

const COMMON = FISHING_POOLS.common[0].species;

const text = (key: string, params: Record<string, unknown> = {}) =>
    enText(key).replace(/\{\{(\w+)\}\}/g, (_m, name: string) => String(params[name] ?? `{{${name}}}`));
const ui = (key: string, params?: Record<string, unknown>) => text(`story.fishing.ui.pier.${key}`, params);

const peer = (peerId: string, fl: number, extra: Partial<PierPeer> = {}): PierPeer => ({
    peerId, name: `Brave ${peerId}`, species: 'Pikachu', badge: '', floor: 0, hp: 1, maxHp: 1, x: 0, y: 0, location: 'south', lastSeen: 0, fl, ...extra,
});

async function setup(first: readonly PierPeer[] = [], options: { party?: readonly string[]; preset?: GraphicsPreset } = {}) {
    const peers = signal<readonly PierPeer[]>(first);
    const party = signal<ReadonlySet<string>>(new Set(options.party));
    const mutes = signal<ReadonlySet<string>>(new Set());
    const outcomes = signal<ReadonlyMap<string, PartyInviteOutcome>>(new Map());
    const claims: DialogInputClaim[] = [];
    const invite = vi.fn(async () => undefined);
    const getManifest = vi.fn(async () => null);
    TestBed.configureTestingModule({
        imports: [PondOverlayComponent],
        deferBlockBehavior: DeferBlockBehavior.Manual,
        providers: [
            { provide: TranslationService, useValue: { instant: text } },
            {
                provide: FishingService,
                useValue: {
                    phase: signal<FishingUiPhase>('idle'),
                    gameDay: signal('2026-12-26'),
                    gateContext: async () => ({ pondUnlocked: true, rankTier: 1, totalCatches: 0, hasLinesBeat: false }),
                    heldForYou: async () => [],
                    settled: async () => undefined,
                },
            },
            { provide: TownRecordsService, useValue: { getFishing: async () => emptyFishingRecord() } },
            {
                provide: DialogService,
                useValue: {
                    holdModal: () => () => undefined,
                    claimInput: (claim: DialogInputClaim) => {
                        claims.push(claim);
                        return () => void claims.splice(claims.indexOf(claim), 1);
                    },
                    drivesInput: () => false,
                },
            },
            { provide: PondOverlayService, useValue: { isOpen: signal(true), attach: () => () => undefined, close: vi.fn(async () => undefined) } },
            {
                provide: ChatService,
                useValue: {
                    mutesKey: mutes,
                    isMuted: (name: string) => mutes().has(name),
                    mute: (name: string) => mutes.update(all => new Set([...all, name])),
                },
            },
            {
                provide: PartySessionService,
                useValue: {
                    selfId: 'me',
                    inWorld: signal(true),
                    townPeersKey: () => [peers(), party()],
                    townPeersIn: () => peers(),
                    isPartyPeer: (id: string) => party().has(id),
                },
            },
            { provide: PartyInviteService, useValue: { outcomes, invite } },
            { provide: PortraitLoaderService, useValue: { getManifest, preloadTraits: async () => undefined, buildImageUrl: () => '' } },
            { provide: GraphicsSettingsService, useValue: { settings: signal(graphicsPreset(options.preset ?? 'high')), preset: signal(options.preset ?? 'high') } },
            { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
        ],
    });
    await TestBed.compileComponents();
    const fixture: ComponentFixture<PondOverlayComponent> = TestBed.createComponent(PondOverlayComponent);
    // In the page, so focus is real.
    const el = fixture.nativeElement as HTMLElement;
    const settle = async () => {
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
    };
    await settle();
    const barButton = () => [...el.querySelectorAll<HTMLButtonElement>('.bar button')].find(b => b.getAttribute('aria-controls') === 'pond-panel-pier');
    const panel = () => el.querySelector<HTMLElement>('#pond-panel-pier')!;
    const rows = () => [...panel().querySelectorAll<HTMLElement>('.row')];
    const line = (row: HTMLElement, part: string) => row.querySelector(part)?.textContent?.replace(/\s+/g, ' ').trim();
    const open = async () => {
        barButton()!.click();
        await settle();
    };
    return {
        el, settle, barButton, panel, rows, line, open, peers, party, mutes, outcomes, invite, claims, getManifest,
        names: () => rows().map(row => line(row, '.name')),
        close: () => panel().querySelector<HTMLButtonElement>('.panel-close')!,
        button: (name: string, which: 'invite' | 'mute') => rows().find(row => line(row, '.name')?.startsWith(name))!.querySelector<HTMLButtonElement>(`.${which}`)!,
    };
}

describe('Whiscash Pond — Fishing now', () => {
    const balance = BALANCE as { sharedPier: boolean };
    const shipped = balance.sharedPier;
    // The lake's chunk, loaded cold inside the first test, can outlast its budget (pond-overlay.component.spec.ts).
    beforeAll(async () => {
        await import('../../view-3d/lakeside-view.component');
    });
    beforeEach(() => {
        balance.sharedPier = true;
    });
    afterEach(() => {
        balance.sharedPier = shipped;
        TestBed.resetTestingModule();
    });

    it('has no button and no panel with the switch off', async () => {
        balance.sharedPier = false;
        const h = await setup([peer('ann', 1)]);
        expect(h.barButton()).toBeUndefined();
        expect(h.panel()).toBeNull();
        expect(h.el.querySelectorAll('.bar button')).toHaveLength(3);
    });

    it('counts everyone fishing on the button, and follows them', async () => {
        const h = await setup([peer('ann', 1), peer('bob', 2), peer('cat', 0)]);
        expect(h.barButton()!.textContent?.trim()).toBe(ui('button', { n: 2 }));
        h.peers.set([peer('ann', 1)]);
        await h.settle();
        expect(h.barButton()!.textContent?.trim()).toBe(ui('button', { n: 1 }));
    });

    it('opens a dialog named by its heading, with focus on Close, and B gives focus back to the button', async () => {
        const h = await setup();
        await h.open();
        expect(h.panel().hidden).toBe(false);
        expect(h.panel().getAttribute('role')).toBe('dialog');
        expect(h.panel().querySelector(`#${h.panel().getAttribute('aria-labelledby')}`)?.textContent?.trim()).toBe(ui('title'));
        expect(h.barButton()!.getAttribute('aria-pressed')).toBe('true');
        expect(document.activeElement).toBe(h.close());
        expect(h.claims.at(-1)?.element).toBe(h.panel());
        h.claims.at(-1)!.cancel();
        await h.settle();
        expect(h.panel().hidden).toBe(true);
        expect(h.barButton()!.getAttribute('aria-pressed')).toBe('false');
        expect(document.activeElement).toBe(h.barButton());
    });

    it('Escape shuts it before it leaves the pond', async () => {
        const h = await setup();
        await h.open();
        document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        await h.settle();
        expect(h.panel().hidden).toBe(true);
        expect(TestBed.inject(PondOverlayService).close).not.toHaveBeenCalled();
    });

    it('says when nobody else is fishing', async () => {
        const h = await setup();
        await h.open();
        expect(h.rows()).toHaveLength(0);
        expect(h.panel().textContent).toContain(ui('empty'));
    });

    it('says what each angler is doing, and does not read a change out', async () => {
        const phases = (fl: (i: number) => number) => Array.from({ length: 6 }, (_, i) => peer(`p${i}`, fl(i), { fc: COMMON }));
        const h = await setup(phases(() => 4));
        await h.open();
        h.peers.set(phases(i => i + 1));
        await h.settle();
        expect(h.rows().map(row => h.line(row, '.doing'))).toEqual([
            ui('doing.rest'), ui('doing.lineOut'), ui('doing.bite'), ui('doing.reeling'), ui('doing.landed', { species: COMMON }), ui('doing.missed'),
        ]);
        for (const row of h.rows()) expect(row.querySelector('.doing')!.closest('[role="status"], [role="log"], [aria-live]')).toBeNull();
    });

    it('marks a shiny angler with a named ✨, and asks for faces only once it is open', async () => {
        const h = await setup([peer('ann', 1, { shiny: 1 }), peer('bob', 1)]);
        expect(h.getManifest).not.toHaveBeenCalled();
        await h.open();
        await vi.waitFor(() => expect(h.getManifest).toHaveBeenCalled());
        expect(h.names()).toEqual(['Brave ann ✨', 'Brave bob']);
        expect(h.rows()[0].querySelector('[role="img"]')?.getAttribute('aria-label')).toBe(enText('story.fishing.ui.shinyBadge'));
    });

    it('names everyone, and says how many of them the lake does not draw', async () => {
        const crowd = (count: number) => Array.from({ length: count }, (_, i) => peer(`p${String(i).padStart(2, '0')}`, 1));
        const h = await setup(crowd(12), { preset: 'low' });
        await h.open();
        expect(h.panel().querySelector('.line')).toBeNull();
        h.peers.set(crowd(13));
        await h.settle();
        expect(h.rows()).toHaveLength(13);
        expect(h.panel().querySelector('.line')?.textContent).toBe(ui('moreOne'));
        h.peers.set(crowd(15));
        await h.settle();
        expect(h.panel().querySelector('.line')?.textContent).toBe(ui('more', { n: 3 }));
    });

    it('has no buttons on a party-mate\'s row', async () => {
        const h = await setup([peer('ann', 1), peer('eve', 1)], { party: ['eve'] });
        await h.open();
        expect(h.rows().map(row => row.querySelectorAll('button').length)).toEqual([2, 0]);
    });

    it('invites by their world id, and says the answer on their row in a region that was already there', async () => {
        const h = await setup([peer('ann', 1), peer('bob', 1)]);
        await h.open();
        const status = h.rows()[1].querySelector('[role="status"]')!;
        expect(status.textContent).toBe('');
        h.button('Brave bob', 'invite').click();
        expect(h.invite).toHaveBeenCalledExactlyOnceWith('bob');
        h.outcomes.set(new Map([['bob', 'pending']]));
        await h.settle();
        expect(h.rows()[1].querySelector('[role="status"]')).toBe(status);
        expect(status.textContent).toBe(text('story.zosma.invite.status.pending', { name: 'Brave bob' }));
        expect(h.button('Brave bob', 'invite').getAttribute('aria-disabled')).toBe('true');
        expect(h.button('Brave ann', 'invite').getAttribute('aria-disabled')).toBeNull();
    });

    it('takes a muted angler off, says so, and moves focus to the next row with buttons, then to Close', async () => {
        const h = await setup([peer('ann', 1), peer('bob', 1), peer('cat', 1), peer('dan', 1)], { party: ['cat'] });
        await h.open();
        const mute = async (name: string) => {
            h.button(name, 'mute').focus();
            h.button(name, 'mute').click();
            await h.settle();
        };
        await mute('Brave bob');
        expect(h.names()).toEqual(['Brave ann', 'Brave cat', 'Brave dan']);
        expect(h.barButton()!.textContent?.trim()).toBe(ui('button', { n: 3 }));
        expect(h.panel().querySelector('.notice')?.textContent).toBe(text('story.player-card.muted', { name: 'Brave bob' }));
        expect(document.activeElement).toBe(h.button('Brave dan', 'mute'));
        await mute('Brave dan');
        expect(document.activeElement).toBe(h.close());
    });

    it('keeps focus in the panel when the angler you are on leaves, and leaves it alone otherwise', async () => {
        const h = await setup([peer('ann', 1), peer('bob', 1)]);
        await h.open();
        h.button('Brave ann', 'invite').focus();
        h.peers.set([peer('ann', 3), peer('bob', 1)]);
        await h.settle();
        expect(document.activeElement).toBe(h.button('Brave ann', 'invite'));
        h.peers.set([peer('bob', 1)]);
        await h.settle();
        expect(document.activeElement).toBe(h.button('Brave bob', 'invite'));
    });

    it('a held Enter presses once: its repeats are canceled, a fresh press is not', async () => {
        const h = await setup([peer('ann', 1)]);
        await h.open();
        const press = (repeat: boolean) => {
            const event = new KeyboardEvent('keydown', { key: 'Enter', repeat, bubbles: true, cancelable: true });
            h.button('Brave ann', 'mute').dispatchEvent(event);
            return event.defaultPrevented;
        };
        expect([press(false), press(true)]).toEqual([false, true]);
    });
});
