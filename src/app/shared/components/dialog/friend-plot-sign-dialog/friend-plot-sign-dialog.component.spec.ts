import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { FRIEND_PLOT_CONFIG } from '@singularity/pmd-contracts';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { FriendPlotsService } from '../../../../features/home/services/friend-plots.service';
import type { FriendPlotsRead } from '../../../../features/home/services/friend-plots.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { FriendPlotSignDialogComponent } from './friend-plot-sign-dialog.component';
import type { FriendPlotSignData } from './friend-plot-sign-dialog.component';

const card = (userId: number) => ({
    userId, teamName: `Team ${userId}`, alias: `Calm Eevee #${userId}`, aliasAvatar: 'Eevee', leaderSpecies: 'Eevee', rankTier: 2,
});
const read = (owner: number | null, viewer: Partial<{ isFriend: boolean; canBuy: boolean; ownedSlot: number | null }> = {}, mayDecorate = false): FriendPlotsRead => ({
    ok: true,
    plots: [0, 1, 2].map(slot => ({
        slot, owner: slot === 1 && owner !== null ? card(owner) : null, mayDecorate: slot === 1 && mayDecorate,
        placed: [], version: 0, updatedAt: '2026-10-16T00:00:00Z',
    })),
    viewer: { isFriend: false, canBuy: false, ownedSlot: null, ...viewer },
});
const visiting = { mine: false as const, userId: 328, teamName: 'Team 328' };

describe('FriendPlotSignDialogComponent (doc 22 §6.4)', () => {
    let close: ReturnType<typeof vi.fn>;
    let confirm: ReturnType<typeof vi.fn>;
    let plots: Record<'buy' | 'giveUp' | 'evict' | 'setPermission', ReturnType<typeof vi.fn>>;
    let money: number;
    let sign: FriendPlotSignDialogComponent;

    async function mount(data: FriendPlotSignData): Promise<HTMLElement> {
        await TestBed.configureTestingModule({
            imports: [FriendPlotSignDialogComponent],
            providers: [
                { provide: DialogRef, useValue: { close } },
                { provide: DIALOG_DATA, useValue: data },
                { provide: DialogService, useValue: { confirm } },
                { provide: FriendPlotsService, useValue: plots },
                { provide: SaveService, useValue: { getProfile: async () => ({ money }) } },
                { provide: TranslationService, useValue: {
                    instant: (key: string, params?: Record<string, string>) =>
                        params ? `${key}|${Object.values(params).join('|')}` : key,
                } },
            ],
        }).compileComponents();
        const fixture = TestBed.createComponent(FriendPlotSignDialogComponent);
        sign = fixture.componentInstance;
        fixture.autoDetectChanges();
        await fixture.whenStable();
        return fixture.nativeElement as HTMLElement;
    }

    async function settle(): Promise<void> {
        for (let i = 0; i < 6; i++) await new Promise(done => setTimeout(done, 0));
    }

    const text = (host: HTMLElement, selector: string) => [...host.querySelectorAll(selector)].map(node => node.textContent!.trim().replace(/\s+/g, ' '));
    /** The sign's own buttons: the frame's header X is not one of them. */
    const OWN_BUTTON = 'button:not([data-pmd-frame-close])';
    const buttons = (host: HTMLElement) => [...host.querySelectorAll<HTMLButtonElement>(OWN_BUTTON)];

    beforeEach(() => {
        close = vi.fn();
        confirm = vi.fn(async () => true);
        money = 1000;
        const success = async () => ({ code: 'success', key: 'story.home.plots.outcome.success' });
        plots = { buy: vi.fn(success), giveUp: vi.fn(success), evict: vi.fn(success), setPermission: vi.fn(success) };
    });
    afterEach(() => TestBed.resetTestingModule());

    it('an unsold sign is For sale, with the show-home line, to everyone', async () => {
        const host = await mount({ host: visiting, slot: 0, read: read(null) });
        expect(text(host, 'h2')).toEqual(['story.home.plots.sign.for-sale|1']);
        expect(text(host, '.line')).toEqual([
            'story.home.plots.sign.not-friend|Team 328',
            'story.home.plots.sign.show-home',
        ]);
        // A non-friend can tour the show home; closing is the X. Nothing else.
        expect(text(host, OWN_BUTTON)).toEqual(['story.home.plots.sign.tour']);
    });

    it('a friend who can buy sees the price and a named Buy; it checks Poké, asks, then buys', async () => {
        const host = await mount({ host: visiting, slot: 2, read: read(null, { isFriend: true, canBuy: true }) });
        expect(text(host, '.line')).toContain(`story.home.plots.sign.price|${FRIEND_PLOT_CONFIG.deedPrice}`);
        const [buy] = buttons(host);
        expect(buy.getAttribute('aria-label')).toBe('story.home.plots.buy.name|3');
        buy.click();
        await settle();
        expect(confirm).toHaveBeenCalledWith(expect.objectContaining({
            title: 'story.home.plots.buy.title', defaultTo: 'cancel',
        }));
        expect(plots.buy).toHaveBeenCalledWith(328, 2);
        expect(close).toHaveBeenCalledWith({ changed: true, doneKey: 'story.home.plots.done.bought' });
    });

    it('short of Poké: says the price and the balance, and never asks the server', async () => {
        money = 10;
        const host = await mount({ host: visiting, slot: 2, read: read(null, { isFriend: true, canBuy: true }) });
        buttons(host)[0].click();
        await settle();
        expect(confirm).not.toHaveBeenCalled();
        expect(plots.buy).not.toHaveBeenCalled();
        expect(text(host, '[role="status"]')).toEqual([`story.home.plots.buy.short|${FRIEND_PLOT_CONFIG.deedPrice}|10`]);
    });

    it('a refused purchase is spoken in the live region and the sign stays up', async () => {
        plots.buy.mockResolvedValueOnce({ code: 'slot-taken', key: 'story.home.plots.outcome.slot-taken' });
        const host = await mount({ host: visiting, slot: 2, read: read(null, { isFriend: true, canBuy: true }) });
        buttons(host)[0].click();
        await settle();
        expect(text(host, '[role="status"]')).toEqual(['story.home.plots.outcome.slot-taken']);
        expect(close).not.toHaveBeenCalled();
    });

    it.each([
        [{ isFriend: true, canBuy: false, ownedSlot: 0 }, 'story.home.plots.sign.already-owns'],
        [{ isFriend: true, canBuy: false, ownedSlot: null }, `story.home.plots.sign.deed-limit|${FRIEND_PLOT_CONFIG.maxDeedsPerPlayer}`],
    ])('a friend who cannot buy is told why', async (viewer, line) => {
        const host = await mount({ host: visiting, slot: 2, read: read(null, viewer) });
        expect(text(host, '.line')[0]).toBe(line);
        expect(text(host, OWN_BUTTON)).toEqual(['story.home.plots.sign.tour']);
    });

    it('the host sees who holds a sold plot, a May decorate switch, and Evict with the refund said', async () => {
        const host = await mount({ host: { mine: true }, slot: 1, read: read(5) });
        expect(text(host, 'h2')).toEqual(['story.home.plots.sign.owned|Team 5']);
        const [toggle, evict] = buttons(host);
        expect(toggle.getAttribute('role')).toBe('switch');
        expect(toggle.getAttribute('aria-checked')).toBe('false');
        toggle.click();
        await settle();
        expect(plots.setPermission).toHaveBeenCalledWith(1, true);
        expect(toggle.getAttribute('aria-checked')).toBe('true');
        expect(text(host, '[role="status"]')).toEqual(['story.home.plots.sign.decorate-on|Team 5']);

        expect(evict.getAttribute('aria-label')).toBe('story.home.plots.evict.name|Team 5');
        evict.click();
        await settle();
        expect(confirm).toHaveBeenCalledWith(expect.objectContaining({
            title: 'story.home.plots.evict.title|Team 5',
            body: `story.home.plots.evict.body|Team 5|${FRIEND_PLOT_CONFIG.deedPrice}`,
            defaultTo: 'cancel',
        }));
        expect(plots.evict).toHaveBeenCalledWith(1);
        expect(close).toHaveBeenCalledWith({ changed: true, doneKey: 'story.home.plots.done.evicted' });
    });

    it('Cancel at the evict prompt evicts nobody', async () => {
        confirm.mockResolvedValueOnce(false);
        const host = await mount({ host: { mine: true }, slot: 1, read: read(5) });
        buttons(host)[1].click();
        await settle();
        expect(plots.evict).not.toHaveBeenCalled();
        expect(close).not.toHaveBeenCalled();
    });

    it('the deed holder can give up the deed, and the prompt says there is no refund', async () => {
        const host = await mount({ host: visiting, slot: 1, read: read(1, { isFriend: true, ownedSlot: 1 }, true) });
        expect(text(host, 'h2')).toEqual(['story.home.plots.sign.yours']);
        expect(text(host, '.line')).toEqual(['story.home.plots.sign.owner-decorate-on|Team 328']);
        const [giveUp] = buttons(host);
        expect(giveUp.getAttribute('aria-label')).toBe('story.home.plots.give-up.name|Team 328');
        giveUp.click();
        await settle();
        expect(confirm).toHaveBeenCalledWith(expect.objectContaining({
            body: `story.home.plots.give-up.body|Team 328|${FRIEND_PLOT_CONFIG.deedPrice}`, defaultTo: 'cancel',
        }));
        expect(plots.giveUp).toHaveBeenCalledWith(328, 1);
        expect(close).toHaveBeenCalledWith({ changed: true, doneKey: 'story.home.plots.done.given-up' });
    });

    it('a neighbour\'s sold plot names its holder and offers nothing', async () => {
        const host = await mount({ host: visiting, slot: 1, read: read(5, { isFriend: true, ownedSlot: 0 }) });
        expect(text(host, '.line')).toEqual(['story.home.plots.sign.neighbour|Team 5']);
        expect(text(host, OWN_BUTTON)).toEqual(['story.home.plots.sign.look']);
    });

    it('Tour / Look around closes the sign into the slot\'s view', async () => {
        const host = await mount({ host: visiting, slot: 1, read: read(5, { isFriend: true, ownedSlot: 0 }) });
        buttons(host).find(button => button.textContent!.includes('story.home.plots.sign.look'))!.click();
        expect(close).toHaveBeenCalledWith({ changed: false, enter: true });
    });

    it.each([
        ['signed-out', 'story.home.plots.sign.host-signed-out'],
        ['home-gone', 'story.home.plots.sign.host-unshared'],
        ['offline', 'story.home.plots.sign.unread'],
    ] as const)('the host\'s unread road says how to open it (%s)', async (code, line) => {
        const host = await mount({ host: { mine: true }, slot: 0, read: { ok: false, outcome: { code, key: `story.home.plots.outcome.${code}` } } });
        expect(text(host, '.line')[0]).toBe(line);
    });

    it('says whether anything changed, for a close that carries no result (the X, B, Escape)', async () => {
        const host = await mount({ host: { mine: true }, slot: 1, read: read(5) });
        expect(sign.changed).toBe(false);
        buttons(host)[0].click();
        await settle();
        expect(plots.setPermission).toHaveBeenCalledWith(1, true);
        expect(close).not.toHaveBeenCalled();
        expect(sign.changed).toBe(true);
    });
});
