import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { pressActivationKey } from '@singularity/ngx-ui';
import { MARKET_CONFIG, parcelPokeFeeFor } from '@singularity/pmd-contracts';
import type { Parcel, VaultResponse } from '@singularity/pmd-contracts';
import { DialogService, type DialogInputClaim } from '../../../../../../core/services/dialog/dialog.service';
import { enText } from '../../../../../../../testing/en-pack';
import {
    authStub,
    emptyVault,
    flush,
    friend,
    friendsStub,
    marketStub,
    render,
    tab,
    transStub,
    vaultItem,
} from '../../../../../../../testing/trade-post-harness';
import type { FriendsStub } from '../../../../../../../testing/trade-post-harness';
import type { TradePostDialogComponent } from '../trade-post-dialog.component';
import { TradePostStore } from '../trade-post-store';

const say = (key: string, params?: Record<string, string | number>): string => transStub.instant(key, params);

const EEVEE_ID = '00000000-0000-4000-8000-000000000001';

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

/** Team Brine (41) sent a gift; player 52 asked for a seed; the team sent 52 a gift. */
const INBOX = [
    parcel({}),
    parcel({
        id: 2,
        fromId: 52,
        offer: { items: [], pokemonIds: [EEVEE_ID], poke: 0 },
        ask: { items: [{ itemId: 'reviver_seed', qty: 1 }], pokemonIds: [], poke: 0 },
    }),
    parcel({ id: 4, fromId: 41, status: 'expired' }),
];
const OUTBOX = [parcel({ id: 3, fromId: 7, toId: 52 })];

/** The Post's fee on those parcels' 50 Poké (doc 100 §4.7), from the contract. */
const FEE = parcelPokeFeeFor(50);
const FEE_PARAMS = { poke: 50, percent: MARKET_CONFIG.parcelPokeFeeRate * 100, fee: FEE, net: 50 - FEE };
/** What lands of the offer, and what the Post took out of it. */
const ARRIVES = `Oran Berry ×2 · ${50 - FEE} Poké`;

/**
 * The Parcels counter (doc 24 §6): the inbox and Sent as shelves of tiles
 * named for the other team, both sides of a parcel side by side in the pane,
 * answers that ask first, and a gift sent in three steps to a friend or to a
 * typed Player ID.
 */
describe('Trade Post: the Parcels counter', () => {
    let fixture: ComponentFixture<TradePostDialogComponent>;
    let element: HTMLElement;
    let friends: FriendsStub;

    afterEach(() => vi.restoreAllMocks());

    async function open(
        overrides: Partial<Record<string, unknown>> = {},
        options: { confirm?: boolean; friends?: FriendsStub; userId?: number | null; vault?: Partial<VaultResponse> } = {},
    ) {
        vi.spyOn(Date.prototype, 'toLocaleDateString').mockImplementation(function (this: Date) {
            return this.toISOString().slice(0, 10);
        });
        friends = options.friends ?? friendsStub([friend(41, 'Team Brine'), friend(60, 'Team Ember', 'charmander')]);
        fixture = await render(
            marketStub({
                signedIn: true,
                parcels: async () => ({ data: { inbox: INBOX, outbox: OUTBOX }, source: 'server' as const }),
                vault: async () => ({
                    data: { ...emptyVault, items: [vaultItem(1, 'reviver_seed', 5)], ...options.vault },
                    source: 'server' as const,
                }),
                ...overrides,
            }),
            options.confirm ?? true,
            undefined,
            0,
            [],
            { friends, auth: authStub(options.userId === undefined ? 7 : options.userId) },
        );
        element = fixture.nativeElement as HTMLElement;
        tab(element, 'parcels').click();
        await settle();
    }

    async function settle(): Promise<void> {
        fixture.detectChanges();
        await fixture.whenStable();
        await flush(fixture);
    }

    async function press(target: HTMLElement, key: string): Promise<void> {
        target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
        await settle();
    }

    async function activate(target: HTMLElement): Promise<void> {
        target.focus();
        await settle();
        pressActivationKey(target, 'Enter');
        await settle();
    }

    const store = () => fixture.debugElement.injector.get(TradePostStore);
    const confirmSpy = () => vi.spyOn(TestBed.inject(DialogService), 'confirm');
    const cells = (): HTMLButtonElement[] => [
        ...element.querySelectorAll<HTMLButtonElement>('.grid [role="gridcell"] button'),
    ];
    const toggle = (mode: 'inbox' | 'sent' | 'send') =>
        element.querySelector<HTMLButtonElement>(`[role="toolbar"] button[data-mode="${mode}"]`)!;
    const panelTitle = () => element.querySelector('.panel .panel-title')!.textContent!.trim();
    const panelSub = () => element.querySelector('.panel .panel-sub')!.textContent!.trim();
    const panelDesc = () => element.querySelector('.panel .panel-desc')!.textContent!.trim();
    const paneSummary = () => element.querySelector<HTMLElement>('.panel app-pmd-trade-summary');
    const field = (root: HTMLElement | null, name: string) =>
        root!.querySelector(`[data-field="${name}"]`)!.textContent!.replace(/\s+/g, ' ').trim();
    const header = () => element.querySelector<HTMLElement>('.tab-panel > app-pmd-trade-summary');
    const button = (selector: string) => element.querySelector<HTMLButtonElement>(selector);
    const notice = () => element.querySelector('.footer .notice')!.textContent!.trim();

    async function pick(mode: 'inbox' | 'sent' | 'send'): Promise<void> {
        toggle(mode).click();
        await settle();
    }

    describe('Inbox and Sent', () => {
        it('are shelves behind aria-pressed toggles, windowed with a rail', async () => {
            await open();
            const modes = [...element.querySelectorAll<HTMLButtonElement>('[role="toolbar"] button')];
            expect(modes.map(b => b.textContent!.trim())).toEqual([
                enText('story.market.parcels.mode.inbox'),
                enText('story.market.parcels.mode.sent'),
                enText('story.market.parcels.mode.send'),
            ]);
            expect(toggle('inbox').getAttribute('aria-pressed')).toBe('true');
            expect(element.querySelector('app-pmd-item-shelf .grid[role="grid"]')!.getAttribute('aria-label')).toBe(
                enText('story.market.parcels.grid.inbox'),
            );
            expect(element.querySelector('app-pmd-cursor-rail')).not.toBeNull();
            expect(element.querySelector('app-pmd-dialog-frame')!.classList.contains('scroll-none')).toBe(true);
            await pick('sent');
            expect(toggle('sent').getAttribute('aria-pressed')).toBe('true');
            expect(toggle('inbox').getAttribute('aria-pressed')).toBe('false');
        });

        it('names each tile for the other team, from the friends list or as Player n, with status and expiry in words', async () => {
            await open();
            const [brine, stranger, expired] = cells();
            expect(brine.querySelector('.name')!.textContent!.trim()).toBe('Team Brine');
            expect(stranger.querySelector('.name')!.textContent!.trim()).toBe(say('story.market.parcels.player', { id: 52 }));
            const waiting = say('story.market.parcels.tile.open', {
                status: enText('story.market.parcels.status.pending'),
                expires: '2026-09-20',
            });
            expect(brine.textContent).toContain(waiting);
            expect(expired.textContent).toContain(
                say('story.market.parcels.tile.ended', {
                    status: enText('story.market.parcels.status.expired'),
                    expires: '2026-09-20',
                }),
            );
            expect(brine.getAttribute('aria-label')).toBe(
                say('story.market.parcels.cell.incoming', {
                    who: 'Team Brine',
                    offer: 'Oran Berry ×2 · 50 Poké',
                    ask: enText('story.market.parcels.side.empty'),
                    state: waiting,
                }),
            );
        });

        it('labels an outgoing parcel by what it OFFERS, never by its empty ask', async () => {
            await open();
            await pick('sent');
            const [sent] = cells();
            expect(sent.querySelector('.name')!.textContent!.trim()).toBe(say('story.market.parcels.player', { id: 52 }));
            expect(sent.getAttribute('aria-label')).toBe(
                say('story.market.parcels.cell.outgoing', {
                    who: 'Player 52',
                    offer: 'Oran Berry ×2 · 50 Poké',
                    ask: enText('story.market.parcels.side.empty'),
                    state: say('story.market.parcels.tile.open', {
                        status: enText('story.market.parcels.status.pending'),
                        expires: '2026-09-20',
                    }),
                }),
            );
            // The pane: give the offer, get nothing (it was a gift).
            expect(field(paneSummary(), 'give')).toContain('Oran Berry ×2');
            expect(field(paneSummary(), 'give')).toContain('50 Poké');
            expect(field(paneSummary(), 'get')).toContain(enText('story.market.parcels.gift'));
            expect(panelTitle()).toBe(say('story.market.parcels.detail.title.outgoing', { who: 'Player 52' }));
        });

        it('shows an incoming parcel’s offer AND ask side by side, from the player’s side', async () => {
            await open();
            cells()[1].click();
            await settle();
            const summary = paneSummary()!;
            // What I would give is their ask; what I would get, their offer.
            expect(field(summary, 'give')).toContain('Reviver Seed ×1');
            expect(field(summary, 'get')).toContain(say('story.market.parcels.side.pokemon', { count: 1 }));
            expect(field(summary, 'with')).toContain('Player 52');
            expect(field(summary, 'status')).toContain(enText('story.market.parcels.status.pending'));
            expect(field(summary, 'status')).toContain('2026-09-20');
            expect(panelSub()).toBe(
                say('story.market.parcels.detail.sub.open', {
                    status: enText('story.market.parcels.status.pending'),
                    sent: '2026-09-10',
                    expires: '2026-09-20',
                }),
            );
            // Accepting an ask takes those goods out of the vault, and says so;
            // a Pokémon side is counted, and the pane says why.
            expect(panelDesc()).toContain(
                say('story.market.parcels.detail.incoming.ask', { offer: '1 Pokémon', ask: 'Reviver Seed ×1' }),
            );
            expect(panelDesc()).toContain(enText('story.market.parcels.detail.pokemon'));
            // The header is the send flow's: nothing while Inbox is up.
            expect(header()).toBeNull();
        });

        it('a gift reads "Nothing (a gift)" on the give side', async () => {
            await open();
            expect(field(paneSummary(), 'give')).toContain(enText('story.market.parcels.gift'));
            expect(panelDesc()).toBe(
                `${say('story.market.parcels.detail.incoming.gift', { offer: ARRIVES })} ${say('story.market.parcels.fee.received', FEE_PARAMS)}`,
            );
        });

        it('says before Accept what arrives of a parcel’s Poké, after the Post’s fee', async () => {
            await open();
            expect(FEE).toBeGreaterThan(0);
            expect(field(paneSummary(), 'get')).toContain(`${50 - FEE} Poké`);
            expect(field(paneSummary(), 'get')).not.toContain('50 Poké');
            // A parcel with no Poké in its offer pays none, and says nothing.
            cells()[1].click();
            await settle();
            expect(panelDesc()).not.toContain('fee');
        });

        it('tells the sender what the fee takes of a parcel’s Poké, and that it comes back too', async () => {
            await open();
            await pick('sent');
            expect(panelDesc()).toBe(
                `${say('story.market.parcels.detail.outgoing', { who: 'Player 52', offer: 'Oran Berry ×2 · 50 Poké' })} ${say('story.market.parcels.fee.sent', FEE_PARAMS)}`,
            );
        });

        it('confirms Accept by restating both sides and who with, and that the ask leaves the vault', async () => {
            const acceptParcel = vi.fn().mockResolvedValue(parcel({ id: 2, status: 'accepted' }));
            await open({ acceptParcel });
            const confirm = confirmSpy();
            cells()[1].click();
            await settle();
            const accept = button('.answers button.accept')!;
            expect(accept.getAttribute('aria-label')).toBe(say('story.market.parcels.accepting.aria', { who: 'Player 52' }));
            accept.click();
            await settle();
            const options = confirm.mock.calls[0][0];
            expect(options.title).toBe(enText('story.market.parcels.accepting.title'));
            expect(options.body).toBe(
                say('story.market.parcels.accepting.body', { who: 'Player 52', offer: '1 Pokémon', ask: 'Reviver Seed ×1' }),
            );
            expect(options.body).toContain('taken out of your vault');
            expect(options.defaultTo).toBe('cancel');
            expect(acceptParcel).toHaveBeenCalledWith(2);
            expect(notice()).toBe(enText('story.market.parcels.accepted'));
        });

        it('confirms accepting a gift as a gift, and does nothing when the player says Not now', async () => {
            const acceptParcel = vi.fn().mockResolvedValue(null);
            await open({ acceptParcel }, { confirm: false });
            const confirm = confirmSpy();
            button('.answers button.accept')!.click();
            await settle();
            expect(confirm.mock.calls[0][0].body).toBe(
                `${say('story.market.parcels.accepting.gift', { who: 'Team Brine', offer: ARRIVES })} ${say('story.market.parcels.fee.received', FEE_PARAMS)}`,
            );
            expect(acceptParcel).not.toHaveBeenCalled();
        });

        it('confirms Decline by restating both sides and who with', async () => {
            const declineParcel = vi.fn().mockResolvedValue(parcel({ status: 'declined' }));
            await open({ declineParcel });
            const confirm = confirmSpy();
            button('.answers button.decline')!.click();
            await settle();
            const options = confirm.mock.calls[0][0];
            expect(options.title).toBe(enText('story.market.parcels.declining.title'));
            expect(options.body).toBe(
                say('story.market.parcels.declining.body', {
                    who: 'Team Brine',
                    offer: 'Oran Berry ×2 · 50 Poké',
                    ask: enText('story.market.parcels.side.empty'),
                }),
            );
            expect(declineParcel).toHaveBeenCalledWith(1);
            expect(notice()).toBe(enText('story.market.parcels.declined'));
        });

        it('confirms Take back on a sent parcel, and says what the Post said when it refuses', async () => {
            const cancelParcel = vi.fn().mockResolvedValue(null);
            await open({
                cancelParcel,
                refusal: () => ({ status: 409, code: 'parcel-gone', raw: 'parcel-gone' }),
            });
            const confirm = confirmSpy();
            await pick('sent');
            button('.answers button.take-back')!.click();
            await settle();
            const options = confirm.mock.calls[0][0];
            expect(options.title).toBe(enText('story.market.parcels.takingBack.title'));
            expect(options.body).toBe(
                say('story.market.parcels.takingBack.body', {
                    who: 'Player 52',
                    offer: 'Oran Berry ×2 · 50 Poké',
                    ask: enText('story.market.parcels.side.empty'),
                }),
            );
            expect(cancelParcel).toHaveBeenCalledWith(3);
            expect(notice()).toBe(enText('story.market.refusal.parcel-gone'));
        });

        it('offers no answer on a settled parcel, and no Accept to a frozen account', async () => {
            await open({}, { vault: { frozen: true } });
            expect(button('.answers button.accept')!.disabled).toBe(true);
            expect(button('.answers button.decline')!.disabled).toBe(false);
            expect(panelSub()).toContain(enText('story.market.detail.frozen'));
            cells()[2].click();
            await settle();
            expect(element.querySelectorAll('.answers button')).toHaveLength(0);
            expect(panelDesc()).toBe(enText('story.market.parcels.detail.closed'));
        });
    });

    describe('Send a parcel', () => {
        it('walks good → How many → Next → a friend → review → Send by keyboard alone', async () => {
            const compose = vi.fn().mockResolvedValue(parcel({ id: 9, fromId: 7, toId: 60 }));
            await open({ compose });
            const confirm = confirmSpy();
            const refresh = vi.spyOn(friends, 'refresh');
            await pick('send');

            // Step 1: the step header numbers it, and the good has no recipient yet.
            expect(field(header(), 'step')).toContain(enText('story.market.parcels.step.good'));
            expect(field(header(), 'get')).toContain(enText('story.market.parcels.gift'));
            await activate(cells()[0]);
            const qty = element.querySelector<HTMLElement>('.form lib-game-stepper.qty [role="spinbutton"]')!;
            expect(document.activeElement).toBe(qty);
            expect(qty.getAttribute('aria-valuenow')).toBe('1');
            expect(qty.getAttribute('aria-valuemax')).toBe('5');
            await press(qty, 'ArrowUp');
            await press(qty, 'ArrowUp');
            expect(field(header(), 'give')).toContain('Reviver Seed ×3');
            await press(qty, 'Enter');
            const next = button('.form button.next')!;
            expect(document.activeElement).toBe(next);
            pressActivationKey(next, 'Enter');
            await settle();

            // Step 2: the friends list is read again, the player's own ID is
            // said, and focus is on the first friend.
            expect(refresh).toHaveBeenCalled();
            expect(field(header(), 'step')).toContain(enText('story.market.parcels.step.who'));
            expect(element.querySelector('[data-field="own-id"]')!.textContent!.trim()).toBe(
                say('story.market.parcels.own.id', { id: 7 }),
            );
            const whoCells = cells();
            expect(whoCells.map(cell => cell.getAttribute('data-user'))).toEqual(['41', '60', 'other']);
            expect(whoCells[0].querySelector('.name')!.textContent!.trim()).toBe('Team Brine');
            expect(whoCells[0].querySelector('app-pokemon-icon')).not.toBeNull();
            expect(document.activeElement).toBe(whoCells[0]);
            await press(whoCells[0], 'ArrowRight');
            expect(document.activeElement).toBe(cells()[1]);
            expect(panelTitle()).toBe('Team Ember');
            expect(field(header(), 'with')).toContain('Team Ember');
            pressActivationKey(cells()[1], 'Enter');
            await settle();
            const choose = button('.form button.choose')!;
            expect(choose.textContent!.trim()).toBe(say('story.market.parcels.choose', { who: 'Team Ember' }));
            expect(document.activeElement).toBe(choose);
            pressActivationKey(choose, 'Enter');
            await settle();

            // Step 3: give the good ×3; get nothing, a gift; with the team.
            expect(field(header(), 'step')).toContain(enText('story.market.parcels.step.review'));
            expect(field(header(), 'give')).toContain('Reviver Seed ×3');
            expect(field(header(), 'get')).toContain(enText('story.market.parcels.gift'));
            expect(field(header(), 'with')).toContain('Team Ember');
            expect(field(header(), 'status')).toContain(enText('story.market.summary.review'));
            const sendButton = button('.review button.send')!;
            expect(document.activeElement).toBe(sendButton);
            // The parcel fee is said, and describes Send, before the press.
            const feeNote = element.querySelector('.review .fee')!;
            expect(feeNote.textContent!.trim()).toBe(
                say('story.market.parcels.fee.note', { percent: MARKET_CONFIG.parcelPokeFeeRate * 100 }),
            );
            expect(sendButton.getAttribute('aria-describedby')).toBe(feeNote.id);
            pressActivationKey(sendButton, 'Enter');
            await settle();

            expect(confirm).toHaveBeenCalledTimes(1);
            const options = confirm.mock.calls[0][0];
            expect(options.title).toBe(enText('story.market.parcels.confirm.title'));
            expect(options.body).toBe(
                say('story.market.parcels.confirm.gift', {
                    good: 'Reviver Seed ×3',
                    who: 'Team Ember',
                    expires: new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10),
                }),
            );
            expect(compose).toHaveBeenCalledWith({
                toUserId: 60,
                offer: { items: [{ itemId: 'reviver_seed', qty: 3 }], pokemonIds: [], poke: 0 },
                ask: { items: [], pokemonIds: [], poke: 0 },
            });
            expect(notice()).toBe(enText('story.market.parcels.ok'));
            // The parcel is on Sent now, and the next one starts afresh.
            expect(toggle('sent').getAttribute('aria-pressed')).toBe('true');
            await pick('send');
            expect(field(header(), 'step')).toContain(enText('story.market.parcels.step.good'));
        });

        it('takes a typed Player ID when the team is not a friend, and refuses the player’s own', async () => {
            const compose = vi.fn().mockResolvedValue(parcel({ id: 9, fromId: 7, toId: 52 }));
            await open({ compose }, { friends: friendsStub([]) });
            await pick('send');
            button('.form button.next')!.click();
            await settle();

            expect(element.querySelector('.friends-note')!.textContent!.trim()).toBe(
                enText('story.market.parcels.friends.none'),
            );
            const [other] = cells();
            expect(cells()).toHaveLength(1);
            expect(other.getAttribute('aria-label')).toBe(enText('story.market.parcels.other.cell'));
            await activate(other);
            const input = element.querySelector<HTMLInputElement>('input.player-id')!;
            expect(document.activeElement).toBe(input);
            const label = element.querySelector(`label[for="${input.id}"]`)!;
            expect(label.textContent!.trim()).toBe(enText('story.market.parcels.other.label'));
            const choose = () => button('.form button.choose')!;
            expect(choose().disabled).toBe(true);

            const type = async (text: string) => {
                input.value = text;
                input.dispatchEvent(new Event('input'));
                await settle();
            };
            await type('7');
            expect(choose().disabled).toBe(true);
            expect(element.querySelector('.form .short')!.textContent!.trim()).toBe(enText('story.market.parcels.other.own'));
            expect(input.getAttribute('aria-invalid')).toBe('true');
            await type('5x');
            expect(element.querySelector('.form .short')!.textContent!.trim()).toBe(
                enText('story.market.parcels.other.invalid'),
            );
            await type('52');
            expect(element.querySelector('.form .short')).toBeNull();
            expect(choose().disabled).toBe(false);
            expect(choose().textContent!.trim()).toBe(say('story.market.parcels.choose', { who: 'Player 52' }));

            // Enter in the field chooses it.
            await press(input, 'Enter');
            expect(element.querySelector('.review')).not.toBeNull();
            expect(field(header(), 'with')).toContain('Player 52');
            button('.review button.send')!.click();
            await settle();
            expect(compose).toHaveBeenCalledWith({
                toUserId: 52,
                offer: { items: [{ itemId: 'reviver_seed', qty: 1 }], pokemonIds: [], poke: 0 },
                ask: { items: [], pokemonIds: [], poke: 0 },
            });
        });

        it('says the friends list is being read, and when the session has no Player ID yet', async () => {
            await open({}, { friends: friendsStub(null, true), userId: null });
            await pick('send');
            button('.form button.next')!.click();
            await settle();
            expect(element.querySelector('.friends-note')!.textContent!.trim()).toBe(
                enText('story.market.parcels.friends.loading'),
            );
            expect(element.querySelector('[data-field="own-id"]')!.textContent!.trim()).toBe(
                enText('story.market.parcels.own.unknown'),
            );
        });

        it('goes back a step from review, and keeps the parcel where it was across a tab switch', async () => {
            await open();
            await pick('send');
            button('.form button.next')!.click();
            await settle();
            button('.form button.choose')!.click();
            await settle();
            expect(element.querySelector('.review')).not.toBeNull();

            tab(element, 'vault').click();
            await settle();
            tab(element, 'parcels').click();
            await settle();
            expect(toggle('send').getAttribute('aria-pressed')).toBe('true');
            expect(element.querySelector('.review')).not.toBeNull();
            expect(store().summary()!.with).toBe('Team Brine');

            button('.review button.back-who')!.click();
            await settle();
            expect(field(header(), 'step')).toContain(enText('story.market.parcels.step.who'));
            button('.who-head button.back-good')!.click();
            await settle();
            expect(field(header(), 'step')).toContain(enText('story.market.parcels.step.good'));
        });

        it('takes B and Escape for one step back, to the good, which gives them back to the Post', async () => {
            await open();
            const claims: DialogInputClaim[] = [];
            vi.spyOn(TestBed.inject(DialogService), 'claimInput').mockImplementation(claim => {
                claims.push(claim);
                return () => void claims.splice(claims.indexOf(claim), 1);
            });
            // The pane's own claim (back to its tile) has no Escape: it answers that itself.
            const page = () => claims.filter(claim => claim.escape);
            await pick('send');
            expect(page()).toHaveLength(0);
            button('.form button.next')!.click();
            await settle();
            button('.form button.choose')!.click();
            await settle();
            expect(element.querySelector('.review')).not.toBeNull();
            expect(page()).toHaveLength(1);
            page()[0].cancel();
            await settle();
            expect(field(header(), 'step')).toContain(enText('story.market.parcels.step.who'));
            page()[0].cancel();
            await settle();
            expect(field(header(), 'step')).toContain(enText('story.market.parcels.step.good'));
            expect(page()).toHaveLength(0);
        });

        it('says "Not sent" when the Post refuses the parcel', async () => {
            await open({ compose: vi.fn().mockResolvedValue(null) });
            await pick('send');
            button('.form button.next')!.click();
            await settle();
            button('.form button.choose')!.click();
            await settle();
            button('.review button.send')!.click();
            await settle();
            expect(notice()).toBe(enText('story.market.parcels.fail'));
            expect(field(header(), 'status')).toContain(enText('story.market.parcels.summary.notSent'));
        });

        it('lets a frozen account look but not send', async () => {
            await open({}, { vault: { frozen: true } });
            await pick('send');
            expect(button('.form button.next')!.disabled).toBe(true);
            expect(element.querySelector('.form lib-game-stepper')).toBeNull();
            expect(panelSub()).toContain(enText('story.market.detail.frozen'));
        });

        it('says how goods reach the vault when there is nothing to send', async () => {
            await open({}, { vault: { items: [] } });
            await pick('send');
            expect(element.querySelector('.grid .cell.empty')!.textContent!.trim()).toBe(
                enText('story.market.parcels.empty.goods'),
            );
        });
    });
});
