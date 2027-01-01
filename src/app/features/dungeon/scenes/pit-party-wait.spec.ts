import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { enNode } from '../../../../testing/en-pack';
import { useBagLimits } from '../../../../testing/bag-limits-switch';
import { deliver, FloorNet, holdQueue, type NetClient } from '../../../../testing/floor-net';
import { storageAfter, type RestockItem, type RestockMoves } from '../../../core/services/save/pit-restock';
import { BALANCE } from '../../../shared/config/balance.config';
import type { ItemStack } from '../../../shared/lib/items/item-stacking';
import { translateLine, type LogLine } from '../../../shared/lib/log-line/log-line';
import { toLogLine } from '../../../shared/lib/log-line/log-line-model';
import { FLOOR_SWEEP_INTERVAL_MS } from '../../multiplayer/lib/protocol';
import { FloorWaitService } from '../services/floor-wait/floor-wait.service';
import { DungeonScene } from './dungeon.scene';

/**
 * The party waits on a Pit floor for an open move decision (doc 97 §5.1,
 * §5.2, §5.5), on two and three clients at once: the REAL scene's stairs vote
 * and forget prompt, over real floor syncs (`floor-net.ts`). The counter is
 * the scene's own `decide`, which both decisions go through.
 */
const FLOOR = 24;
const VOTE = BALANCE.stairsVoteMs;
const SETTLE = BALANCE.partyLeave.decisionSettleMs;

type Call = (...args: unknown[]) => unknown;
const call = (target: object, method: string, ...args: unknown[]) =>
    ((Object.getPrototypeOf(target) as Record<string, Call>)[method]).call(target, ...args);

function t(key: string, params: Record<string, string | number> = {}): string {
    const row = enNode(key);
    return typeof row === 'string' ? row.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params[name])) : key;
}

interface Player {
    readonly net: NetClient;
    readonly scene: object & { stairsVote: unknown; detourPending?: string };
    readonly log: string[];
    /** The waiting screen of a player who left the floor first. */
    readonly screen: FloorWaitService;
    /** When this client left a floor, and by which stairs. */
    readonly left: { at: number; by: string | undefined }[];
    /** The forget prompt on screen, if any. */
    prompt: Subject<unknown> | null;
    /** Take the stairs. */
    stairs(): void;
    /** Open the question of which move to forget; resolves with its answer. */
    ask(): Promise<string | null>;
    answer(move: string | null): void;
    /** Walk up to Kangaskhan; resolves once she is done with them. */
    restock(): Promise<unknown>;
    /** Confirm these at her dialog. */
    take(...picks: RestockItem[]): void;
    /** Confirm a restock both ways. */
    confirm(moves: RestockMoves): void;
    /** Their own run bag and storage, and the floor their restock was used on. */
    bag: ItemStack[];
    stored: RestockItem[];
    restocked: number;
    /** When this player last pressed anything (`Date.now()`); they are there by default. */
    pressedAt: () => number;
    /** What their own dialog says of the wait. */
    dialogSays: string | null;
    /** Wire the floor's callbacks, as the scene does once it has started. */
    hook: () => void;
}

describe('the party waits for an open move decision', () => {
    let net: FloorNet;
    const waits = (player: Player) => player.log.filter(line => /choose a move/.test(line));

    beforeEach(() => {
        vi.useFakeTimers();
        TestBed.configureTestingModule({});
        net = new FloorNet();
    });
    afterEach(() => {
        net.stop();
        vi.clearAllTimers();
        vi.useRealTimers();
    });

    function player(id: string, { old = false, pit = true }: { old?: NetClient['old']; pit?: boolean } = {}): Player {
        const client = net.add(id, FLOOR, old);
        const log: string[] = [];
        const left: Player['left'] = [];
        const session = Object.assign(client.session, {
            onStairsVote: undefined as Call | undefined,
            onStairsReady: undefined as Call | undefined,
            updateLocalStatus: vi.fn(),
            proposeStairsVote: (floor: number, secret: number) => relay(to => to.onStairsVote?.({ floor, secret }, id)),
            signalStairsReady: (floor: number) => relay(to => to.onStairsReady?.({ floor }, id)),
        });
        const relay = (send: (to: typeof session) => void) => {
            for (const to of net.others(id)) queueMicrotask(() => to.here && send(to.session as typeof session));
        };
        const screen = new FloorWaitService();
        const self = { net: client, log, left, screen, prompt: null, pressedAt: () => Date.now(), dialogSays: null,
            bag: [], stored: [{ itemId: 'oran_berry', qty: 50 }], restocked: 0 } as unknown as Player;
        const scene = Object.assign(Object.create(DungeonScene.prototype) as Player['scene'], {
            scene: { isActive: () => true },
            session,
            floorSync: client.sync,
            partyVote: {},
            run: {
                isActive: () => true, isPit: () => pit, runSeed: () => 7,
                restockOpen: (floor: number) => self.restocked !== floor,
                restockedFloor: () => self.restocked,
                noteRestock: (floor: number) => void (self.restocked = floor),
            },
            // Her writes are `pit-restock.spec.ts`'s: here they always land
            saveService: {
                getStorage: async () => self.stored,
                getStorageCaps: async () => ({ kangaskhan: 50, home: 50, materials: 50, exclusive: 50 }),
                normalizeStorageOverflow: async () => undefined,
                openPitRestock: async (_ref: unknown, moves: RestockMoves) => {
                    const after = new Map(storageAfter([], moves).map(({ itemId, qty }) => [itemId, qty]));
                    for (const { itemId, qty } of storageAfter(self.stored, { ...moves, store: [] })) after.set(itemId, (after.get(itemId) ?? 0) + qty);
                    self.stored = [...after].map(([itemId, qty]) => ({ itemId, qty }));
                    return true;
                },
                settlePitRestock: async () => 'joined',
            },
            quicksaveRun: async () => true,
            crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
            dungeonTurnStore: {
                floorNumber: () => client.here?.floor,
                inventory: () => self.bag,
                bagCap: () => 28,
                restoreInventory: (bag: ItemStack[]) => void (self.bag = bag),
                floorArrivalItems: () => null,
                addMessage: (key: string | LogLine, params?: LogLine['params']) => void log.push(translateLine(toLogLine(key, params), t)),
            },
            dialogService: {
                open: () => {
                    const closed = new Subject<unknown>();
                    self.prompt = closed;
                    return { closed, close: (value: unknown) => settle(value) };
                },
            },
            inputDevice: { idleMs: () => Date.now() - self.pressedAt() },
            moveWaitNotice: { show: (line: LogLine | null) => void (self.dialogSays = line && translateLine(line, t)) },
            playerAdapter: { stats: { hp: 20 } },
            entityGrid: { remove: vi.fn(), getAllAllies: () => [] },
            stairsVote: null,
            waitingAtStairs: false,
            floorWaitScreen: screen,
            leavingQuestion: null,
            leavingQuestionBuild: 0,
            unfinishedFloorMissions: () => [],
            performFloorAdvance: vi.fn(async () => {
                left.push({ at: Date.now(), by: scene.detourPending });
                if (client.here) client.here = { ...client.here, floor: FLOOR + 1 };
                call(scene, 'retireLeavingQuestion');
                call(scene, 'clearStairsVote');
                (scene as unknown as { pitWait?: { stop(): void } }).pitWait?.stop();
                client.sync.stopFloor();
            }),
        });
        const settle = (value: unknown) => {
            const closed = self.prompt;
            self.prompt = null;
            closed?.next(value);
            closed?.complete();
        };
        Object.assign(self, {
            scene,
            stairs: () => void call(scene, 'leaveFloorByStairs'),
            ask: () => call(scene, 'promptMoveReplace', { id: 'leader', speciesName: 'Pikachu' }, 'Thunder', ['A', 'B', 'C', 'D']) as Promise<string | null>,
            answer: settle,
            restock: () => call(scene, 'openBazaarStall', 'restock') as Promise<unknown>,
            take: (...picks: RestockItem[]) => settle({ take: picks, store: [] }),
            confirm: (moves: RestockMoves) => settle(moves),
        });
        call(scene, 'wireStairsVote');
        self.hook = () => {
            const wait = () => call(scene, 'moveWait') as { review(): void; hear(peerId: string, note: number): void };
            client.sync.onPartyExit = () => wait().review();
            client.sync.onMoveWaitNote = (peerId, note) => wait().hear(peerId, note);
        };
        return self;
    }

    /** Everybody on one floor, wired after `startFloor` as the scene does. */
    function party(...made: (() => Player)[]): Player[] {
        const players = made.map(make => make());
        net.start();
        for (const p of players) p.hook();
        return players;
    }
    const three = () => party(() => player('aaa'), () => player('bbb'), () => player('ccc'));

    it('with nobody deciding the stairs work as they always did: together, at the countdown’s end, and nothing said', async () => {
        const start = Date.now();
        const all = three();
        all[1].stairs();
        await deliver();
        await vi.advanceTimersByTimeAsync(VOTE - 1);
        expect(all.map(p => p.left.length)).toEqual([0, 0, 0]);
        await vi.advanceTimersByTimeAsync(1);
        await deliver();
        expect(all.map(p => p.left.map(l => l.at))).toEqual([[start + VOTE], [start + VOTE], [start + VOTE]]);
        expect(all.flatMap(waits)).toEqual([]);
    });

    it.each([['the host', 0], ['a guest', 2]] as const)('%s choosing holds the party past the countdown for as long as they are there, and the answer lets it go at once', async (_who, at) => {
        const all = three();
        const chooser = all[at];
        const others = all.filter(p => p !== chooser);
        const asked = chooser.ask();
        await deliver();
        all[1].stairs();
        await deliver();
        expect(all.flatMap(waits), 'nothing is said while the countdown runs').toEqual([]);

        await vi.advanceTimersByTimeAsync(VOTE);
        await deliver();
        await vi.advanceTimersByTimeAsync(30 * 60_000);
        expect(all.map(p => p.left.length)).toEqual([0, 0, 0]);
        // Every 30 seconds, and never a time left: nothing is running.
        for (const p of others) {
            expect(new Set(waits(p))).toEqual(new Set([`Waiting for Team ${chooser.net.id} to choose a move.`]));
            expect(waits(p)).toHaveLength(1 + 60);
        }
        expect(new Set(waits(chooser))).toEqual(new Set(['Your party is waiting for you to choose a move.']));
        expect(waits(chooser)).toHaveLength(1 + 60);
        expect(chooser.prompt, 'the countdown never takes the question away').not.toBeNull();

        const answered = Date.now();
        chooser.answer('B');
        expect(await asked).toBe('B');
        await vi.advanceTimersByTimeAsync(SETTLE);
        await deliver();
        expect(all.map(p => p.left.map(l => l.at))).toEqual([[answered + SETTLE], [answered + SETTLE], [answered + SETTLE]]);
    });

    it('the waiting screen of whoever went first says who is choosing once the countdown is over, and goes with the floor', async () => {
        const [chooser, first, other] = three();
        const asked = chooser.ask();
        await deliver();
        first.stairs();
        await deliver();
        expect(first.screen.wait()).toMatchObject({ way: 'stairs', choosing: [], seconds: VOTE / 1000 });
        expect([chooser.screen.wait(), other.screen.wait()]).toEqual([null, null]);

        await vi.advanceTimersByTimeAsync(VOTE + SETTLE);
        await deliver();
        const held = first.screen.wait();
        expect(held?.seconds).toBeNull();
        expect(held?.choosing.map(line => translateLine(line, t))).toEqual(waits(first).slice(0, 1));

        chooser.answer(null);
        await asked;
        await vi.advanceTimersByTimeAsync(SETTLE * 2);
        await deliver();
        expect(first.left).toHaveLength(1);
        expect(first.screen.wait()).toBeNull();
    });

    it('a decision closed before the countdown ends changes nothing', async () => {
        const start = Date.now();
        const all = three();
        const asked = all[2].ask();
        await deliver();
        all[0].stairs();
        await vi.advanceTimersByTimeAsync(VOTE / 2);
        all[2].answer(null);
        expect(await asked).toBeNull();
        await vi.advanceTimersByTimeAsync(VOTE / 2);
        await deliver();
        expect(all.map(p => p.left.map(l => l.at))).toEqual([[start + VOTE], [start + VOTE], [start + VOTE]]);
        expect(all.flatMap(waits)).toEqual([]);
    });

    it('two are named in one line, a third who opens one later in a line of its own, and nobody twice', async () => {
        const all = [...party(() => player('aaa'), () => player('bbb'), () => player('ccc'), () => player('ddd'))];
        void all[1].ask();
        void all[2].ask();
        await deliver();
        all[0].stairs();
        await vi.advanceTimersByTimeAsync(VOTE);
        await deliver();
        expect(waits(all[0])).toEqual(['Waiting for Team bbb, Team ccc to choose a move.']);
        expect(waits(all[1])).toEqual([
            'Your party is waiting for you to choose a move.',
            'Waiting for Team ccc to choose a move.',
        ]);
        void all[3].ask();
        await deliver();
        expect(waits(all[0]).slice(1)).toEqual(['Waiting for Team ddd to choose a move.']);
        expect(waits(all[3])).toContain('Your party is waiting for you to choose a move.');
        // One of them answers and is asked again while the wait goes on.
        all[1].answer(null);
        await vi.advanceTimersByTimeAsync(SETTLE * 4);
        void all[1].ask();
        await vi.advanceTimersByTimeAsync(20_000);
        expect(waits(all[0])).toHaveLength(2);
        expect(all.map(p => p.left.length)).toEqual([0, 0, 0, 0]);
    });

    describe('a player who is away', () => {
        const LEFT = (s: number) => `Still waiting for Team ccc to choose a move. If they stay away, the choice closes in ${s}s.`;
        const LEFT_SELF = (s: number) =>
            `Your party is waiting for you to choose a move. With no input, the choice closes in ${s}s. Press or tap anything to keep it open.`;
        const PLAIN = 'Waiting for Team ccc to choose a move.';
        const PLAIN_SELF = 'Your party is waiting for you to choose a move.';
        const wait = (p: Player) => p.log.filter(line => /choose a move|closed by itself/.test(line));

        /** C is asked and has not pressed anything for an hour; the vote is over and the party waits. */
        async function waiting(at: number | (() => number) = Date.now() - 3_600_000) {
            const all = three();
            all[2].pressedAt = typeof at === 'number' ? () => at : at;
            const asked = all[2].ask();
            await deliver();
            all[0].stairs();
            await vi.advanceTimersByTimeAsync(VOTE);
            await deliver();
            return { all, asked };
        }

        it('is counted from the wait, told to everybody every 30 seconds, and the choice closes for nothing at two minutes', async () => {
            const { all, asked } = await waiting();
            for (const p of all) expect(p.left).toEqual([]);
            await vi.advanceTimersByTimeAsync(119_000);
            await deliver();
            expect(all[2].prompt).not.toBeNull();
            for (const p of all.slice(0, 2)) expect(wait(p)).toEqual([PLAIN, LEFT(90), LEFT(60), LEFT(30)]);
            expect(wait(all[2])).toEqual([PLAIN_SELF, LEFT_SELF(90), LEFT_SELF(60), LEFT_SELF(30)]);
            expect(all[2].dialogSays).toBe(LEFT_SELF(30));

            await vi.advanceTimersByTimeAsync(1_000 + SETTLE * 3);
            await deliver();
            expect(await asked, 'the old moves stay').toBeNull();
            const closed = 'Team ccc was away too long, so their choice closed by itself. Nothing was spent, and their moves stay the same.';
            for (const p of all.slice(0, 2)) expect(wait(p).slice(4)).toEqual([closed]);
            expect(wait(all[2]).slice(4)).toEqual([
                'You were away too long, so your choice closed by itself. Nothing was spent, and your moves stay the same.',
            ]);
            expect(all[2].dialogSays).toBeNull();
            expect(all.map(p => p.left.length)).toEqual([1, 1, 1]);
        });

        it('is not counted before the party waits', async () => {
            const all = three();
            all[2].pressedAt = () => 0;
            void all[2].ask();
            await vi.advanceTimersByTimeAsync(20 * 60_000);
            expect(all[2].prompt).not.toBeNull();
            expect(all.flatMap(wait)).toEqual([]);
        });

        it('back at the keys: the time left is taken back at once, and the two minutes start again', async () => {
            let pressed = 0;
            const { all } = await waiting(() => pressed);
            await vi.advanceTimersByTimeAsync(65_000);
            pressed = Date.now();
            await vi.advanceTimersByTimeAsync(1_000);
            await deliver();
            expect(wait(all[0])).toEqual([PLAIN, LEFT(90), LEFT(60), PLAIN]);
            expect(wait(all[2]).at(-1)).toBe(PLAIN_SELF);
            // Away again: counted from the press, whatever the beat of the lines is.
            await vi.advanceTimersByTimeAsync(118_000);
            await deliver();
            expect(all[2].prompt).not.toBeNull();
            expect(wait(all[0]).slice(4)).toEqual([LEFT(90), LEFT(60), LEFT(30)]);
            await vi.advanceTimersByTimeAsync(2_000);
            await deliver();
            expect(all.map(p => p.left.length)).toEqual([1, 1, 1]);
        });

        it('the next question of the same level-up closes with the first, not two minutes later', async () => {
            const { all, asked } = await waiting();
            const chain = asked.then(() => all[2].ask());
            await vi.advanceTimersByTimeAsync(121_000);
            await deliver();
            expect(await chain).toBeNull();
            expect(all.map(p => p.left.length)).toEqual([1, 1, 1]);
            expect(wait(all[0]).filter(line => /closed by itself/.test(line))).toHaveLength(1);
        });

        it('closes only the choice of the one who is away; the party goes on waiting for the other', async () => {
            const { all } = await waiting();
            void all[1].ask();
            await vi.advanceTimersByTimeAsync(5 * 60_000);
            await deliver();
            expect(all[2].prompt).toBeNull();
            expect(all[1].prompt).not.toBeNull();
            expect(all.map(p => p.left.length)).toEqual([0, 0, 0]);
            expect(wait(all[0]).at(-1)).toBe('Waiting for Team bbb to choose a move.');
        });

        it('works the same when the one who is away is the host', async () => {
            const all = three();
            all[0].pressedAt = () => 0;
            holdQueue(all[0].net);
            void all[0].ask();
            await deliver();
            all[1].stairs();
            await vi.advanceTimersByTimeAsync(VOTE + 121_000);
            await deliver();
            expect(all.map(p => p.left.length)).toEqual([1, 1, 1]);
            expect(wait(all[1]).filter(line => /closes in/.test(line))).toHaveLength(3);
        });
    });

    it('two moves learned on one level-up are one decision: the party does not leave between them', async () => {
        const all = three();
        const first = all[2].ask();
        await deliver();
        all[0].stairs();
        await vi.advanceTimersByTimeAsync(VOTE);
        await deliver();
        all[2].answer('A');
        await first;
        const second = all[2].ask();
        await vi.advanceTimersByTimeAsync(60_000);
        expect(all.map(p => p.left.length)).toEqual([0, 0, 0]);
        all[2].answer('B');
        await second;
        await vi.advanceTimersByTimeAsync(SETTLE);
        await deliver();
        expect(all.map(p => p.left.length)).toEqual([1, 1, 1]);
    });

    it.each(['room', 'bazaar', 'chamber'])('holds the %s detour too, and everybody takes the same one', async detour => {
        const all = three();
        const asked = all[1].ask();
        await deliver();
        void call(all[0].scene, 'leaveByDetour', detour);
        await vi.advanceTimersByTimeAsync(VOTE * 3);
        await deliver();
        expect(all.map(p => p.left.length)).toEqual([0, 0, 0]);
        all[1].answer(null);
        await asked;
        await vi.advanceTimersByTimeAsync(SETTLE);
        await deliver();
        expect(all.map(p => p.left.map(l => l.by))).toEqual([[detour], [detour], [detour]]);
    });

    it('a stairs prompt open on the host’s screen does not keep the word from the others', async () => {
        const all = three();
        holdQueue(all[0].net);
        all[1].stairs();
        await vi.advanceTimersByTimeAsync(VOTE);
        await deliver();
        expect(all.map(p => p.left.length)).toEqual([1, 1, 1]);
    });

    it('a player who disconnects with the question open lets the party go', async () => {
        const all = three();
        void all[2].ask();
        await deliver();
        all[0].stairs();
        await vi.advanceTimersByTimeAsync(VOTE);
        await deliver();
        net.drop(all[2].net);
        await vi.advanceTimersByTimeAsync(FLOOR_SWEEP_INTERVAL_MS * 3);
        await deliver();
        expect(all.slice(0, 2).map(p => p.left.length)).toEqual([1, 1]);
    });

    it('a host that drops mid-wait hands the wait over', async () => {
        const all = three();
        const asked = all[2].ask();
        await deliver();
        all[1].stairs();
        await vi.advanceTimersByTimeAsync(VOTE);
        await deliver();
        net.drop(all[0].net);
        for (const p of all.slice(1)) p.net.sync.reevaluateHost();
        await vi.advanceTimersByTimeAsync(60_000);
        expect(all.slice(1).map(p => p.left.length)).toEqual([0, 0]);
        all[2].answer(null);
        await asked;
        await vi.advanceTimersByTimeAsync(SETTLE);
        await deliver();
        expect(all.slice(1).map(p => p.left.length)).toEqual([1, 1]);
    });

    it('a host that stops answering with nobody deciding costs a bounded wait, never the floor', async () => {
        const all = three();
        all[0].net.session.mute = true;
        all[1].stairs();
        await vi.advanceTimersByTimeAsync(VOTE + BALANCE.partyLeave.wordTimeoutMs + SETTLE);
        await deliver();
        expect(all.slice(1).map(p => p.left.length)).toEqual([1, 1]);
    });

    it('an older host gives no word: everybody leaves at the countdown, as before', async () => {
        const start = Date.now();
        const all = party(() => player('aaa', { old: true }), () => player('bbb'), () => player('ccc'));
        const asked = all[2].ask();
        await deliver();
        all[1].stairs();
        await vi.advanceTimersByTimeAsync(VOTE);
        await deliver();
        expect(all.slice(1).map(p => p.left.map(l => l.at))).toEqual([[start + VOTE], [start + VOTE]]);
        expect(await asked, 'taken away unanswered: nothing learned').toBeNull();
    });

    describe('an open restock (doc 104 §6, §8)', () => {
        useBagLimits(true);
        const ORAN = { itemId: 'oran_berry', qty: 5 };
        const lines = (p: Player) => p.log.filter(line => /restock/.test(line));
        /** The stairs taken by `at` and the countdown over. */
        const leaveBy = async (p: Player) => {
            p.stairs();
            await vi.advanceTimersByTimeAsync(VOTE);
            await deliver();
        };

        it('one takes the stairs while the other shops: the party waits, says for what, and goes as she is done', async () => {
            const [a, b] = party(() => player('aaa'), () => player('bbb'));
            const shopping = b.restock();
            await deliver();
            await leaveBy(a);
            await vi.advanceTimersByTimeAsync(10 * 60_000);
            expect([a.left, b.left]).toEqual([[], []]);
            expect(new Set(lines(a))).toEqual(new Set(['Waiting for Team bbb to finish restocking.']));
            expect(new Set(lines(b))).toEqual(new Set(['Your party is waiting for you to finish restocking.']));
            expect(b.dialogSays).toBe('Your party is waiting for you to finish restocking.');
            expect([a, b].flatMap(waits)).toEqual([]);

            b.take(ORAN);
            await shopping;
            await vi.advanceTimersByTimeAsync(SETTLE);
            await deliver();
            expect([a.left.length, b.left.length]).toEqual([1, 1]);
            expect(b.bag).toEqual([{ itemKey: 'oran_berry', count: 5 }]);
            expect(b.log).toContain('Items taken from your storage: 5.');
        });

        it('both shop at once, each from their own storage, and the party goes after the second', async () => {
            const [a, b, c] = three();
            const shopping = [b.restock(), c.restock()];
            await deliver();
            await leaveBy(a);
            expect(lines(a)).toEqual(['Waiting for Team bbb, Team ccc to finish restocking.']);
            b.take(ORAN);
            await shopping[0];
            await vi.advanceTimersByTimeAsync(20_000);
            expect([a, b, c].map(p => p.left.length)).toEqual([0, 0, 0]);
            c.take({ itemId: 'oran_berry', qty: 20 });
            await shopping[1];
            await vi.advanceTimersByTimeAsync(SETTLE);
            await deliver();
            expect([a, b, c].map(p => p.left.length)).toEqual([1, 1, 1]);
            expect([a, b, c].map(p => p.bag[0]?.count ?? 0)).toEqual([0, 5, 20]);
            expect([a, b, c].map(p => p.stored[0].qty)).toEqual([50, 45, 30]);
        });

        it('two players store and take at once: each moves only their own bag and storage', async () => {
            const [a, b] = party(() => player('aaa'), () => player('bbb'));
            a.bag = [{ itemKey: 'reviver_seed', count: 4 }];
            b.bag = [{ itemKey: 'reviver_seed', count: 9 }];
            const shopping = [a.restock(), b.restock()];
            await deliver();
            a.confirm({ take: [ORAN], store: [{ itemId: 'reviver_seed', qty: 4 }] });
            b.confirm({ take: [], store: [{ itemId: 'reviver_seed', qty: 2 }] });
            await Promise.all(shopping);
            const held = (p: Player) => [p.bag, Object.fromEntries(p.stored.map(({ itemId, qty }) => [itemId, qty]))];
            expect(held(a)).toEqual([[{ itemKey: 'oran_berry', count: 5 }], { reviver_seed: 4, oran_berry: 45 }]);
            expect(held(b)).toEqual([[{ itemKey: 'reviver_seed', count: 7 }], { reviver_seed: 2, oran_berry: 50 }]);
            expect(a.log.slice(-2)).toEqual(['Items put into your storage: 4.', 'Items taken from your storage: 5.']);
            expect(b.log.at(-1)).toBe('Items put into your storage: 2.');
        });

        it('a player who is away: told every 30 seconds, closed at two minutes, nothing taken and the restock not used', async () => {
            const [a, b] = party(() => player('aaa'), () => player('bbb'));
            b.pressedAt = () => 0;
            b.bag = [{ itemKey: 'reviver_seed', count: 4 }];
            const shopping = b.restock();
            await deliver();
            await leaveBy(a);
            await vi.advanceTimersByTimeAsync(121_000);
            await deliver();
            await shopping;
            const left = (s: number) => `Still waiting for Team bbb to finish restocking. If they stay away, their restock closes in ${s}s.`;
            expect(lines(a)).toEqual([
                'Waiting for Team bbb to finish restocking.', left(90), left(60), left(30),
                'Team bbb was away too long, so their restock closed by itself. Nothing was moved.',
            ]);
            expect(lines(b).at(-1)).toBe('You were away too long, so your restock closed by itself. Nothing was moved.');
            expect([b.prompt, b.bag, b.stored, b.restocked]).toEqual([null, [{ itemKey: 'reviver_seed', count: 4 }], [{ itemId: 'oran_berry', qty: 50 }], 0]);
            expect([a.left.length, b.left.length]).toEqual([1, 1]);
        });

        it('one at her counter and one choosing a move get a line each, in words of their own', async () => {
            const [a, b, c] = three();
            void b.restock();
            void c.ask();
            await deliver();
            await leaveBy(a);
            expect(a.log.slice(-2)).toEqual(['Waiting for Team ccc to choose a move.', 'Waiting for Team bbb to finish restocking.']);
        });

        it.each([['the host', 0], ['a guest', 1]] as const)('%s on a build from before her still waits, and nobody freezes', async (_who, oldAt) => {
            const all = party(...['aaa', 'bbb', 'ccc'].map((id, i) => () => player(id, { old: i === oldAt ? 'restock' : false })));
            const shopping = all[2].restock();
            await deliver();
            await leaveBy(all[1]);
            await vi.advanceTimersByTimeAsync(60_000);
            expect(all.map(p => p.left.length)).toEqual([0, 0, 0]);
            all[2].take(ORAN);
            await shopping;
            await vi.advanceTimersByTimeAsync(SETTLE);
            await deliver();
            expect(all.map(p => p.left.length)).toEqual([1, 1, 1]);
        });

        it('a party that goes without waiting takes her dialog away, and nothing is taken', async () => {
            const all = party(() => player('aaa', { old: true }), () => player('bbb'));
            const shopping = all[1].restock();
            await deliver();
            await leaveBy(all[1]);
            await shopping;
            expect(all[1].left).toHaveLength(1);
            expect([all[1].prompt, all[1].bag, all[1].restocked]).toEqual([null, [], 0]);
        });

        it('a used one holds nobody: she only says so, and the stairs take that away too', async () => {
            const [a, b] = party(() => player('aaa'), () => player('bbb'));
            b.restocked = FLOOR;
            const told = b.restock();
            await deliver();
            expect(b.prompt).not.toBeNull();
            await leaveBy(a);
            await told;
            expect([a.left.length, b.left.length, b.prompt]).toEqual([1, 1, null]);
            expect([a, b].flatMap(lines)).toEqual([]);
        });
    });

    it('a dungeon that is not the Pit never waits', async () => {
        const start = Date.now();
        const all = party(() => player('aaa', { pit: false }), () => player('bbb', { pit: false }));
        void all[0].ask();
        await deliver();
        all[1].stairs();
        await vi.advanceTimersByTimeAsync(VOTE);
        expect(all.map(p => p.left.map(l => l.at))).toEqual([[start + VOTE], [start + VOTE]]);
        expect(all.flatMap(waits)).toEqual([]);
    });
});
