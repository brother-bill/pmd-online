import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { enNode } from '../../../../testing/en-pack';
import { deliver, FloorNet, holdQueue, type NetClient } from '../../../../testing/floor-net';
import { BALANCE } from '../../../shared/config/balance.config';
import { translateLine, type LogLine } from '../../../shared/lib/log-line/log-line';
import { toLogLine } from '../../../shared/lib/log-line/log-line-model';
import { FLOOR_SWEEP_INTERVAL_MS } from '../../multiplayer/lib/protocol';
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
    /** When this client left a floor, and by which stairs. */
    readonly left: { at: number; by: string | undefined }[];
    /** The forget prompt on screen, if any. */
    prompt: Subject<string | null> | null;
    /** Take the stairs. */
    stairs(): void;
    /** Open the question of which move to forget; resolves with its answer. */
    ask(): Promise<string | null>;
    answer(move: string | null): void;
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

    function player(id: string, { old = false, pit = true, joining = false } = {}): Player {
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
        const self = { net: client, log, left, prompt: null } as unknown as Player;
        const scene = Object.assign(Object.create(DungeonScene.prototype) as Player['scene'], {
            scene: { isActive: () => true },
            session,
            floorSync: client.sync,
            run: { isActive: () => true, isPit: () => pit },
            dungeonTurnStore: {
                floorNumber: () => client.here?.floor,
                addMessage: (key: string | LogLine, params?: LogLine['params']) => void log.push(translateLine(toLogLine(key, params), t)),
            },
            dialogService: {
                open: () => {
                    const closed = new Subject<string | null>();
                    self.prompt = closed;
                    return { closed, close: (value: string | null) => settle(value) };
                },
            },
            playerAdapter: { stats: { hp: 20 } },
            entityGrid: { remove: vi.fn() },
            stairsVote: null,
            waitingAtStairs: false,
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
        const settle = (value: string | null) => {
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
        });
        call(scene, 'wireStairsVote');
        if (joining) net.start([client], true);
        client.sync.onPartyExit = () => (call(scene, 'moveWait') as { review(): void }).review();
        return self;
    }

    /** Everybody on one floor, wired after `startFloor` as the scene does. */
    function party(...made: (() => Player)[]): Player[] {
        const players = made.map(make => make());
        const hooks = players.map(p => p.net.sync.onPartyExit);
        net.start();
        players.forEach((p, i) => (p.net.sync.onPartyExit = hooks[i]));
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

    it.each([['the host', 0], ['a guest', 2]] as const)('%s choosing holds the party past the countdown, with no limit, and the answer lets it go at once', async (_who, at) => {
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
        for (const p of others) expect(waits(p)).toEqual([`Waiting for Team ${chooser.net.id} to choose a move.`]);
        expect(waits(chooser)).toEqual(['Your party is waiting for you to choose a move.']);
        expect(chooser.prompt, 'the countdown never takes the question away').not.toBeNull();

        const answered = Date.now();
        chooser.answer('B');
        expect(await asked).toBe('B');
        await vi.advanceTimersByTimeAsync(SETTLE);
        await deliver();
        expect(all.map(p => p.left.map(l => l.at))).toEqual([[answered + SETTLE], [answered + SETTLE], [answered + SETTLE]]);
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
        await vi.advanceTimersByTimeAsync(60_000);
        expect(waits(all[0])).toHaveLength(2);
        expect(all.map(p => p.left.length)).toEqual([0, 0, 0, 0]);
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
