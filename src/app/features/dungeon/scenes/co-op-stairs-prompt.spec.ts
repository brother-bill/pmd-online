import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { stairsPrompt } from './stairs-prompt';
import { TurnEngine } from '../lib/turn-system/turn-engine';
import type { ConfirmData } from '../../../shared/components/dialog/confirm-dialog/confirm-dialog.component';
import { BALANCE } from '../../../shared/config/balance.config';
import type { GridPosition } from '../../../shared/types/grid';
import { FloorWaitService } from '../services/floor-wait/floor-wait.service';
import { enNode } from '../../../../testing/en-pack';

/**
 * The stairs prompt in a party (ticket stairs-prompt-party, #5511 part 3),
 * on TWO (and three) clients at once.
 *
 * The owner took a Cancel out once already, because one player canceled
 * while the rest of the party was pulled down: a party split. So the rule
 * this spec holds is that a stairs vote, once proposed, always ends with the
 * WHOLE party on the next floor, and that nothing a player answers can
 * withdraw from one:
 * - no vote open: Cancel sends nothing (no proposal, no stairs wait, no
 *   `atStairs` presence) and Proceed proposes the vote as every step did;
 * - a vote open: Proceed is ready, Cancel is "not ready", and the vote's
 *   timer pulls everyone down together, the downed included;
 * - a prompt still open when the vote resolves is closed, and an answer
 *   that lands anyway acts on nothing (it would propose a vote on the NEXT
 *   floor at once and take the party past a floor);
 * - a player who canceled and stands on the stairs blocks nobody: a
 *   teammate asks the same question from the next tile;
 * - the co-op turn clock running out on an open prompt answers Cancel.
 *
 * Each client is the REAL scene's vote and question methods over a
 * hand-built stand-in (the `co-op-stairs-downed.spec.ts` way), with the
 * REAL engine's stairs answer (`resolveStairsStep`, `offerStairs`) over a
 * stand-in board. The session relays `proposeStairsVote` and
 * `signalStairsReady` between the clients a microtask later, as a network
 * would; the dialog is a stand-in the test answers.
 */

const STAIRS: GridPosition = { x: 5, y: 5 };
const BESIDE: GridPosition = { x: 4, y: 5 };
const AWAY: GridPosition = { x: 1, y: 1 };
const FLOOR = 3;

type Call = (...args: unknown[]) => unknown;
const call = (target: object, method: string, ...args: unknown[]) =>
    ((Object.getPrototypeOf(target) as Record<string, Call>)[method]).call(target, ...args);

/** The English pack's own rows, so the spec reads what a player reads. */
function t(key: string, params: Record<string, unknown> = {}): string {
    const row = enNode(key);
    if (typeof row !== 'string') return key;
    return row.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params[name]));
}

interface Question {
    readonly data: ConfirmData;
    closed: boolean;
    closedWith?: boolean;
    /** The player's answer. */
    answer(value: boolean): void;
}

/**
 * `DialogService.ask` as the scene uses it. `stubborn`: `close()` marks the
 * question closed but does not settle it, so the player's answer can still
 * land after it (the race the floor-build guard is for).
 */
function fakeDialogs(stubborn = false) {
    const open: Question[] = [];
    const asked: Question[] = [];
    const service = {
        ask: (data: ConfirmData) => {
            let settle!: (value: boolean) => void;
            const answer = new Promise<boolean>(resolve => (settle = resolve));
            const question: Question = {
                data,
                closed: false,
                answer: value => {
                    const at = open.indexOf(question);
                    if (at >= 0) open.splice(at, 1);
                    settle(value);
                },
            };
            const ref = {
                close: (value?: boolean) => {
                    question.closed = true;
                    question.closedWith = value;
                    const at = open.indexOf(question);
                    if (at >= 0) open.splice(at, 1);
                    if (!stubborn) settle(value === true);
                },
            };
            open.push(question);
            asked.push(question);
            return { ref, answer };
        },
        hasOpenDialogs: () => open.length > 0,
    };
    return { service, open, asked };
}

interface Client {
    readonly id: string;
    floor: number;
    hp: number;
    position: GridPosition;
    readonly scene: DungeonScene;
    readonly engine: TurnEngine;
    readonly state: { stairsVote: unknown; waitingAtStairs: boolean };
    readonly dialogs: ReturnType<typeof fakeDialogs>;
    readonly session: {
        proposeStairsVote: ReturnType<typeof vi.fn>;
        signalStairsReady: ReturnType<typeof vi.fn>;
        updateLocalStatus: ReturnType<typeof vi.fn>;
        onStairsVote?: Call;
        onStairsReady?: Call;
    };
    readonly floorSync: { reportStairsWait: ReturnType<typeof vi.fn> };
    readonly log: string[];
    /** Fake-clock times at which this client's floor advanced. */
    readonly advances: number[];
}

/** Clients in one party, relaying the stairs vote between them. */
function party(specs: { id: string; hp?: number; at?: GridPosition; stubborn?: boolean }[]): Client[] {
    const clients: Client[] = [];
    const others = (self: Client) => clients.filter(c => c !== self);
    const peersOf = (self: Client) => others(self).map(c => ({ peerId: c.id, hp: c.hp, location: 'dungeon' as const, floor: c.floor }));
    /** Deliver to every other client a microtask later, as a network would. */
    const relay = (self: Client, send: (to: Client) => void) => {
        for (const to of others(self)) queueMicrotask(() => send(to));
    };

    for (const spec of specs) {
        const log: string[] = [];
        const advances: number[] = [];
        const dialogs = fakeDialogs(spec.stubborn);
        const client = { id: spec.id, floor: FLOOR, hp: spec.hp ?? 30, position: { ...(spec.at ?? AWAY) }, log, advances, dialogs } as Client;
        const session: Client['session'] & Record<string, unknown> = {
            selfId: spec.id,
            isActive: () => true,
            peers: () => peersOf(client),
            peersOnFloor: (floor: number) => peersOf(client).filter(peer => clients.find(c => c.id === peer.peerId)?.floor === floor),
            proposeStairsVote: vi.fn((floor: number, secret: number) =>
                relay(client, to => to.session.onStairsVote?.({ floor, secret }, client.id))),
            signalStairsReady: vi.fn((floor: number) =>
                relay(client, to => to.session.onStairsReady?.({ floor }, client.id))),
            updateLocalStatus: vi.fn(),
            // Every member's build takes a shortcut, and this run has none (doc 105)
            supportsShortcuts: () => true,
            supportsPartyVotes: () => true,
            peersIn: () => peersOf(client),
        };
        const floorSync = { reportStairsWait: vi.fn(), reportSelfFainted: vi.fn(), isSparringFloor: () => false, isDownedShared: () => false, isAtStairsShared: () => false };
        const playerAdapter = {
            get position() {
                return client.position;
            },
            stats: {
                get hp() {
                    return client.hp;
                },
            },
            promptOpen: true,
            tickIdleWait: vi.fn(),
        };
        const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
            scene: { isActive: () => true },
            session,
            floorSync,
            partyVote: {},
            dungeonTurnStore: {
                floorNumber: () => client.floor,
                addMessage: vi.fn((key: string) => void log.push(key)),
                setCutsceneActive: vi.fn(),
            },
            dialogService: dialogs.service,
            trans: { instant: (key: string, params?: Record<string, unknown>) => t(key, params) },
            promptText: (key: string, params?: Record<string, unknown>) => t(key, params),
            crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
            run: { isActive: () => true, dungeon: () => undefined, runInstanceId: () => 'run-1', describeForParty: () => null },
            bossFloorController: { bossScene: undefined },
            cutsceneActive: false,
            player: {},
            playerAdapter,
            entityGrid: { remove: vi.fn() },
            stairsVote: null,
            waitingAtStairs: false,
            floorWaitScreen: new FloorWaitService(),
            leavingQuestion: null,
            leavingQuestionBuild: 0,
            missionsLeft: [] as { type: string; client: string; target?: string }[],
            unfinishedFloorMissions(this: { missionsLeft: unknown[] }) {
                return this.missionsLeft;
            },
            // The floor advance, as far as this spec is concerned: the next
            // floor, and the teardown's own `retireLeavingQuestion` (it runs
            // in `cleanupTurnSystem`, which every advance goes through).
            performFloorAdvance: vi.fn(async () => {
                advances.push(Date.now());
                client.floor++;
                call(scene, 'retireLeavingQuestion');
            }),
        }) as unknown as DungeonScene;

        // The engine's half: the real stairs answer over a stand-in board.
        // `others` on the stairs are bodies on the grid (teammates' mirrors).
        const engine = Object.assign(Object.create(TurnEngine.prototype) as object, {
            running: true,
            halted: false,
            store: {
                phase: () => 'player',
                floorNumber: () => client.floor,
                addMessage: vi.fn((key: string) => void log.push(key)),
                syncEntities: vi.fn(),
            },
            areaHits: { holdLine: () => false },
            playerAdapter,
            tileHandler: {
                standingStairsOffer: (at: GridPosition) =>
                    at.x === STAIRS.x && at.y === STAIRS.y ? { kind: 'plain', at: { ...STAIRS } } : null,
                // `TileInteractionHandler.leaveByStairs` ends in FLOOR_ADVANCED,
                // which the scene hears as `leaveFloorByStairs`.
                leaveByStairs: () => void call(scene, 'leaveFloorByStairs'),
            },
            entityGrid: {
                getAt: (at: GridPosition) => {
                    const body = others(client).find(c =>
                        c.floor === client.floor && !c.state.waitingAtStairs &&
                        c.position.x === at.x && c.position.y === at.y);
                    return body ? { id: body.id, isRemotePeer: true } : undefined;
                },
            },
            snapshotEntities: () => [],
            mpRoundMode: () => true,
            mpFloorDone: () => (scene as unknown as { waitingAtStairs: boolean }).waitingAtStairs,
        }) as unknown as TurnEngine;
        Object.assign(scene, { turnEngine: engine });
        Object.assign(client, {
            scene,
            engine,
            session,
            floorSync,
            state: scene as unknown as Client['state'],
        });
        call(scene, 'wireLeavingQuestions', engine);
        call(scene, 'wireStairsVote');
        clients.push(client);
    }
    return clients;
}

/** The leader's step reached the stairs: the engine asks (`resolveStairsStep`). */
function stepOntoStairs(client: Client): Promise<boolean> {
    client.position = { ...STAIRS };
    return call(client.engine, 'resolveStairsStep', { kind: 'plain', at: { ...STAIRS } }) as Promise<boolean>;
}

/** Let relayed messages and awaited answers land. */
async function settle(): Promise<void> {
    for (let i = 0; i < 20; i++) await Promise.resolve();
}

/** The open stairs prompt of `client` (exactly one). It opens once the run is known to have no shortcut here. */
async function openPrompt(client: Client): Promise<Question> {
    await settle();
    expect(client.dialogs.open, `${client.id} has one question open`).toHaveLength(1);
    return client.dialogs.open[0];
}

/** Everything that would put `client` on the stairs as far as the party can tell. */
function wentToStairs(client: Client): boolean {
    return (
        client.session.updateLocalStatus.mock.calls.some(([status]) => (status as { atStairs?: number }).atStairs === 1) ||
        client.floorSync.reportStairsWait.mock.calls.some(([waiting]) => waiting === true)
    );
}

describe('the stairs prompt in a party never splits it', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => {
        vi.clearAllTimers();
        vi.useRealTimers();
    });

    it('A steps on and cancels: B hears nothing, and nobody advances', async () => {
        const [a, b] = party([{ id: 'aaa' }, { id: 'bbb' }]);

        const asking = stepOntoStairs(a);
        const prompt = await openPrompt(a);
        expect(prompt.data).toEqual(stairsPrompt(t));
        prompt.answer(false);
        expect(await asking).toBe(false);
        await settle();
        await vi.advanceTimersByTimeAsync(BALANCE.stairsVoteMs * 3);

        expect(a.session.proposeStairsVote).not.toHaveBeenCalled();
        expect(a.session.signalStairsReady).not.toHaveBeenCalled();
        expect(wentToStairs(a), 'a Cancel is still a live combatant').toBe(false);
        expect(a.state.waitingAtStairs).toBe(false);
        expect(a.state.stairsVote).toBeNull();
        expect(a.log).toContain('dungeon.log.stairs.stayed');
        expect(b.state.stairsVote).toBeNull();
        expect(b.log).toEqual([]);
        expect(a.advances).toEqual([]);
        expect(b.advances).toEqual([]);
    });

    it('A proceeds while B is away from the stairs: both advance together at the timer', async () => {
        const [a, b] = party([{ id: 'aaa' }, { id: 'bbb' }]);
        const start = Date.now();

        const asking = stepOntoStairs(a);
        (await openPrompt(a)).answer(true);
        expect(await asking).toBe(true);
        await settle();

        expect(a.session.proposeStairsVote).toHaveBeenCalledOnce();
        expect(wentToStairs(a)).toBe(true);
        expect(b.log).toContain('dungeon.log.party.stairs-vote');
        expect(b.dialogs.asked, 'the receiver gets a line, never a dialog').toEqual([]);

        await vi.advanceTimersByTimeAsync(BALANCE.stairsVoteMs - 1);
        expect(a.advances).toEqual([]);
        expect(b.advances).toEqual([]);
        await vi.advanceTimersByTimeAsync(1);
        expect(a.advances).toEqual([start + BALANCE.stairsVoteMs]);
        expect(b.advances).toEqual([start + BALANCE.stairsVoteMs]);
        expect([a.floor, b.floor]).toEqual([FLOOR + 1, FLOOR + 1]);
    });

    it('A proceeds, then B steps on and proceeds: both advance at once', async () => {
        const [a, b] = party([{ id: 'aaa' }, { id: 'bbb' }]);
        const start = Date.now();
        const asking = stepOntoStairs(a);
        (await openPrompt(a)).answer(true);
        await asking;
        await settle();

        await vi.advanceTimersByTimeAsync(3_000);
        const bAsking = stepOntoStairs(b);
        const prompt = await openPrompt(b);
        // The vote's countdown, from B's own copy of its timer.
        expect(prompt.data).toEqual(stairsPrompt(t, (BALANCE.stairsVoteMs - 3_000) / 1000));
        expect(prompt.data.note).toBe(`The team leaves in ${(BALANCE.stairsVoteMs - 3_000) / 1000}s either way.`);
        prompt.answer(true);
        expect(await bAsking).toBe(true);
        await settle();

        expect(b.session.proposeStairsVote, 'B joins the open vote').not.toHaveBeenCalled();
        expect(a.advances).toEqual([start + 3_000]);
        expect(b.advances).toEqual([start + 3_000]);
        expect([a.floor, b.floor]).toEqual([FLOOR + 1, FLOOR + 1]);
    });

    it('a mixed vote: A proceeds, B steps on and cancels, and both still advance together at the timer', async () => {
        const [a, b] = party([{ id: 'aaa' }, { id: 'bbb' }]);
        const start = Date.now();
        const asking = stepOntoStairs(a);
        (await openPrompt(a)).answer(true);
        await asking;
        await settle();

        await vi.advanceTimersByTimeAsync(2_000);
        const bAsking = stepOntoStairs(b);
        (await openPrompt(b)).answer(false);
        expect(await bAsking).toBe(false);
        await settle();

        expect(b.session.signalStairsReady, 'Cancel is "not ready", and sends nothing').not.toHaveBeenCalled();
        expect(wentToStairs(b)).toBe(false);
        expect(b.state.stairsVote, 'and withdraws from nothing').not.toBeNull();

        await vi.advanceTimersByTimeAsync(BALANCE.stairsVoteMs);
        expect(a.advances).toEqual([start + BALANCE.stairsVoteMs]);
        expect(b.advances).toEqual([start + BALANCE.stairsVoteMs]);
        expect([a.floor, b.floor]).toEqual([FLOOR + 1, FLOOR + 1]);
    });

    it('three players: one proceeds, one cancels, one is down, and all three advance together', async () => {
        const [a, b, c] = party([{ id: 'aaa' }, { id: 'bbb' }, { id: 'ccc', hp: 0 }]);
        const start = Date.now();
        const asking = stepOntoStairs(a);
        (await openPrompt(a)).answer(true);
        await asking;
        await settle();

        // The downed player follows at once, with no prompt (doc 55 §3.5).
        expect(c.dialogs.asked).toEqual([]);
        expect(c.session.signalStairsReady).toHaveBeenCalledWith(FLOOR);

        const bAsking = stepOntoStairs(b);
        (await openPrompt(b)).answer(false);
        await bAsking;
        await settle();
        expect(a.advances, 'B is not ready: nobody leaves early').toEqual([]);
        expect(c.advances).toEqual([]);

        await vi.advanceTimersByTimeAsync(BALANCE.stairsVoteMs);
        for (const client of [a, b, c]) {
            expect(client.advances, client.id).toEqual([start + BALANCE.stairsVoteMs]);
            expect(client.floor, client.id).toBe(FLOOR + 1);
        }
    });

    it('B\'s prompt is open when the vote resolves: it is closed, and a late Proceed emits nothing on the new floor', async () => {
        // Stubborn: B's dialog does not settle on close, so B's Proceed can
        // still arrive after the party left.
        const [a, b] = party([{ id: 'aaa' }, { id: 'bbb', stubborn: true }]);
        const asking = stepOntoStairs(a);
        (await openPrompt(a)).answer(true);
        await asking;
        await settle();

        const bAsking = stepOntoStairs(b);
        const prompt = await openPrompt(b);
        await vi.advanceTimersByTimeAsync(BALANCE.stairsVoteMs);
        expect(prompt.closed, 'the vote took the question away').toBe(true);
        expect([a.floor, b.floor]).toEqual([FLOOR + 1, FLOOR + 1]);

        prompt.answer(true);
        expect(await bAsking).toBe(false);
        await settle();
        await vi.advanceTimersByTimeAsync(BALANCE.stairsVoteMs * 2);

        expect(b.session.proposeStairsVote, 'no vote on the next floor').not.toHaveBeenCalled();
        expect(b.state.stairsVote).toBeNull();
        expect(b.log).not.toContain('dungeon.log.stairs.stayed');
        expect(b.log).not.toContain('dungeon.log.tile.stairs-found');
        expect(a.advances).toHaveLength(1);
        expect(b.advances).toHaveLength(1);
        expect([a.floor, b.floor]).toEqual([FLOOR + 1, FLOOR + 1]);
    });

    it('a closing dialog settles as no answer at all: no "stayed" line on the floor being left', async () => {
        const [a, b] = party([{ id: 'aaa' }, { id: 'bbb' }]);
        const asking = stepOntoStairs(a);
        (await openPrompt(a)).answer(true);
        await asking;
        await settle();

        const bAsking = stepOntoStairs(b);
        const prompt = await openPrompt(b);
        await vi.advanceTimersByTimeAsync(BALANCE.stairsVoteMs);

        expect(prompt.closed).toBe(true);
        expect(await bAsking).toBe(false);
        expect(b.log).not.toContain('dungeon.log.stairs.stayed');
        expect(b.advances).toHaveLength(1);
    });

    it('the "leave anyway?" prompt and the hidden staircase\'s offer are taken away the same way', async () => {
        const [a, b] = party([{ id: 'aaa' }, { id: 'bbb', stubborn: true }]);
        (b.scene as unknown as { missionsLeft: unknown[] }).missionsLeft = [{ type: 'rescue', client: 'Caterpie' }];
        const asking = stepOntoStairs(a);
        (await openPrompt(a)).answer(true);
        await asking;
        await settle();

        const mission = stepOntoStairs(b);
        const missionPrompt = await openPrompt(b);
        expect(missionPrompt.data.title).toBe(t('story.dungeon.leaveMission.title'));
        await vi.advanceTimersByTimeAsync(BALANCE.stairsVoteMs);
        expect(missionPrompt.closed).toBe(true);
        missionPrompt.answer(true);
        expect(await mission).toBe(false);

        // On the new floor, a hidden staircase's offer, and a floor rebuild
        // while it is open (a leader switch): its late yes takes nothing.
        const hidden = call(b.engine, 'resolveStairsStep', { kind: 'hidden', at: { ...STAIRS } }) as Promise<boolean>;
        const hiddenPrompt = await openPrompt(b);
        call(b.scene, 'retireLeavingQuestion');
        expect(hiddenPrompt.closed).toBe(true);
        hiddenPrompt.answer(true);
        expect(await hidden).toBe(false);
        await settle();

        expect(b.session.proposeStairsVote).not.toHaveBeenCalled();
        expect(b.log).not.toContain('dungeon.log.stairs.hidden-declined');
        expect(b.log).not.toContain('dungeon.log.stairs.mission-stayed');
        expect(b.advances).toHaveLength(1);
    });

    it('a teammate\'s vote arriving while our prompt is open joins it, and the prompt answers as in a vote', async () => {
        const [a, b] = party([{ id: 'aaa' }, { id: 'bbb' }]);
        const start = Date.now();
        const bAsking = stepOntoStairs(b);
        const prompt = await openPrompt(b);
        expect(prompt.data.note, 'no vote yet: the plain question').toBeUndefined();

        // A takes the other way down meanwhile (a second staircase, a
        // re-ask): the vote opens on B's side while B's prompt stands.
        call(a.scene, 'leaveFloorByStairs');
        await settle();
        expect(b.state.stairsVote).not.toBeNull();
        expect(b.dialogs.open, 'still the one prompt').toEqual([prompt]);

        prompt.answer(true);
        expect(await bAsking).toBe(true);
        await settle();
        expect(b.session.proposeStairsVote, 'B joins, never a second proposal').not.toHaveBeenCalled();
        expect(a.advances).toEqual([start]);
        expect(b.advances).toEqual([start]);
    });

    it('A canceled and stands on the stairs; B asks from beside: the vote opens, and both advance', async () => {
        const [a, b] = party([{ id: 'aaa' }, { id: 'bbb', at: BESIDE }]);
        const start = Date.now();
        const aAsking = stepOntoStairs(a);
        (await openPrompt(a)).answer(false);
        await aAsking;

        // B cannot step onto A (the floor host refuses an occupied tile), so
        // the walk-up prompt's Stairs asks from where B stands.
        expect(call(b.scene, 'stairsAskable')).toBe(true);
        expect(b.engine.stairsOffer()).toEqual({ kind: 'plain', at: STAIRS, beside: true });
        call(b.scene, 'offerStairsHere');
        await settle();
        const prompt = await openPrompt(b);
        expect(prompt.data).toEqual(stairsPrompt(t));
        prompt.answer(true);
        await settle();

        expect(b.session.proposeStairsVote).toHaveBeenCalledWith(FLOOR, 0);
        expect(b.position, 'the stairs wait starts on B\'s own tile').toEqual(BESIDE);
        expect(wentToStairs(b)).toBe(true);
        expect(a.state.stairsVote).not.toBeNull();

        await vi.advanceTimersByTimeAsync(BALANCE.stairsVoteMs);
        expect(a.advances).toEqual([start + BALANCE.stairsVoteMs]);
        expect(b.advances).toEqual([start + BALANCE.stairsVoteMs]);
    });

    it('beside the stairs with nobody on them: nothing to ask from there', () => {
        const [, b] = party([{ id: 'aaa' }, { id: 'bbb', at: BESIDE }]);
        expect(call(b.scene, 'stairsAskable')).toBe(false);
        expect(b.engine.stairsOffer()).toBeNull();
    });

    it('our own turn clock runs out on an open prompt: it is answered Cancel, which costs nothing', async () => {
        const [a, b] = party([{ id: 'aaa' }, { id: 'bbb' }]);
        const asking = stepOntoStairs(a);
        const prompt = await openPrompt(a);

        call(a.scene, 'onOwnTurnTimedOut');

        expect(prompt.closed).toBe(true);
        expect(prompt.closedWith).toBe(false);
        expect(await asking).toBe(false);
        await settle();
        expect(a.log).toContain('dungeon.log.stairs.stayed');
        expect(a.session.proposeStairsVote).not.toHaveBeenCalled();
        expect(wentToStairs(a)).toBe(false);
        expect(b.state.stairsVote).toBeNull();
    });

    it('a detour taken while a vote is open joins it, and keeps the vote\'s destination', async () => {
        const [a, b] = party([{ id: 'aaa' }, { id: 'bbb' }]);
        const asking = stepOntoStairs(a);
        (await openPrompt(a)).answer(true);
        await asking;
        await settle();

        // What SEALED_STAIRS_TAKEN does on B, the Key turned.
        await call(b.scene, 'leaveByDetour', 'chamber');
        await settle();

        const detour = b.scene as unknown as { detourPending?: string };
        expect(detour.detourPending, 'B goes where the party goes').toBeUndefined();
        expect(b.session.proposeStairsVote).not.toHaveBeenCalled();
        expect(b.session.signalStairsReady).toHaveBeenCalledWith(FLOOR);
        expect(a.advances).toHaveLength(1);
        expect(b.advances).toHaveLength(1);
    });

    it('a detour with no vote open proposes one to that destination, as before', async () => {
        const [a, b] = party([{ id: 'aaa' }, { id: 'bbb' }]);

        await call(a.scene, 'leaveByDetour', 'chamber');
        await settle();

        expect((a.scene as unknown as { detourPending?: string }).detourPending).toBe('chamber');
        expect(a.session.proposeStairsVote).toHaveBeenCalledOnce();
        expect(a.session.proposeStairsVote.mock.calls[0][1]).not.toBe(0);
        expect((b.scene as unknown as { detourPending?: string }).detourPending).toBe('chamber');
    });
});
