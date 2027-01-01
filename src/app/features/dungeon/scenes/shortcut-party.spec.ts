import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The scene's module graph wraps a Phaser emitter at import: the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { createEnvironmentInjector, EnvironmentInjector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { Mission } from '@singularity/pmd-contracts';

import { DungeonScene } from './dungeon.scene';
import { DungeonRunService } from '../services/dungeon-run.service';
import type { ShortcutAnswer } from '../ui/dialog/shortcut-dialog/shortcut-dialog.component';
import type { ShortcutOffer } from '../lib/rescue-shortcut/rescue-shortcut';
import type { TurnEngine } from '../lib/turn-system/turn-engine';
import { parsePartyVoteMessage } from '../../multiplayer/lib/parse';
import type { PartyVoteMessage } from '../../multiplayer/lib/party-vote';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import { PartyVoteService } from '../../multiplayer/services/party-vote.service';
import { SaveService } from '../../../core/services/save/save.service';
import type { ConfirmData } from '../../../shared/components/dialog/confirm-dialog/confirm-dialog.component';
import { BALANCE } from '../../../shared/config/balance.config';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { translateLine, type LogLine } from '../../../shared/lib/log-line/log-line';
import { toLogLine } from '../../../shared/lib/log-line/log-line-model';
import { enInstant } from '../../../../testing/en-pack';
import { deliver, FloorNet, type NetClient } from '../../../../testing/floor-net';
import { FloorWaitService } from '../services/floor-wait/floor-wait.service';
import { useRescueShortcuts } from '../../../../testing/rescue-shortcuts-switch';

/**
 * A shortcut in a party (doc 105 §7), on three clients at once: the REAL
 * scene's questions, stairs vote and way out, each member's own run and rule,
 * over the real vote service and real floor syncs (`floor-net.ts`). Stood in
 * for: the floor advance (which floor it goes to is the scene's own
 * `takeShortcut`), and the player, who answers through `dialogService`.
 *
 * The rescue is `shortcut-stairs.spec.ts`'s: an SOS from B50F of Dusk Forest,
 * whose first shortcut at Diamond is at the stairs of B18F and lands on B30F.
 */
const DEF = getDungeonById('dusk-forest')!;
const STAIRS = 18;
const LANDING = 30;
const DIAMOND_TIER = 5;
const ASKED = BALANCE.partyVoteTimeoutMs;
const VOTE = BALANCE.stairsVoteMs;
const REFUSED = 'Not everybody wants the shortcut. Your team takes the stairs.';

type Call = (...args: unknown[]) => unknown;
const call = (target: object, method: string, ...args: unknown[]) =>
    ((DungeonScene.prototype as unknown as Record<string, Call>)[method]).call(target, ...args);

const job = (id: string, targetFloor: number, over: Partial<Mission> = {}): Mission =>
    ({ id, type: 'rescue', kind: 'player-rescue', targetFloor, client: 'Caterpie', dungeonId: DEF.id, ...over }) as Mission;
const SOS = job('player-rescue-11', 50);

interface PlayerOptions {
    /** A build from before the scene could take a shortcut. */
    old?: boolean;
    /** Floors its own run says were skipped. */
    skipped?: number;
    jobs?: Mission[];
    cleared?: boolean;
    storyBeats?: string[];
}

interface Player {
    readonly net: NetClient;
    readonly run: DungeonRunService;
    readonly scene: object & { stairsVote: unknown; waitingAtStairs: boolean };
    readonly log: string[];
    readonly reports: unknown[][];
    /** The floors this client went to, and when. */
    readonly went: { floor: number; at: number }[];
    hp: number;
    /** The party's question on this screen, if any. */
    asked: { data: ConfirmData; answer(yes: boolean): void } | null;
    /** The stairs' own three answers, if it is open. */
    offer: ShortcutOffer | null;
    /** Step onto the stairs and give this answer to their question. */
    stairs(answer: ShortcutAnswer | boolean): Promise<void>;
    /** Leave the party for good. */
    quit(): void;
}

describe('a shortcut in a party', () => {
    useRescueShortcuts(true);
    let net: FloorNet;
    const injectors: EnvironmentInjector[] = [];

    beforeEach(() => {
        vi.useFakeTimers();
        TestBed.configureTestingModule({ providers: [{ provide: SaveService, useValue: {} }] });
        net = new FloorNet();
    });
    afterEach(() => {
        net.stop();
        injectors.splice(0).forEach(injector => injector.destroy());
        vi.clearAllTimers();
        vi.useRealTimers();
    });

    function player(id: string, options: PlayerOptions = {}): Player {
        const client = net.add(id, STAIRS);
        const run = TestBed.runInInjectionContext(() => new DungeonRunService());
        run.startRun(DEF, 7919);
        run.setRunInstanceId('one-run');
        const skipped = options.skipped ?? 0;
        run.followShortcuts({
            shortcuts: { rankTier: DIAMOND_TIER, skipped, landing: skipped && skipped + 2 },
            storyFloors: options.storyBeats ?? [],
        });
        const log: string[] = [];
        const reports: unknown[][] = [];
        const went: Player['went'] = [];
        type Session = NetClient['session'] & {
            onStairsVote?: Call; onStairsReady?: Call;
            onVoteMessage?: (message: PartyVoteMessage, from: string) => void;
            onVotePeerLeave?: (peerId: string) => void;
            onVoteSessionLeave?: () => void;
        };
        const relay = (send: (to: Session) => void, only?: string) => {
            for (const to of net.others(id)) {
                if (client.here && (!only || to.id === only)) queueMicrotask(() => to.here && send(to.session as Session));
            }
        };
        const session = Object.assign(client.session as Session, {
            isActive: () => client.here !== null,
            peersIn: () => client.session.peers().filter(peer => peer.location === 'dungeon'),
            supportsPartyVotes: () => true,
            supportsShortcuts: () => players.every(other => other.net.id === id || !other.net.here || !old.has(other.net.id)),
            updateLocalStatus: (status: object) => { if (client.here) Object.assign(client.here, status); },
            proposeStairsVote: (floor: number, secret: number) => relay(to => to.onStairsVote?.({ floor, secret }, id)),
            signalStairsReady: (floor: number) => relay(to => to.onStairsReady?.({ floor }, id)),
            sendVote: (message: PartyVoteMessage, target?: string) => relay(to => {
                if (old.has(to.selfId)) return;
                const heard = parsePartyVoteMessage(JSON.parse(JSON.stringify(message)));
                if (heard) to.onVoteMessage?.(heard, id);
            }, target),
        });
        if (options.old) old.add(id);
        const injector = createEnvironmentInjector(
            [PartyVoteService, { provide: PartySessionService, useValue: session }],
            TestBed.inject(EnvironmentInjector),
        );
        injectors.push(injector);

        const self = { net: client, run, log, reports, went, hp: 20, asked: null, offer: null } as unknown as Player;
        let answerOffer: (answer: ShortcutAnswer) => void = () => undefined;
        let answerPlain: ((yes: boolean) => void) | null = null;
        const engine = {} as TurnEngine;
        const adapter = { position: { x: 1, y: 1 }, stats: { get hp() { return self.hp; } } };
        const scene = Object.assign(Object.create(DungeonScene.prototype) as Player['scene'], {
            scene: { isActive: () => true },
            session,
            floorSync: client.sync,
            partyVote: injector.get(PartyVoteService),
            run,
            progress: { whenLoaded: async () => undefined, isCleared: () => options.cleared ?? true },
            crashReports: {
                reportRejection: () => (error: unknown) => { throw error; },
                captureDegradation: (...args: unknown[]) => void reports.push(args),
            },
            dungeonTurnStore: {
                floorNumber: () => client.here?.floor ?? went.at(-1)?.floor ?? STAIRS,
                addMessage: (key: string | LogLine, params?: LogLine['params']) => void log.push(translateLine(toLogLine(key, params), enInstant)),
            },
            dialogService: {
                // The party's question, or the stairs' own Proceed / Cancel
                ask: (data: ConfirmData) => {
                    let settle!: (yes: boolean) => void;
                    const answer = new Promise<boolean>(resolve => (settle = resolve));
                    const done = (yes: boolean) => { self.asked = null; answerPlain = null; settle(yes); };
                    if (data.title === 'Take the shortcut?') self.asked = { data, answer: done };
                    else answerPlain = done;
                    return { ref: { close: (yes?: boolean) => done(yes === true) }, answer };
                },
                open: (_component: unknown, config: { data: ShortcutOffer }) => {
                    self.offer = config.data;
                    let settle!: (answer: ShortcutAnswer) => void;
                    const closed = { subscribe: (next: { next(answer: ShortcutAnswer): void; complete?(): void }) => {
                        settle = answer => { self.offer = null; next.next(answer); };
                        return { unsubscribe: () => undefined };
                    } };
                    answerOffer = answer => settle(answer);
                    return { closed, close: (answer: ShortcutAnswer) => settle(answer) };
                },
            },
            promptText: enInstant,
            inputDevice: { idleMs: () => 0 },
            moveWaitNotice: { show: () => undefined },
            playerAdapter: adapter,
            turnEngine: Object.assign(engine, { reviveDownedPlayer: (hp: number) => void (self.hp = hp) }),
            entityGrid: { remove: () => undefined, getAllAllies: () => [] },
            activeMissions: (options.jobs ?? [SOS]).map(mission => ({ mission, doc: null })),
            sharedMissionsDone: new Set(),
            foundMissionItems: new Set(),
            unfinishedFloorMissions: () => [],
            stairsVote: null,
            waitingAtStairs: false,
            floorWaitScreen: new FloorWaitService(),
            leavingQuestion: null,
            leavingQuestionBuild: 0,
            exitPlace: 0,
            performFloorAdvance: async () => {
                const from = client.here?.floor ?? STAIRS;
                const to = (call(scene, 'takeShortcut') as number | undefined) ?? from + 1;
                went.push({ floor: to, at: Date.now() });
                run.noteShortcut(from, to);
                teardown();
                if (!client.here) return;
                client.here = { floor: to, location: 'dungeon' };
                client.sync.startFloor(to);
                call(scene, 'wakeDownedOnNewFloor');
            },
        });
        const teardown = (sameFloor = false) => {
            call(scene, 'retireLeavingQuestion');
            call(scene, 'clearStairsVote');
            (scene as unknown as { partyShortcut?: { stop(same: boolean): void } }).partyShortcut?.stop(sameFloor);
            client.sync.stopFloor();
        };
        Object.assign(self, {
            scene,
            async stairs(answer: ShortcutAnswer | boolean) {
                const step = engine.onConfirmStairs!();
                await deliver();
                if (typeof answer === 'boolean') answerPlain!(answer);
                else answerOffer(answer);
                if (await step) await call(scene, 'leaveFloorByStairs');
                await deliver();
            },
            quit() {
                net.drop(client);
                for (const other of net.others(id)) (other.session as Session).onVotePeerLeave?.(id);
                (session as Session).onVoteSessionLeave?.();
                // As every client's presence tick does
                for (const other of players) if (other.net.here) other.net.sync.reevaluateHost();
            },
        });
        call(scene, 'wireLeavingQuestions', engine);
        if (!options.old) call(scene, 'wireStairsVote');
        else session.onStairsVote = (payload, from) => call(scene, 'joinTeammateStairsVote', payload, from);
        players.push(self);
        return self;
    }
    let players: Player[] = [];
    const old = new Set<string>();
    beforeEach(() => { players = []; old.clear(); });

    /** Everybody on one floor; `aaa` is the floor's host. */
    function party(...options: PlayerOptions[]): Player[] {
        const made = options.map((own, i) => player('abcdef'[i].repeat(3), own));
        net.start();
        for (const { net: { sync }, scene } of made) {
            sync.onPartyExit = () => (call(scene, 'shortcutQuestion') as { review(): void }).review();
        }
        return made;
    }
    const three = (...over: PlayerOptions[]) => party(...[0, 1, 2].map(i => over[i] ?? {}));
    const floors = (all: Player[]) => all.map(p => p.went.map(({ floor }) => floor));
    const together = (all: Player[], floor: number) => {
        expect(floors(all)).toEqual(all.map(() => [floor]));
        expect(new Set(all.map(p => p.went[0].at)).size, 'at the same moment').toBe(1);
    };
    const pass = async (ms: number) => { await vi.advanceTimersByTimeAsync(ms); await deliver(); };

    describe('everybody says yes', () => {
        it.each([['the floor host', 0], ['a guest', 2]] as const)('asked by %s: the party leaves at once and lands on one floor', async (_who, at) => {
            const all = three();
            const asker = all[at];
            const others = all.filter(p => p !== asker);
            await asker.stairs('shortcut');
            expect(asker.log).toEqual(['You asked your team about the shortcut. (20s)']);
            expect(asker.scene.waitingAtStairs, 'off the board, as at the stairs').toBe(true);
            expect(asker.asked).toBeNull();
            for (const p of others) {
                expect(p.asked?.data).toEqual({
                    title: 'Take the shortcut?',
                    body: `Team ${asker.net.id} found a tunnel to B30F. It skips 11 floors, and you will miss everything on them. You go only if everybody says yes.`,
                    note: '20 seconds to answer. No answer means no.',
                    confirmLabel: 'Yes',
                    cancelLabel: 'No, take the stairs',
                    defaultTo: 'cancel',
                });
            }
            await pass(5_000);
            others[0].asked!.answer(true);
            await pass(1_000);
            expect(floors(all), 'one has not answered').toEqual([[], [], []]);
            others[1].asked!.answer(true);
            await pass(0);
            together(all, LANDING);
            for (const p of all) {
                expect([p.run.floorsSkipped(), p.run.shortcutLanding()]).toEqual([11, LANDING]);
                expect(p.log).not.toContain('Onward! The party moves to the next floor.');
                expect(p.reports).toEqual([]);
            }
            // …and nothing of it is left on the new floor
            await pass(60_000);
            together(all, LANDING);
        });

        it('nobody waits for an open move decision, which is the Pit’s rule', async () => {
            const all = three();
            const prompt = call(all[1].scene, 'moveWait') as { hold(secret: number): boolean };
            expect(prompt.hold(0)).toBe(false);
            await all[0].stairs('shortcut');
            for (const p of all.slice(1)) p.asked!.answer(true);
            await pass(0);
            together(all, LANDING);
        });

        it('a host that never gives the word costs a bounded wait, and all land on the same floor', async () => {
            const all = three();
            all[0].net.sync.askToLeave = () => undefined;
            for (const p of all) (p.net.sync as unknown as { releaseLeave(): void }).releaseLeave = () => undefined;
            await all[1].stairs('shortcut');
            for (const p of [all[0], all[2]]) p.asked!.answer(true);
            await pass(BALANCE.partyLeave.wordTimeoutMs / 2);
            expect(floors(all)).toEqual([[], [], []]);
            await pass(BALANCE.partyLeave.wordTimeoutMs);
            expect(floors(all)).toEqual([[LANDING], [LANDING], [LANDING]]);
        });

        it('the floor host is down when a guest asks: it is not asked, and is carried along', async () => {
            const all = three();
            all[0].hp = 0;
            await all[1].stairs('shortcut');
            expect(all[0].asked, 'a member who is down is asked nothing').toBeNull();
            all[2].asked!.answer(true);
            await pass(0);
            together(all, LANDING);
            expect(all[0].hp).toBe(1);
        });

        it('one who said yes and walks onto the stairs waits there, and opens no stairs vote', async () => {
            const all = three();
            await all[0].stairs('shortcut');
            all[1].asked!.answer(true);
            await deliver();
            await all[1].stairs(true);
            expect(all.map(p => p.scene.stairsVote)).toEqual([null, null, null]);
            await pass(VOTE);
            expect(floors(all)).toEqual([[], [], []]);
            all[2].asked!.answer(true);
            await pass(0);
            together(all, LANDING);
        });
    });

    describe('not everybody does', () => {
        it('a no opens the ordinary stairs vote at once: one floor down, together, and nobody is named', async () => {
            const all = three();
            await all[0].stairs('shortcut');
            await pass(3_000);
            const start = Date.now();
            all[1].asked!.answer(false);
            await pass(0);
            expect(all[2].asked, 'the question goes with it').toBeNull();
            for (const p of all) {
                expect(p.log.filter(line => line === REFUSED)).toHaveLength(1);
                expect(p.scene.stairsVote).not.toBeNull();
                expect(p.log.slice(p.log.indexOf(REFUSED) + 1).join(' ')).not.toMatch(/Team (aaa|bbb|ccc)/);
            }
            await pass(VOTE - 1);
            expect(floors(all)).toEqual([[], [], []]);
            await pass(1);
            together(all, STAIRS + 1);
            expect(all[0].went[0].at).toBe(start + VOTE);
            expect(all.map(p => p.run.floorsSkipped())).toEqual([0, 0, 0]);
            expect(all.flatMap(p => p.reports), 'a no is no disagreement').toEqual([]);
        });

        it('silence is a no after 20 seconds', async () => {
            const all = three();
            await all[0].stairs('shortcut');
            all[1].asked!.answer(true);
            await pass(ASKED - 1);
            expect(all[2].asked).not.toBeNull();
            expect(all[0].log).not.toContain(REFUSED);
            await pass(BALANCE.partyVoteRetryMs);
            expect(all.map(p => p.asked)).toEqual([null, null, null]);
            for (const p of all) expect(p.log).toContain(REFUSED);
            await pass(VOTE);
            together(all, STAIRS + 1);
        });

        it('the party is not asked again on that floor, also when a floor rebuild took the stairs vote', async () => {
            const all = three();
            await all[0].stairs('shortcut');
            all[1].asked!.answer(false);
            await pass(0);
            const [, , c] = all;
            for (const p of all) call(p.scene, 'clearStairsVote');
            const step = c.stairs(false);
            await deliver();
            expect(c.offer).toBeNull();
            await step;
            expect(call(c.scene, 'mayFindShortcut')).toBe(false);
        });

        it('one member’s rule names another floor: nobody jumps, it asks them nothing, and it is reported', async () => {
            const all = three({}, {}, { jobs: [SOS, job('daily-1', 29, { type: 'escort', kind: 'daily' })] });
            await all[0].stairs('shortcut');
            expect(all[2].asked).toBeNull();
            await pass(VOTE);
            together(all, STAIRS + 1);
            expect(all[2].reports).toEqual([['dungeon/shortcut-disagree', expect.any(String), { floor: '18', landing: '30', own: 'null' }]]);
            expect([...all[0].reports, ...all[1].reports]).toEqual([]);
        });

        it.each([
            ['other floors skipped', { skipped: 14 }],
            ['another scene due for the player who set out', { storyBeats: ['act4.lost-and-found'] }],
        ] as const)('%s decides the same way', async (name, over) => {
            const all = three({}, over as PlayerOptions);
            await all[0].stairs('shortcut');
            await pass(0);
            // The Lost and Found is on another dungeon's floor: no disagreement at all
            if (name.startsWith('another')) expect(all[1].asked).not.toBeNull();
            else expect(all[1].reports).toHaveLength(1);
        });

        it('a member who never cleared the dungeon says no without a word, and nothing is wrong', async () => {
            const all = three({}, {}, { cleared: false });
            await all[0].stairs('shortcut');
            expect(all[2].asked).toBeNull();
            await pass(VOTE);
            together(all, STAIRS + 1);
            expect(all.flatMap(p => p.reports)).toEqual([]);
        });

        it('a stairs vote a teammate opened at the same moment wins', async () => {
            const all = three();
            // On the stairs with the shortcut in hand…
            Object.assign(all[0].scene, { shortcutPending: { from: STAIRS, landing: LANDING } });
            void call(all[0].scene, 'leaveFloorByStairs');
            // …as a teammate drops through a pitfall, which asks nothing
            void call(all[1].scene, 'leaveFloorByStairs');
            await deliver();
            expect(all.map(p => p.asked)).toEqual([null, null, null]);
            await pass(VOTE);
            together(all, STAIRS + 1);
        });
    });

    describe('a member who is down', () => {
        it('is not asked, and lands with the party at 1 HP', async () => {
            const all = three();
            all[2].hp = 0;
            await all[0].stairs('shortcut');
            expect(all[2].asked).toBeNull();
            all[1].asked!.answer(true);
            await pass(0);
            together(all, LANDING);
            expect(all.map(p => p.hp)).toEqual([20, 20, 1]);
            expect(all[2].log).toContain(enInstant('dungeon.log.party.woke-on-new-floor'));
        });

        it('one who goes down with the question open is no longer asked', async () => {
            const all = three();
            await all[0].stairs('shortcut');
            expect(all[2].asked).not.toBeNull();
            all[2].hp = 0;
            Object.assign(all[2].scene, { partyFootingNow: () => 'standing' });
            expect(call(all[2].scene, 'goDownNotOut')).toBe(true);
            await deliver();
            expect(all[2].asked).toBeNull();
            all[1].asked!.answer(true);
            await pass(0);
            together(all, LANDING);
        });

        it('takes the stairs with the party after a no', async () => {
            const all = three();
            all[2].hp = 0;
            await all[0].stairs('shortcut');
            all[1].asked!.answer(false);
            await pass(VOTE);
            together(all, STAIRS + 1);
            expect(all[2].hp).toBe(1);
        });
    });

    describe('somebody leaves with the question open', () => {
        it('a member who has not answered is not waited for', async () => {
            const all = three();
            await all[0].stairs('shortcut');
            all[1].asked!.answer(true);
            await pass(0);
            all[2].quit();
            await pass(BALANCE.partyVoteRetryMs);
            together(all.slice(0, 2), LANDING);
            expect(all[2].asked).toBeNull();
            expect(all[2].went).toEqual([]);
        });

        it('the floor host: the next host counts the answers and gives the word', async () => {
            const all = three();
            const [host, b, c] = all;
            await b.stairs('shortcut');
            expect([host.asked, c.asked]).not.toContain(null);
            host.quit();
            await pass(1_000);
            expect(floors([b, c])).toEqual([[], []]);
            c.asked!.answer(true);
            await pass(BALANCE.partyLeave.wordTimeoutMs + 2_000);
            expect(floors([b, c])).toEqual([[LANDING], [LANDING]]);
        });

        it('the player on the stairs, and somebody says no: the others still take the stairs', async () => {
            const all = three();
            const [a, b, c] = all;
            await c.stairs('shortcut');
            c.quit();
            await pass(0);
            expect(floors([c]), 'alone now, one floor down').toEqual([[STAIRS + 1]]);
            a.asked!.answer(false);
            await pass(VOTE);
            together([a, b], STAIRS + 1);
        });
    });

    describe('nothing is offered', () => {
        const plainOnly = async (asker: Player) => {
            const step = asker.stairs(false);
            await deliver();
            expect(asker.offer).toBeNull();
            await step;
            expect(asker.log).not.toContain('You asked your team about the shortcut. (20s)');
        };

        it('with an older build in the party, and the stairs work as they always did', async () => {
            const all = three({}, {}, { old: true });
            await plainOnly(all[0]);
            await all[0].stairs(true);
            await pass(VOTE);
            together(all, STAIRS + 1);
        });

        it('while a member is on another floor of the dungeon', async () => {
            const all = three();
            all[2].net.here = { floor: STAIRS - 1, location: 'dungeon' };
            await plainOnly(all[0]);
        });

        it('while a stairs vote is open', async () => {
            const all = three();
            void call(all[1].scene, 'leaveFloorByStairs');
            await deliver();
            await plainOnly(all[0]);
        });

        it('with somebody on the run whose first clear caps it', async () => {
            const all = three();
            for (const p of all) p.run.setHostFirstClear(true);
            await plainOnly(all[0]);
        });

        it('on a run whose starter said nothing of shortcuts', async () => {
            const all = three();
            for (const p of all) p.run.followShortcuts({});
            await plainOnly(all[0]);
        });
    });

    it('a teammate in town does not count: the two in the dungeon decide', async () => {
        const all = three();
        all[2].net.here = { floor: 0, location: 'hub' };
        await all[0].stairs('shortcut');
        expect(all[2].asked).toBeNull();
        all[1].asked!.answer(true);
        await pass(0);
        together(all.slice(0, 2), LANDING);
    });

    it('the floor going takes the question away, and a late answer does nothing', async () => {
        const all = three();
        await all[0].stairs('shortcut');
        const late = all[1].asked!;
        void (all[1].scene as unknown as { performFloorAdvance(): Promise<void> }).performFloorAdvance();
        await deliver();
        expect(all[1].asked).toBeNull();
        late.answer(true);
        await pass(0);
        expect(all[1].went.map(({ floor }) => floor)).toEqual([STAIRS + 1]);
        expect(all[1].log).not.toContain(REFUSED);
    });
});

describe('with the switch off, a party', () => {
    useRescueShortcuts(false);

    it('is offered nothing at the stairs', () => {
        const scene = Object.assign(Object.create(DungeonScene.prototype) as object, { run: { isActive: () => true } });
        expect(call(scene, 'mayFindShortcut')).toBe(false);
    });
});
