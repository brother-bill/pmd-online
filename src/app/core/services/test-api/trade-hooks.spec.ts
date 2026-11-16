import { afterEach, describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { TestApiService } from './test-api.service';
import { TradeLedgerService } from '../../../features/multiplayer/services/trade-ledger.service';
import { TradePromptService } from '../../../features/multiplayer/services/trade-prompt.service';
import { TradeSessionService } from '../../../features/multiplayer/services/trade-session.service';
import type { BagRow, BagRowInput } from '../save/save.service';
import type { TradeView } from '../../../features/multiplayer/lib/trade/trade-machine';
import type {
    TradeLedgerRow,
    TradeMessage,
    TradeMessageKind,
    TradeRow,
} from '../../../features/multiplayer/lib/trade-protocol';

/** The trade half of `window.__pmdTestApi` (doc 54 TR-6). */
interface TradeHooks {
    tradeState(): Promise<{
        live: TradeView | null;
        ledger: TradeLedgerRow[];
        peers: { peerId: string; name: string }[];
        dropping: TradeMessageKind[];
    }>;
    tradeAsk(peerName: string): Promise<string>;
    tradeOffer(rows: TradeRow[]): Promise<TradeView | null>;
    tradeReady(): Promise<TradeView | null>;
    tradeDropIncoming(kinds: TradeMessageKind[]): TradeMessageKind[];
    seedBag(rows: TradeRow[]): Promise<BagRow[]>;
}

const testWindow = window as unknown as { __pmdTestApi?: TradeHooks };

afterEach(() => {
    delete testWindow.__pmdTestApi;
    vi.restoreAllMocks();
});

const VIEW = { id: 'trade-1', phase: 'open', myReady: false } as unknown as TradeView;
const ROW = { id: 'trade-1', role: 'requester', phase: 'escrowed' } as unknown as TradeLedgerRow;

/**
 * The installed API over fakes of what the trade hooks reach: the party
 * session (peers and the trade callback), the save's bag, and the three
 * trade services, resolved through the injector as the real hooks do.
 */
function setup() {
    const order: string[] = [];
    const live = signal<TradeView | null>(null);
    const trades = {
        live,
        idle: vi.fn(async () => {
            order.push('idle');
        }),
        offer: vi.fn(async (rows: readonly TradeRow[]) => {
            order.push(`offer ${JSON.stringify(rows)}`);
            live.set(VIEW);
        }),
        ready: vi.fn(async () => {
            order.push('ready');
            live.set({ ...VIEW, myReady: true });
        }),
    };
    const ledger = { rows: vi.fn(async () => [ROW]) };
    const prompt = { request: vi.fn(async (_peerId: string) => 'asked') };
    const received = vi.fn<(message: TradeMessage, from: string) => void>();
    const party = {
        peers: signal([
            { peerId: 'peer-b', name: 'Bravo' },
            { peerId: 'peer-c', name: 'Twin' },
            { peerId: 'peer-d', name: 'Twin' },
        ]),
        onTradeMessage: undefined as ((message: TradeMessage, from: string) => void) | undefined,
    };
    let bag: BagRow[] = [
        { itemId: 'oran_berry', qty: 7, stickyQty: 0 },
        { itemId: 'apple_red', qty: 2, stickyQty: 0 },
        { itemId: 'blast_seed', qty: 1, stickyQty: 1 },
    ];
    const save = {
        getBag: vi.fn(async () => bag.map(row => ({ ...row }))),
        setBag: vi.fn(async (entries: BagRowInput[]) => {
            bag = entries
                .filter(e => e.qty > 0)
                .map(e => ({ itemId: e.itemId, qty: e.qty, stickyQty: e.stickyQty ?? 0 }));
        }),
    };
    const services = new Map<unknown, unknown>([
        [TradeSessionService, trades],
        [TradeLedgerService, ledger],
        [TradePromptService, prompt],
    ]);
    const injector = {
        get: vi.fn((token: unknown) => {
            // The trade session's constructor is what sets the party
            // callback the drop hook wraps.
            if (token === TradeSessionService && !party.onTradeMessage) party.onTradeMessage = received;
            return services.get(token);
        }),
    };

    const service = Object.create(TestApiService.prototype) as TestApiService;
    Object.assign(service, {
        session: party,
        save,
        injector,
        tradeDropKinds: new Set<TradeMessageKind>(),
        tradeDropInstalled: false,
        installEventLogs: vi.fn().mockResolvedValue(undefined),
    });
    service.install();
    const api = testWindow.__pmdTestApi;
    if (!api) throw new Error('Test API was not installed');
    return { api, trades, ledger, prompt, party, received, save, injector, order };
}

describe('__pmdTestApi trade hooks (doc 54 TR-6)', () => {
    it('resolves no trade service at install', () => {
        const { injector } = setup();
        expect(injector.get).not.toHaveBeenCalled();
    });

    it('tradeState reads the live view and the ledger once the session is idle', async () => {
        const { api, trades, ledger } = setup();
        trades.live.set(VIEW);
        const state = await api.tradeState();
        expect(trades.idle).toHaveBeenCalledTimes(1);
        expect(ledger.rows).toHaveBeenCalledTimes(1);
        expect(state).toEqual({
            live: VIEW,
            ledger: [ROW],
            peers: [
                { peerId: 'peer-b', name: 'Bravo' },
                { peerId: 'peer-c', name: 'Twin' },
                { peerId: 'peer-d', name: 'Twin' },
            ],
            dropping: [],
        });
    });

    it('tradeAsk presses the Trade button for the one member with that name', async () => {
        const { api, prompt, trades } = setup();
        await expect(api.tradeAsk('Bravo')).resolves.toBe('asked');
        expect(prompt.request).toHaveBeenCalledWith('peer-b');
        expect(trades.idle).toHaveBeenCalled();
    });

    it('tradeAsk sends nothing for a name that names nobody, or two members', async () => {
        const { api, prompt } = setup();
        await expect(api.tradeAsk('Nobody')).resolves.toBe('absent');
        await expect(api.tradeAsk('Twin')).resolves.toBe('ambiguous');
        expect(prompt.request).not.toHaveBeenCalled();
    });

    it('tradeOffer and tradeReady act on the live trade and answer its view after the chain settles', async () => {
        const { api, order } = setup();
        await expect(api.tradeOffer([['oran_berry', 3]])).resolves.toEqual(VIEW);
        await expect(api.tradeReady()).resolves.toEqual({ ...VIEW, myReady: true });
        expect(order).toEqual(['offer [["oran_berry",3]]', 'idle', 'ready', 'idle']);
    });

    it('tradeDropIncoming loses the named kinds before the trade session sees them, until cleared', async () => {
        const { api, party, received } = setup();
        const give = { k: 'give', id: 'trade-1', h: 1 } as unknown as TradeMessage;
        const take = { k: 'take', id: 'trade-1', h: 1, rk: 'key' } as unknown as TradeMessage;

        expect(api.tradeDropIncoming(['give'])).toEqual(['give']);
        party.onTradeMessage?.(give, 'peer-b');
        party.onTradeMessage?.(take, 'peer-b');
        expect(received.mock.calls).toEqual([[take, 'peer-b']]);
        expect((await api.tradeState()).dropping).toEqual(['give']);

        // A second call replaces the set rather than wrapping twice.
        expect(api.tradeDropIncoming([])).toEqual([]);
        party.onTradeMessage?.(give, 'peer-c');
        expect(received.mock.calls).toEqual([
            [take, 'peer-b'],
            [give, 'peer-c'],
        ]);
    });

    it('seedBag sets each listed count exactly and leaves every other stack alone', async () => {
        const { api } = setup();
        const bag = await api.seedBag([
            ['oran_berry', 5],
            ['apple_red', 0],
            ['blue_gummi', 2],
        ]);
        const byId = new Map(bag.map(row => [row.itemId, row]));
        expect(byId.get('oran_berry')).toEqual({ itemId: 'oran_berry', qty: 5, stickyQty: 0 });
        expect(byId.has('apple_red')).toBe(false);
        expect(byId.get('blue_gummi')).toEqual({ itemId: 'blue_gummi', qty: 2, stickyQty: 0 });
        // Unlisted, so its stuck copy stays stuck.
        expect(byId.get('blast_seed')).toEqual({ itemId: 'blast_seed', qty: 1, stickyQty: 1 });
    });
});
