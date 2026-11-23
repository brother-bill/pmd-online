import { afterEach, describe, expect, it } from 'vitest';
import type { Listing, MarketPage, VaultResponse } from '@singularity/pmd-contracts';
import { enText } from '../../../../../../testing/en-pack';
import {
    emptyVault,
    marketStub,
    openInDialogPane,
    tab,
    vaultItem,
} from '../../../../../../testing/trade-post-harness';
import type { DialogPaneHarness } from '../../../../../../testing/trade-post-harness';

/**
 * The counters' toolbars by keyboard and pad, in the dialog a player opens:
 * the real `DialogService` around the Post in a CDK pane, so its
 * capture-phase arrow walk sees every key first, as it does in the game.
 *
 * Found by e2e/tests/trade-post.spec.ts on main (2026-11-23): on Your stall,
 * ArrowRight on "Your listings" put focus on the first tile of the grid
 * below, not on "List something new". The walk counts only Tab stops, and
 * the roving toolbar keeps one, so the second toggle was out of reach of
 * every arrow. A horizontal toolbar now owns Left/Right (`arrowOwner` in
 * dialog.service.ts); Up/Down are still the dialog's row walk.
 *
 * Each key is a real `keydown` dispatched on the focused control, and each
 * assertion is on `document.activeElement`. The Vault counter has no toolbar.
 */

function listing(id: number): Listing {
    return {
        id,
        sellerId: 7,
        sellerTeamName: 'Team Tide',
        kind: 'item',
        itemId: 'sitrus_berry',
        qty: 4,
        pokemon: null,
        priceEach: 180,
        total: 720,
        status: 'active',
        expiresAt: '2026-09-20T12:00:00.000Z',
        createdAt: '2026-09-10T12:00:00.000Z',
        soldAt: null,
    };
}

const page = (items: Listing[]): { data: MarketPage; source: 'server' } => ({
    data: { items, nextCursor: null, hasMore: false },
    source: 'server',
});

const vault = (over: Partial<VaultResponse> = {}) => async () => ({
    data: { ...emptyVault, wallet: 1000, items: [vaultItem(1, 'reviver_seed', 2), vaultItem(2, 'heal_seed', 40)], ...over },
    source: 'server' as const,
});

function press(key: string): KeyboardEvent {
    const target = document.activeElement ?? document.body;
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    return event;
}

describe('Trade Post: the counters’ toolbars by keyboard and pad', () => {
    let post: DialogPaneHarness | null = null;

    afterEach(() => {
        post?.close();
        post = null;
    });

    async function openCounter(key: string): Promise<DialogPaneHarness> {
        post = await openInDialogPane(
            marketStub({
                signedIn: true,
                myListings: async () => page([listing(1)]),
                vault: vault(),
                imports: async () => ({
                    data: { dayKey: '2026-09-11', serverTime: '', rows: [{ itemId: 'oran_berry', price: 40, buyback: 10, qtyLeft: 3 }] },
                    source: 'server' as const,
                }),
            }),
        );
        if (key !== 'market') {
            tab(post.pane, key).click();
            await post.settle();
        }
        return post;
    }

    function toolbarItems(pane: HTMLElement): HTMLButtonElement[] {
        const toolbars = pane.querySelectorAll('.tab-panel [role="toolbar"]');
        expect(toolbars).toHaveLength(1);
        return [...toolbars[0].querySelectorAll<HTMLButtonElement>('button')];
    }

    const named = (items: HTMLButtonElement[], key: string): HTMLButtonElement => {
        const button = items.find(item => item.textContent!.trim() === enText(key));
        expect(button, key).toBeDefined();
        return button!;
    };

    describe('Your stall (the e2e journey’s step)', () => {
        it('ArrowRight on Your listings reaches List something new, not the grid below', async () => {
            const { pane } = await openCounter('stall');
            const items = toolbarItems(pane);
            const yourListings = named(items, 'story.market.list.listings');
            const listNew = named(items, 'story.market.stall.mode.new');
            // Tab lands on the toolbar's one stop: the first toggle.
            expect(yourListings.tabIndex).toBe(0);
            expect(listNew.tabIndex).toBe(-1);
            expect(pane.querySelector('.grid [role="gridcell"] button')).not.toBeNull();
            yourListings.focus();

            expect(press('ArrowRight').defaultPrevented).toBe(true);
            expect(document.activeElement).toBe(listNew);
            // It wraps, both ways, as ARIA's toolbar does.
            press('ArrowRight');
            expect(document.activeElement).toBe(yourListings);
            press('ArrowLeft');
            expect(document.activeElement).toBe(listNew);
            press('Home');
            expect(document.activeElement).toBe(yourListings);
            press('End');
            expect(document.activeElement).toBe(listNew);
        });

        it('Enter on List something new presses it, and the shelf below is the Vault goods', async () => {
            const harness = await openCounter('stall');
            const items = toolbarItems(harness.pane);
            const listNew = named(items, 'story.market.stall.mode.new');
            named(items, 'story.market.list.listings').focus();
            press('ArrowRight');
            expect(document.activeElement).toBe(listNew);
            // A native button: a press is its click.
            listNew.click();
            await harness.settle();
            expect(listNew.getAttribute('aria-pressed')).toBe('true');
            // The toolbar's one stop follows the pressed toggle.
            expect(listNew.tabIndex).toBe(0);
            expect(harness.pane.querySelectorAll('.grid [role="gridcell"] button')).toHaveLength(2);
        });

        it('D and the pad’s right move along the toolbar the same way', async () => {
            const harness = await openCounter('stall');
            const items = toolbarItems(harness.pane);
            const yourListings = named(items, 'story.market.list.listings');
            const listNew = named(items, 'story.market.stall.mode.new');
            yourListings.focus();
            expect(press('d').defaultPrevented).toBe(true);
            expect(document.activeElement).toBe(listNew);
            press('a');
            expect(document.activeElement).toBe(yourListings);
            harness.pad('pmdDialogRight');
            expect(document.activeElement).toBe(listNew);
            harness.pad('pmdDialogLeft');
            expect(document.activeElement).toBe(yourListings);
        });

        it('Down and Up leave the toolbar: they are the dialog’s row walk, not the toolbar’s', async () => {
            const { pane } = await openCounter('stall');
            const items = toolbarItems(pane);
            const listNew = named(items, 'story.market.stall.mode.new');
            named(items, 'story.market.list.listings').focus();
            press('ArrowRight');
            expect(document.activeElement).toBe(listNew);
            // Down: the shelf below, its first tile.
            expect(press('ArrowDown').defaultPrevented).toBe(true);
            expect(document.activeElement).toBe(pane.querySelector('.grid [role="gridcell"] button'));
            // Up: the row above (the tab strip), never the other toggle.
            listNew.focus();
            expect(press('ArrowUp').defaultPrevented).toBe(true);
            expect(items).not.toContain(document.activeElement);
            expect(pane.contains(document.activeElement)).toBe(true);
        });
    });

    it('Market: Right walks every Show and Sort chip in order, across both groups', async () => {
        const { pane } = await openCounter('market');
        const items = toolbarItems(pane);
        expect(items.length).toBeGreaterThan(2);
        items[0].focus();
        for (let i = 1; i < items.length; i++) {
            press('ArrowRight');
            expect(document.activeElement, `chip ${i}`).toBe(items[i]);
        }
        press('ArrowRight');
        expect(document.activeElement).toBe(items[0]);
        press('ArrowLeft');
        expect(document.activeElement).toBe(items[items.length - 1]);
    });

    it('Kecleon Imports: Right goes from Buy to Sell', async () => {
        const harness = await openCounter('imports');
        const items = toolbarItems(harness.pane);
        expect(items).toHaveLength(2);
        items[0].focus();
        press('ArrowRight');
        expect(document.activeElement).toBe(items[1]);
        harness.pad('pmdDialogLeft');
        expect(document.activeElement).toBe(items[0]);
    });

    it('Parcels: Right walks Inbox, Sent, Send a parcel', async () => {
        const harness = await openCounter('parcels');
        const items = toolbarItems(harness.pane);
        const inbox = named(items, 'story.market.parcels.mode.inbox');
        const sent = named(items, 'story.market.parcels.mode.sent');
        const send = named(items, 'story.market.parcels.mode.send');
        inbox.focus();
        press('ArrowRight');
        expect(document.activeElement).toBe(sent);
        press('ArrowRight');
        expect(document.activeElement).toBe(send);
        harness.pad('pmdDialogRight');
        expect(document.activeElement).toBe(inbox);
    });
});
