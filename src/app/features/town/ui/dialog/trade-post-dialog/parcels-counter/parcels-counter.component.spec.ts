import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Parcel } from '@singularity/pmd-contracts';
import { enText } from '../../../../../../../testing/en-pack';
import {
    emptyVault,
    marketStub,
    renderTab,
    transStub,
    vaultItem,
} from '../../../../../../../testing/trade-post-harness';

/**
 * The Parcels desk (doc 24 §6): the inbox and outbox, each row's actions,
 * and a one-sided parcel composed from a vault good. Not windowed yet — its
 * rows carry two controls, doc 29 §7a's grid case — so it keeps the body
 * scroll and no rail.
 */
const parcel = (over: Partial<Parcel>): Parcel => ({
    id: 1,
    fromId: 41,
    toId: 7,
    offer: { items: [{ itemId: 'oran_berry', qty: 2 }], pokemonIds: [], poke: 50 },
    ask: { items: [], pokemonIds: [], poke: 0 },
    status: 'pending',
    expiresAt: '2026-09-20T12:00:00.000Z',
    createdAt: '2026-09-10T12:00:00.000Z',
    settledAt: null,
    ...over,
});

function desk(overrides: Partial<Record<string, unknown>> = {}) {
    return marketStub({
        signedIn: true,
        parcels: async () => ({
            data: {
                inbox: [parcel({})],
                outbox: [parcel({ id: 3, fromId: 7, toId: 52, ask: { items: [], pokemonIds: [], poke: 0 } })],
            },
            source: 'server' as const,
        }),
        vault: async () => ({
            data: { ...emptyVault, items: [vaultItem(1, 'reviver_seed', 3)] },
            source: 'server' as const,
        }),
        ...overrides,
    });
}

const button = (element: HTMLElement, key: string) =>
    [...element.querySelectorAll<HTMLButtonElement>('button')].find(
        b => b.textContent?.trim() === enText(key),
    )!;

describe('Trade Post: the Parcels desk', () => {
    afterEach(() => vi.restoreAllMocks());

    it('lists the inbox then the outbox, naming the other team and what is offered', async () => {
        const { element } = await renderTab('parcels', desk());
        const rows = element.querySelectorAll('ul.rows')[0].querySelectorAll('li');
        expect(rows).toHaveLength(2);
        expect(rows[0].textContent).toContain('Oran Berry ×2 · 50 Poké');
        expect(rows[0].textContent).toContain(transStub.instant('story.market.parcels.from', { player: 41 }));
        // An outgoing parcel is labelled by what it ASKS for, here nothing.
        expect(rows[1].textContent).toContain(enText('story.market.parcels.side.empty'));
        expect(rows[1].textContent).toContain(transStub.instant('story.market.parcels.to', { player: 52 }));
        expect(element.querySelector('app-pmd-cursor-rail')).toBeNull();
    });

    it('accepts an incoming parcel and says so', async () => {
        const acceptParcel = vi.fn().mockResolvedValue(true);
        const { fixture, element } = await renderTab('parcels', desk({ acceptParcel }));
        button(element, 'story.market.parcels.accept').click();
        await new Promise(resolve => setTimeout(resolve, 0));
        fixture.detectChanges();
        expect(acceptParcel).toHaveBeenCalledWith(1);
        expect(element.querySelector('.notice')!.textContent!.trim()).toBe(
            enText('story.market.parcels.accepted'),
        );
    });

    it('sends a one-sided parcel of one vault stack to the typed player id', async () => {
        const compose = vi.fn().mockResolvedValue(true);
        const { fixture, element } = await renderTab('parcels', desk({ compose }), true);
        button(element, 'story.market.list.pick').click();
        fixture.detectChanges();
        const send = button(element, 'story.market.parcels.send');
        // No recipient yet: nothing can be sent.
        expect(send.disabled).toBe(true);
        const player = element.querySelector<HTMLInputElement>('#post-player')!;
        player.value = '52';
        player.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        send.click();
        for (let i = 0; i < 3; i++) await new Promise(resolve => setTimeout(resolve, 0));
        fixture.detectChanges();
        expect(compose).toHaveBeenCalledWith({
            toUserId: 52,
            offer: { items: [{ itemId: 'reviver_seed', qty: 3 }], pokemonIds: [], poke: 0 },
            ask: { items: [], pokemonIds: [], poke: 0 },
        });
        expect(element.querySelector('.notice')!.textContent!.trim()).toBe(
            enText('story.market.parcels.ok'),
        );
        // The form closes with the parcel.
        expect(element.querySelector('#post-player')).toBeNull();
    });

    it('says what the Post said when a parcel action is refused', async () => {
        const { element, fixture } = await renderTab(
            'parcels',
            desk({
                cancelParcel: vi.fn().mockResolvedValue(false),
                refusal: () => ({ status: 409, code: 'parcel-gone', raw: 'parcel-gone' }),
            }),
        );
        button(element, 'story.market.parcels.cancel').click();
        await new Promise(resolve => setTimeout(resolve, 0));
        fixture.detectChanges();
        expect(element.querySelector('.notice')!.textContent!.trim()).toBe(
            enText('story.market.refusal.parcel-gone'),
        );
    });
});
