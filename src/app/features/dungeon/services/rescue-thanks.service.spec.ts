import type { HttpRequest } from '@angular/common/http';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { TranslationService } from '@singularity/ngx-utils';
import { RESCUE_THANKS_KEEP_DAYS } from '@singularity/pmd-contracts';
import type { RescueThanks, RescueThanksGift } from '@singularity/pmd-contracts';
import { enInstant } from '../../../../testing/en-pack';
import { esInstant } from '../../../../testing/es-pack';
import { FakeAccountRestriction } from '../../../../testing/fake-account-restriction';
import { FakePartyGoods } from '../../../../testing/fake-party-goods';
import { servePmdApi, type PmdApiAnswer } from '../../../../testing/pmd-api-testing';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { DatabaseService } from '../../../core/services/database/database.service';
import type { PmdProfile } from '../../../core/services/database/database.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { ItemGrantService } from '../../../core/services/grant/item-grant.service';
import type { GrantRequest, GrantResult } from '../../../core/services/grant/item-grant.service';
import { SaveService } from '../../../core/services/save/save.service';
import type { ProfileMutation } from '../../../core/services/save/save.service';
import { RewardSceneService } from '../../story/services/reward-scene.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { RescueThanksService } from './rescue-thanks.service';
import type { RescueRewardData } from '../ui/dialog/rescue-reward-dialog/rescue-reward-dialog.component';

const NOW = '2026-10-16T12:00:00.000Z';
const OTHER_REQUEST = '0b8a1c5e-6f0f-4e43-9d4b-1c2f0a9e7d11';

/** The save, as far as thank-yous reach into it: the profile, the bag, storage. */
class FakeSave {
    profile: PmdProfile = { id: 'local', teamName: 'Lampkeepers', money: 500, rankPoints: 0, storyFlags: {}, updatedAt: NOW };
    readonly bag = new Map<string, { qty: number; stickyQty: number }>();
    readonly storage = new Map<string, number>();
    /** Fail this many bag removals (a write that did not land). */
    failRemovals = 0;

    async getProfile(): Promise<PmdProfile> {
        return structuredClone(this.profile);
    }

    async mutateProfile<T>(mutate: (current: PmdProfile) => ProfileMutation<T>): Promise<T> {
        const { patch, result } = mutate(structuredClone(this.profile));
        if (Object.keys(patch).length > 0) this.profile = { ...this.profile, ...structuredClone(patch) };
        return result;
    }

    async getBag() {
        return [...this.bag].filter(([, row]) => row.qty > 0).map(([itemId, row]) => ({ itemId, ...row }));
    }

    async getStorage() {
        return [...this.storage].map(([itemId, qty]) => ({ itemId, qty, lockedQty: 0 }));
    }

    async removeFromBag(itemId: string, qty = 1): Promise<boolean> {
        if (this.failRemovals > 0) {
            this.failRemovals--;
            return false;
        }
        const row = this.bag.get(itemId);
        if (!row || row.qty - row.stickyQty < qty) return false;
        row.qty -= qty;
        return true;
    }

    async consumeFromStorage(itemId: string, qty = 1): Promise<boolean> {
        const held = this.storage.get(itemId) ?? 0;
        if (held < qty) return false;
        this.storage.set(itemId, held - qty);
        return true;
    }

    put(itemId: string, qty: number, stickyQty = 0): void {
        this.bag.set(itemId, { qty, stickyQty });
    }

    qty(itemId: string): number {
        return this.bag.get(itemId)?.qty ?? 0;
    }

    journal(): Record<string, { phase: string; direction: string }> {
        return (this.profile.rescueThanksJournal ?? {}) as Record<string, { phase: string; direction: string }>;
    }
}

/** The grant ledger's once-per-id rule, placing into the fake bag. */
class FakeGrants {
    readonly settled = new Map<string, GrantResult>();
    readonly calls: string[] = [];
    constructor(private readonly save: FakeSave) {}

    async grant(request: GrantRequest): Promise<GrantResult> {
        this.calls.push(request.id);
        if (this.settled.has(request.id)) return 'already-granted';
        const row = this.save.bag.get(request.itemId);
        this.save.put(request.itemId, (row?.qty ?? 0) + 1, row?.stickyQty ?? 0);
        this.settled.set(request.id, 'bag');
        return 'bag';
    }

    async outcomeOf(id: string): Promise<GrantResult | null> {
        return this.settled.get(id) ?? null;
    }
}

interface Sent {
    jobId: number;
    gift: RescueThanksGift;
    requestId: string;
}

/** api-time's four thank-you routes, in memory. */
class FakeServer {
    readonly calls: string[] = [];
    readonly sends: Sent[] = [];
    /** What the next POST answers: accept, refuse with a code, or no answer. */
    sendAnswer: 'accept' | 'already-thanked' | 'bad-gift' | 'offline' = 'accept';
    /** The receipt GET answers with; `ours` = the last send's own. */
    receipt: 'none' | 'ours' | 'other' = 'none';
    pending: RescueThanks[] = [];
    /** Fail this many collects with a 500. */
    collectFailures = 0;
    readonly collected = new Set<number>();
    /** Bag qty of oran_berry when each POST arrived. */
    readonly bagAtSend: number[] = [];

    constructor(private readonly save: FakeSave) {}

    /** Answers one request the service sent (`servePmdApi`). */
    readonly answer = (request: HttpRequest<unknown>): PmdApiAnswer | 'offline' => {
        const path = request.urlWithParams.replace(/^.*\/api/, '');
        const method = request.method;
        this.calls.push(`${method} ${path}`);
        const body = request.body as { gift: RescueThanksGift; requestId: string } | null;
        let match: RegExpMatchArray | null;
        if (method === 'POST' && body?.requestId) this.lastRequestId = body.requestId;
        if (method === 'POST' && (match = path.match(/^\/pmd\/rescues\/(\d+)\/thanks$/))) {
            this.bagAtSend.push(this.save.qty('oran_berry'));
            if (this.sendAnswer === 'offline') return 'offline';
            if (!body) return answer(400, { code: 'bad-gift' });
            if (this.sendAnswer !== 'accept') return answer(this.sendAnswer === 'bad-gift' ? 400 : 409, { code: this.sendAnswer, message: 'no' });
            const sent = { jobId: Number(match[1]), gift: body.gift, requestId: body.requestId };
            this.sends.push(sent);
            return answer(201, { jobId: sent.jobId, thanksId: 100 + this.sends.length, requestId: sent.requestId, gift: sent.gift });
        }
        if (method === 'GET' && (match = path.match(/^\/pmd\/rescues\/(\d+)\/thanks$/))) {
            if (this.receipt === 'none') return answer(200, { receipt: null });
            const last = this.sends.at(-1);
            const requestId = this.receipt === 'ours' ? (last?.requestId ?? this.lastRequestId) : OTHER_REQUEST;
            return answer(200, { receipt: { jobId: Number(match[1]), thanksId: 55, requestId, gift: last?.gift ?? { kind: 'poke', amount: 1 } } });
        }
        if (method === 'GET' && path === '/pmd/rescues/thanks/pending') {
            return answer(200, { thanks: this.pending.filter(thanks => !this.collected.has(thanks.id)) });
        }
        if (method === 'POST' && (match = path.match(/^\/pmd\/rescues\/thanks\/(\d+)\/collect$/))) {
            if (this.collectFailures > 0) {
                this.collectFailures--;
                return answer(500, {});
            }
            const thanks = this.pending.find(row => row.id === Number(match![1]));
            if (!thanks) return answer(404, {});
            this.collected.add(thanks.id);
            return answer(200, thanks);
        }
        return answer(404, {});
    };

    /** The requestId of the last POST, even one that got no answer. */
    lastRequestId = '';
}

function answer(status: number, body: unknown): PmdApiAnswer {
    return { status, body };
}

describe('RescueThanksService', () => {
    let save: FakeSave;
    let grants: FakeGrants;
    let server: FakeServer;
    let goods: FakePartyGoods;
    let restriction: FakeAccountRestriction;
    let service: RescueThanksService;
    let http: HttpTestingController;
    /** `work`, with the fake server answering every request it makes. */
    const served = <T>(work: Promise<T>) => servePmdApi(http, work, server.answer);
    const markDirty = vi.fn();
    const play = vi.fn(async () => ({ granted: true, accepted: [] }));
    const open = vi.fn();
    let signedIn = true;
    /** The pack the player reads. */
    let instant = enInstant;

    beforeEach(() => {
        save = new FakeSave();
        grants = new FakeGrants(save);
        server = new FakeServer(save);
        goods = new FakePartyGoods();
        restriction = new FakeAccountRestriction();
        signedIn = true;
        instant = enInstant;
        markDirty.mockReset();
        play.mockClear();
        open.mockReset();
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: PmdAuthService,
                    useValue: { isSignedIn: () => signedIn, accountVersion: 1, renewSession: async () => false },
                },
                { provide: DatabaseService, useValue: { saveGeneration: 1 } },
                { provide: SaveService, useValue: save },
                goods.provider(),
                restriction.provider(),
                { provide: ItemGrantService, useValue: grants },
                { provide: SyncService, useValue: { markDirty } },
                { provide: DialogService, useValue: { open } },
                { provide: RewardSceneService, useValue: { play } },
                { provide: TranslationService, useValue: { instant: (key: string, params?: Record<string, unknown>) => instant(key, params) } },
            ],
        });
        service = TestBed.inject(RescueThanksService);
        http = TestBed.inject(HttpTestingController);
    });

    afterEach(() => http.verify());

    describe('sending (the rescued player)', () => {
        it('sends a picked item and takes it from the bag only after the server accepted it', async () => {
            save.put('oran_berry', 2);

            const outcome = await served(service.send(7, { kind: 'item', itemId: 'oran_berry' }));

            expect(outcome).toEqual({ kind: 'sent', gift: { kind: 'item', itemId: 'oran_berry' } });
            expect(server.sends).toEqual([{ jobId: 7, gift: { kind: 'item', itemId: 'oran_berry' }, requestId: expect.stringMatching(/^[0-9a-f-]{36}$/) }]);
            // Still both berries while the request was in flight
            expect(server.bagAtSend).toEqual([2]);
            expect(save.qty('oran_berry')).toBe(1);
            const [key] = Object.keys(save.journal());
            expect(key).toBe(`send:7:${server.sends[0].requestId}`);
            expect(save.journal()[key]).toMatchObject({ phase: 'debited', thanksId: 101, itemDebit: { bagRowId: 'oran_berry', beforeQty: 2, afterQty: 1 } });
            expect(markDirty).toHaveBeenCalled();
        });

        it('sends Poké up to the cap, debiting the purse in the same write as the journal', async () => {
            expect(await served(service.send(7, { kind: 'poke', amount: 200 }))).toEqual({ kind: 'sent', gift: { kind: 'poke', amount: 200 } });
            expect(save.profile.money).toBe(300);
            expect(Object.values(save.journal())[0]).toMatchObject({ phase: 'debited' });

            // Over the cap, or more than the purse holds: refused before any request
            save.profile.money = 5_000;
            expect(await served(service.send(8, { kind: 'poke', amount: 1_001 }))).toEqual({ kind: 'not-owned' });
            save.profile.money = 10;
            expect(await served(service.send(9, { kind: 'poke', amount: 11 }))).toEqual({ kind: 'not-owned' });
            expect(server.sends).toHaveLength(1);
        });

        it('says already-thanked and keeps the item when another send holds the job', async () => {
            save.put('oran_berry', 1);
            server.sendAnswer = 'already-thanked';
            server.receipt = 'other';

            expect(await served(service.send(7, { kind: 'item', itemId: 'oran_berry' }))).toEqual({ kind: 'refused', code: 'already-thanked' });
            expect(save.qty('oran_berry')).toBe(1);
            expect(save.journal()).toEqual({});
        });

        it('reads already-thanked on a retry of its OWN lost send as sent', async () => {
            save.put('oran_berry', 1);
            server.sendAnswer = 'already-thanked';
            server.receipt = 'ours';

            expect(await served(service.send(7, { kind: 'item', itemId: 'oran_berry' }))).toMatchObject({ kind: 'sent' });
            expect(save.qty('oran_berry')).toBe(0);
        });

        it('says bad-gift and keeps the item', async () => {
            save.put('oran_berry', 1);
            server.sendAnswer = 'bad-gift';

            expect(await served(service.send(7, { kind: 'item', itemId: 'oran_berry' }))).toEqual({ kind: 'refused', code: 'bad-gift' });
            expect(save.qty('oran_berry')).toBe(1);
            expect(save.journal()).toEqual({});
        });

        it('keeps the item when the server cannot be reached, and finishes the send next visit', async () => {
            save.put('oran_berry', 1);
            server.sendAnswer = 'offline';

            expect(await served(service.send(7, { kind: 'item', itemId: 'oran_berry' }))).toEqual({ kind: 'unavailable' });
            expect(save.qty('oran_berry')).toBe(1);
            const [intent] = Object.values(save.journal());
            expect(intent).toMatchObject({ direction: 'send', phase: 'intent' });
            // No second gift over one the server may hold
            expect(await served(service.send(7, { kind: 'poke', amount: 10 }))).toEqual({ kind: 'unavailable' });
            expect(server.calls.filter(call => call.startsWith('POST'))).toHaveLength(1);

            // Next town visit: the server never got it, so the same gift goes
            // again under the same requestId, and only then leaves the bag.
            const requestId = server.lastRequestId;
            server.sendAnswer = 'accept';
            await served(service.recoverSends());
            expect(server.sends).toEqual([{ jobId: 7, gift: { kind: 'item', itemId: 'oran_berry' }, requestId }]);
            expect(save.qty('oran_berry')).toBe(0);
            expect(Object.values(save.journal())[0]).toMatchObject({ phase: 'debited' });
        });

        it('recovers a send whose answer was lost from the receipt, without sending again', async () => {
            server.sendAnswer = 'offline';
            await served(service.send(7, { kind: 'poke', amount: 40 }));
            expect(save.profile.money).toBe(500);

            server.receipt = 'ours';
            await served(service.recoverSends());
            expect(server.calls.filter(call => call.startsWith('POST'))).toHaveLength(1);
            expect(save.profile.money).toBe(460);
        });

        it('resumes an item debit cut off between the journal and the bag by reading the stack', async () => {
            save.put('oran_berry', 3);
            save.failRemovals = 1;

            await served(service.send(7, { kind: 'item', itemId: 'oran_berry' }));
            expect(save.qty('oran_berry')).toBe(3);
            expect(Object.values(save.journal())[0]).toMatchObject({ phase: 'debiting' });

            await served(service.recoverSends());
            await served(service.recoverSends());
            expect(save.qty('oran_berry')).toBe(2);
            expect(Object.values(save.journal())[0]).toMatchObject({ phase: 'debited' });
        });

        it('offers the gifts the bag can give and the purse, and nothing for a job already thanked', async () => {
            save.put('oran_berry', 3, 1);
            save.put('apple_red', 1, 1); // stuck: not spendable
            open.mockReturnValue({ closed: of('skipped') });

            await served(service.offer(7, 'Brave Charizard #4821'));
            const data = open.mock.calls[0][1].data as RescueRewardData;
            expect(data.rescuerName).toBe('Brave Charizard #4821');
            expect(data.options).toEqual([{ itemId: 'oran_berry', name: 'Oran Berry', count: 2, bag: 2, storage: 0 }]);
            expect(data).toMatchObject({ money: 500, bank: 0, pokeCap: 1_000, offered: null });

            await served(data.send({ kind: 'poke', amount: 1 }));
            open.mockClear();
            expect(await served(service.offer(7, null))).toBe('skipped');
            expect(open).not.toHaveBeenCalled();
        });

        it('offers a restricted account nothing to pick, and says so', async () => {
            save.put('oran_berry', 2);
            save.profile.money = 500;
            restriction.on.set(true);
            open.mockReturnValue({ closed: of('skipped') });
            await served(service.offer(7, null));
            expect(open.mock.calls[0][1].data).toMatchObject({ options: [], money: 0, bank: 0, restricted: true });
        });

        // Owner 2026-12-02: rescued, he had "nothing in your bag or purse".
        // The carried bag is still in the frozen run when this asks, and the
        // home bag was emptied into that run, so the picker reads storage and
        // the bank too.
        it('offers storage and the bank, not only what is carried', async () => {
            save.storage.set('max_elixir', 2);
            save.storage.set('oran_berry', 1);
            save.put('oran_berry', 1);
            save.profile = { ...save.profile, money: 0, bankMoney: 800 };
            open.mockReturnValue({ closed: of('skipped') });

            await served(service.offer(7, null, 'joy_seed'));
            const data = open.mock.calls[0][1].data as RescueRewardData;
            expect(data.options).toEqual([
                { itemId: 'oran_berry', name: 'Oran Berry', count: 2, bag: 1, storage: 1 },
                { itemId: 'max_elixir', name: 'Max Elixir', count: 2, bag: 0, storage: 2 },
            ]);
            expect(data).toMatchObject({ money: 0, bank: 800, offered: 'Joy Seed' });
        });

        it('names what can be given in Spanish, and still sends the id', async () => {
            instant = esInstant;
            save.put('oran_berry', 1);
            open.mockReturnValue({ closed: of('skipped') });

            await served(service.offer(7, null, 'joy_seed'));
            const data = open.mock.calls[0][1].data as RescueRewardData;
            const berry = esInstant('item_names.id.oran_berry');
            expect(berry).not.toBe('Oran Berry');
            expect(data.options.map(option => option.name)).toEqual([berry]);
            expect(data.offered).toBe(esInstant('item_names.id.joy_seed'));

            await served(data.send({ kind: 'item', itemId: data.options[0].itemId }));
            expect(server.sends.map(sent => sent.gift)).toEqual([{ kind: 'item', itemId: 'oran_berry' }]);
            expect(JSON.stringify(save.journal())).not.toContain(berry);
        });

        it('prints the id of an offered item it does not know', async () => {
            open.mockReturnValue({ closed: of('skipped') });
            await served(service.offer(7, null, 'not_an_item'));
            expect((open.mock.calls[0][1].data as RescueRewardData).offered).toBe('not_an_item');
        });

        it('takes a storage gift from storage once the server accepted it', async () => {
            save.storage.set('max_elixir', 2);
            expect(await served(service.send(7, { kind: 'item', itemId: 'max_elixir' }))).toMatchObject({ kind: 'sent' });
            expect(save.storage.get('max_elixir')).toBe(1);
            expect(Object.values(save.journal())[0]).toMatchObject({
                phase: 'debited', itemDebit: { bagRowId: 'storage:max_elixir', beforeQty: 2, afterQty: 1 } });
        });

        it('takes a gift held in both from the bag first', async () => {
            save.put('oran_berry', 1);
            save.storage.set('oran_berry', 4);
            await served(service.send(7, { kind: 'item', itemId: 'oran_berry' }));
            expect(save.qty('oran_berry')).toBe(0);
            expect(save.storage.get('oran_berry')).toBe(4);
        });

        it('takes Poké from the purse first, the rest from the bank, in one write', async () => {
            save.profile = { ...save.profile, money: 50, bankMoney: 500 };
            expect(await served(service.send(7, { kind: 'poke', amount: 200 }))).toMatchObject({ kind: 'sent' });
            expect(save.profile).toMatchObject({ money: 0, bankMoney: 350 });
            // More than purse and bank together: refused before any request
            expect(await served(service.send(8, { kind: 'poke', amount: 351 }))).toEqual({ kind: 'not-owned' });
            expect(server.sends).toHaveLength(1);
        });

        it('does nothing signed out', async () => {
            signedIn = false;
            expect(await served(service.offer(7, null))).toBe('skipped');
            await served(service.recoverSends());
            expect(await served(service.receivePending())).toEqual([]);
            expect(open).not.toHaveBeenCalled();
            expect(server.calls).toEqual([]);
        });
    });

    describe('receiving (the rescuer)', () => {
        const thanks = (id: number, gift: RescueThanksGift): RescueThanks => ({
            id,
            jobId: 7,
            fromName: 'Brave Charizard #4821',
            teamName: 'Lampkeepers',
            gift,
            createdAt: NOW,
        });

        it('adds each pending thank-you on sync, collects it, and announces it', async () => {
            server.pending = [thanks(1, { kind: 'item', itemId: 'oran_berry' }), thanks(2, { kind: 'poke', amount: 75 })];

            const received = await served(service.receivePending());

            expect(received.map(entry => entry.thanksId)).toEqual([1, 2]);
            expect(save.qty('oran_berry')).toBe(1);
            expect(save.profile.money).toBe(575);
            expect(grants.calls).toEqual(['rescue-thanks:1']);
            expect([...server.collected]).toEqual([1, 2]);
            expect(save.journal()['receive:1']).toMatchObject({
                phase: 'collected',
                itemDelivery: { grantId: 'rescue-thanks:1', destination: 'bag', rowId: 'oran_berry', beforeQty: 0, afterQty: 1 },
            });

            await service.announce(received);
            expect(play).toHaveBeenCalledTimes(2);
            expect(play).toHaveBeenNthCalledWith(1, {
                thankers: [],
                narration: ['Brave Charizard #4821 of Lampkeepers sent you Oran Berry as thanks!'],
                rewards: [],
            });
            expect(play.mock.calls[1]).toEqual([expect.objectContaining({
                narration: ['Brave Charizard #4821 of Lampkeepers sent you 75 Poké as thanks!'],
            })]);
        });

        it('lists what each thank-you brought, and who sent it, once however often the collect is retried', async () => {
            server.pending = [thanks(1, { kind: 'item', itemId: 'oran_berry' }), thanks(2, { kind: 'poke', amount: 75 })];
            server.collectFailures = 1;
            await served(service.receivePending());
            await served(service.receivePending());
            expect(goods.recorded).toEqual([
                { how: 'thanks', item: 'oran_berry', count: 1, from: 'Lampkeepers' },
                { how: 'thanks', item: 'poke_money', count: 75, from: 'Lampkeepers' },
            ]);
        });

        it('leaves an item past the day’s limit on the server, says so once, and still adds Poké', async () => {
            goods.left = 1;
            server.pending = [
                thanks(1, { kind: 'item', itemId: 'oran_berry' }),
                thanks(2, { kind: 'item', itemId: 'apple_red' }),
                thanks(3, { kind: 'poke', amount: 75 }),
            ];
            const received = await served(service.receivePending());
            expect(received.map(entry => entry.thanksId)).toEqual([1, 3]);
            expect([...server.collected]).toEqual([1, 3]);
            expect(save.qty('apple_red')).toBe(0);
            expect(save.journal()['receive:2']).toBeUndefined();

            await service.announceHeld();
            await service.announceHeld();
            expect(play.mock.calls).toEqual([[expect.objectContaining({
                narration: [enInstant('story.rescue.thanks.held', { max: 50, count: 1 })],
            })]]);

            // A later day: the same gift arrives.
            goods.left = 50;
            server.pending = [thanks(2, { kind: 'item', itemId: 'apple_red' })];
            await served(service.receivePending());
            expect(save.qty('apple_red')).toBe(1);
            await service.announceHeld();
            expect(play).toHaveBeenCalledTimes(1);
        });

        it('never takes in an item a trade refuses, even from a sender whose game let it out', async () => {
            server.pending = [thanks(1, { kind: 'item', itemId: 'watering_can' }), thanks(2, { kind: 'item', itemId: 'grass_silk' })];
            expect(await served(service.receivePending())).toEqual([]);
            expect(grants.calls).toEqual([]);
            expect(goods.recorded).toEqual([]);
        });

        it('announces the gift in Spanish', async () => {
            instant = esInstant;
            server.pending = [thanks(1, { kind: 'item', itemId: 'oran_berry' })];
            await service.announce(await served(service.receivePending()));
            const gift = esInstant('item_names.id.oran_berry');
            expect(play.mock.calls).toEqual([[expect.objectContaining({
                narration: [esInstant('story.rescue.thanks.received', { fromName: 'Brave Charizard #4821', teamName: 'Lampkeepers', gift })],
            })]]);
        });

        it('adds a gift once when its collect fails and is retried', async () => {
            server.pending = [thanks(1, { kind: 'item', itemId: 'oran_berry' }), thanks(2, { kind: 'poke', amount: 75 })];
            server.collectFailures = 2;

            expect(await served(service.receivePending())).toEqual([]);
            expect(save.qty('oran_berry')).toBe(1);
            expect(save.profile.money).toBe(575);
            expect(save.journal()['receive:1'].phase).toBe('applied');

            // The server still lists both; the next pass only collects them
            const retried = await served(service.receivePending());
            expect(retried.map(entry => entry.thanksId)).toEqual([1, 2]);
            expect(save.qty('oran_berry')).toBe(1);
            expect(save.profile.money).toBe(575);
            expect(grants.calls).toEqual(['rescue-thanks:1']);

            // …and once collected, a third pass has nothing to do
            expect(await served(service.receivePending())).toEqual([]);
            expect(save.profile.money).toBe(575);
        });

        it('collects an applied gift the server stopped listing, and leaves a journal it cannot read alone', async () => {
            server.pending = [thanks(3, { kind: 'poke', amount: 10 })];
            server.collectFailures = 1;
            await served(service.receivePending());
            // The server collected it after all (the answer was lost), so the
            // pending list no longer names it: the journal's applied entry is
            // what gets it collected here, and the replay adds nothing.
            server.collected.add(3);
            expect((await served(service.receivePending())).map(entry => entry.thanksId)).toEqual([3]);
            expect(save.profile.money).toBe(510);

            save.profile.rescueThanksJournal = { garbage: { direction: 'sideways' } } as never;
            server.collected.clear();
            server.pending = [thanks(4, { kind: 'poke', amount: 10 })];
            expect(await served(service.receivePending())).toEqual([]);
            expect(save.profile.money).toBe(510);
        });

        it('prunes settled receipts past the keep window on a pass, and keeps the rest', async () => {
            const DAY_MS = 24 * 60 * 60 * 1000;
            const ago = (days: number) => new Date(Date.now() - days * DAY_MS).toISOString();
            const past = ago(RESCUE_THANKS_KEEP_DAYS + 1);
            const fresh = ago(1);
            const sendId = '6cc67019-fc4d-4e88-a080-1fc395a1a1f1';
            const intentId = '2f1d9a4e-8c3b-4d7a-9e6f-5a0b1c2d3e4f';
            const receipt = (id: number, updatedAt: string) => ({
                direction: 'receive', jobId: 7, thanksId: id, fromName: 'A', teamName: 'T',
                gift: { kind: 'poke', amount: 5 }, phase: 'collected', createdAt: past, updatedAt,
            });
            save.profile.rescueThanksJournal = {
                'receive:1': receipt(1, past),
                'receive:2': receipt(2, fresh),
                [`send:8:${sendId}`]: {
                    direction: 'send', jobId: 8, requestId: sendId, gift: { kind: 'poke', amount: 5 },
                    thanksId: 30, phase: 'debited', createdAt: past, updatedAt: past,
                },
                // Unfinished: kept however old
                [`send:9:${intentId}`]: {
                    direction: 'send', jobId: 9, requestId: intentId, gift: { kind: 'poke', amount: 5 },
                    thanksId: null, phase: 'intent', createdAt: past, updatedAt: past,
                },
            } as never;

            expect(await served(service.receivePending())).toEqual([]);

            expect(Object.keys(save.journal())).toEqual(['receive:2', `send:9:${intentId}`]);
            // No goods moved: the next push carries it
            expect(markDirty).not.toHaveBeenCalled();
        });

        it('writes nothing when no receipt is past the window, and leaves an unreadable journal alone', async () => {
            const journal = {
                'receive:1': {
                    direction: 'receive', jobId: 7, thanksId: 1, fromName: 'A', teamName: 'T',
                    gift: { kind: 'poke', amount: 5 }, phase: 'collected', createdAt: NOW, updatedAt: new Date().toISOString(),
                },
            };
            save.profile.rescueThanksJournal = journal as never;
            await served(service.receivePending());
            expect(save.profile.rescueThanksJournal).toBe(journal);

            const garbage = { 'receive:1': { direction: 'sideways', phase: 'collected', updatedAt: '2000-01-01T00:00:00.000Z' } };
            save.profile.rescueThanksJournal = garbage as never;
            await served(service.receivePending());
            expect(save.profile.rescueThanksJournal).toBe(garbage);
        });
    });
});
