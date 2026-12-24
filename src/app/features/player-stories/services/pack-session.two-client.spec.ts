import { EnvironmentInjector, createEnvironmentInjector, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { TranslationService } from '@singularity/ngx-utils';
import { SCENE_PACK_FORMAT, SCENE_PACK_VERSION, scenePackHash, type ScenePack, type ScenePackBlock } from '@singularity/pmd-contracts';
import { NEVER } from 'rxjs';
import type { JoinRoomConfig, joinRoom } from '../../multiplayer/lib/room-transport';
import { EN_PACK } from '../../../../testing/en-pack';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../core/services/save/save.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { PartySceneWaitService } from '../../multiplayer/services/party-scene-wait.service';
import { JOIN_ROOM, PartySessionService } from '../../multiplayer/services/party-session.service';
import { PartyVoteService } from '../../multiplayer/services/party-vote.service';
import { StoryScript } from '../../story/lib/story-script';
import { StorySayService } from '../../story/services/story-say.service';
import type { StoryLine, StorySceneSkip, StoryTextResult } from '../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { PlayerReportService } from '../../town/services/player-card/player-report.service';
import { PackSpeech } from '../lib/pack-speech';
import { ScenePackPlayer, type PackPlayOptions, type PackStage } from '../scenes/scene-pack-player';
import { PackSessionService } from './pack-session.service';
import { PACK_SESSION_LOADER, PartyStoryListener } from './party-story-listener';
import { PlayerStoryStore } from './player-story.store';
import { ScenePackPlayerService } from './scene-pack-player.service';

/**
 * Two clients, one story (doc 90 §9, PS-12): the real party session over a
 * fake bus that delivers as Trystero would, the real party vote, the real
 * stepper and player, and the real `PackSessionService` on each side. Only
 * the box, the stage and the dialogs are stand-ins.
 *
 * The host offers; the guest's prompt answers Watch; the story crosses the
 * wire once and is checked; both play it. The guest reads faster, so it
 * waits at the choice until the host's stream gets there, and a stale
 * phase delivered late moves nothing. The choice is a party vote that
 * resolves to one verdict, and both clients follow it to the same scene.
 */

const CODE = 'ABCDEF';

interface Action {
    send: (payload: unknown, options?: { target: string }) => Promise<void>;
    onMessage?: (payload: unknown, context: { peerId: string }) => void;
}

interface FakeRoom {
    peerId: string;
    actions: Map<string, Action>;
    connected: Set<string>;
    onPeerJoin?: (peerId: string) => void;
    onPeerLeave?: (peerId: string) => void;
}

/** `party-receive-budget.spec.ts`'s bus: broadcast, targets, a connect step; JSON on the wire. */
function partyBus() {
    const rooms: FakeRoom[] = [];
    const fake = ((_config: JoinRoomConfig) => {
        const room: FakeRoom = { peerId: `peer-${rooms.length}`, actions: new Map(), connected: new Set() };
        rooms.push(room);
        return {
            makeAction: (name: string) => {
                const action: Action = {
                    send: (payload: unknown, options?: { target: string }) => {
                        const wire = JSON.parse(JSON.stringify(payload)) as unknown;
                        for (const other of rooms) {
                            if (other === room || !room.connected.has(other.peerId)) continue;
                            if (options && options.target !== other.peerId) continue;
                            other.actions.get(name)?.onMessage?.(wire, { peerId: room.peerId });
                        }
                        return Promise.resolve();
                    },
                };
                room.actions.set(name, action);
                return action;
            },
            getPeers: () => Object.fromEntries([...room.connected].map(id => [id, {}])),
            leave: () => Promise.resolve(),
            set onPeerJoin(handler: (peerId: string) => void) {
                room.onPeerJoin = handler;
            },
            set onPeerLeave(handler: (peerId: string) => void) {
                room.onPeerLeave = handler;
            },
        } as unknown as ReturnType<typeof joinRoom>;
    }) as unknown as typeof joinRoom;
    TestBed.overrideProvider(JOIN_ROOM, { useValue: fake });
    const linkPeers = (a: FakeRoom, b: FakeRoom): void => {
        a.connected.add(b.peerId);
        b.connected.add(a.peerId);
        a.onPeerJoin?.(b.peerId);
        b.onPeerJoin?.(a.peerId);
    };
    return { rooms, linkPeers };
}

const script = new StoryScript(
    { instant: (key: string) => `[${key}]` },
    { hero: { species: 'Pikachu', dexNo: 25, name: 'Pika' }, partner: { species: 'Eevee', dexNo: 133, name: 'Vee' } },
);

const line = (text: string): ScenePackBlock => ({ kind: 'line', who: 'narrator', say: { text } });

/** Two lines, a party choice whose two answers lead to two scenes, and a local choice in each. */
const STORY: ScenePack = {
    format: SCENE_PACK_FORMAT,
    version: SCENE_PACK_VERSION,
    id: '00000000-0000-4000-8000-000000000003',
    title: { text: 'The fork' },
    lang: 'en',
    cast: [],
    premises: [],
    images: [],
    acts: [
        {
            id: 'a',
            title: { text: 'A' },
            scenes: [
                {
                    id: 's',
                    title: { text: 'Start' },
                    stage: { blank: true },
                    blocks: [
                        line('s1'),
                        line('s2'),
                        {
                            kind: 'choice',
                            id: 'way',
                            prompt: { text: 'Which way?' },
                            options: [
                                { id: 'left', label: { text: 'Left' }, replies: [line('went left'), { kind: 'goto', act: 'a', scene: 'l' }] },
                                { id: 'right', label: { text: 'Right' }, replies: [line('went right'), { kind: 'goto', act: 'a', scene: 'r' }] },
                            ],
                        },
                    ],
                },
                {
                    id: 'l',
                    title: { text: 'Left' },
                    stage: { blank: true },
                    blocks: [
                        line('l1'),
                        {
                            kind: 'choice',
                            id: 'mood',
                            prompt: { text: 'How do you feel?' },
                            local: true,
                            options: [
                                { id: 'glad', label: { text: 'Glad' }, replies: [line('glad')] },
                                { id: 'sad', label: { text: 'Sad' }, replies: [line('sad')] },
                            ],
                        },
                        { kind: 'end' },
                    ],
                },
                {
                    id: 'r',
                    title: { text: 'Right' },
                    stage: { blank: true },
                    blocks: [
                        line('r1'),
                        {
                            kind: 'choice',
                            id: 'moodR',
                            prompt: { text: 'How do you feel?' },
                            local: true,
                            options: [
                                { id: 'glad', label: { text: 'Glad' }, replies: [line('glad')] },
                                { id: 'sad', label: { text: 'Sad' }, replies: [line('sad')] },
                            ],
                        },
                        { kind: 'end' },
                    ],
                },
            ],
        },
    ],
    start: { act: 'a', scene: 's' },
};

interface Deferred {
    promise: Promise<void>;
    resolve: () => void;
}

function deferred(): Deferred {
    let resolve!: () => void;
    const promise = new Promise<void>(done => {
        resolve = done;
    });
    return { promise, resolve };
}

/**
 * One player's box: what it showed, and its own picks. A batch holding
 * `holdOn` waits for `hold`; on `leaveOn` the player presses the box's
 * Stop watching, which closes it (the batch's later lines are never shown).
 */
function box(picks: Record<string, string>, hold?: { holdOn?: string; gate?: Deferred; leaveOn?: string }) {
    const shown: string[] = [];
    const say = async (lines: (string | StoryLine)[], leave?: StorySceneSkip): Promise<StoryTextResult> => {
        const result: StoryTextResult = {};
        for (const raw of lines) {
            const entry = typeof raw === 'string' ? { text: raw } : raw;
            shown.push(entry.text);
            if (hold?.gate && entry.text === hold.holdOn) await hold.gate.promise;
            if (leave && entry.text === hold?.leaveOn) {
                leave.skip();
                return result;
            }
            const choice = entry.choice;
            if (!choice) continue;
            const pick = picks[choice.id] ?? choice.options[0]!.key;
            if (choice.party) {
                choice.party.choose(pick);
                result[choice.id] = await choice.party.result;
            } else {
                result[choice.id] = pick;
            }
        }
        return result;
    };
    return { shown, say };
}

describe('a story shown to the party: two clients (doc 90 §9)', () => {
    const sessions: PartySessionService[] = [];
    const injectors: EnvironmentInjector[] = [];
    const errors: unknown[] = [];

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(1_000_000);
        errors.length = 0;
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: SaveService,
                    useValue: {
                        profileChanges: () => NEVER,
                        getProfile: async () => ({ teamName: 'Team', rankPoints: 0 }),
                        getLeader: async () => ({ species: 'Pikachu' }),
                    },
                },
            ],
        });
    });

    afterEach(async () => {
        for (const injector of injectors.splice(0)) injector.destroy();
        await Promise.all(sessions.splice(0).map(session => session.leaveParty()));
        TestBed.resetTestingModule();
        vi.useRealTimers();
    });

    /** One client: its own party session, vote, waiting notice, listener and story session over its own box. */
    function client(session: PartySessionService, playerBox: ReturnType<typeof box>, watch = true) {
        const played: { pack: ScenePack; opts: PackPlayOptions }[] = [];
        const stage: PackStage = {
            setScene: async (_act, scene) => {
                playerBox.shown.push(`scene:${scene.id}`);
                return { missingPicture: null };
            },
            direct: async () => undefined,
            strike: async () => undefined,
        };
        const injector = createEnvironmentInjector(
            [
                { provide: PartySessionService, useValue: session },
                { provide: PartyVoteService, useClass: PartyVoteService },
                { provide: PartySceneWaitService, useClass: PartySceneWaitService },
                { provide: PackSessionService, useClass: PackSessionService },
                { provide: PartyStoryListener, useClass: PartyStoryListener },
                {
                    provide: PACK_SESSION_LOADER,
                    useFactory: () => {
                        const story = inject(PackSessionService);
                        return () => Promise.resolve(story);
                    },
                },
                {
                    provide: ScenePackPlayerService,
                    useValue: {
                        play: async (pack: ScenePack, opts: PackPlayOptions) => {
                            played.push({ pack, opts });
                            const speech = new PackSpeech(pack, { script, teamName: 'Team', speciesName: species => species });
                            // As the real service: the guest's Stop watching rides on every line of the box.
                            const player = new ScenePackPlayer({ say: lines => playerBox.say(lines, opts.party?.leave), stage, speech });
                            return { ok: true, result: await player.play(pack, opts) };
                        },
                    },
                },
                {
                    provide: DialogService,
                    useValue: {
                        ask: () => ({ ref: { close: () => undefined }, answer: Promise.resolve(watch) }),
                        closeAll: () => undefined,
                    },
                },
                {
                    provide: StorySayService,
                    useValue: {
                        createSession: () => ({ say: (lines: (string | StoryLine)[]) => playerBox.say(lines), retire: () => undefined, close: () => undefined }),
                    },
                },
                { provide: TranslateService, useValue: { translations: { en: EN_PACK } } },
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                { provide: PlayerStoryStore, useValue: { available: false } },
                { provide: PlayerReportService, useValue: { report: () => Promise.resolve('sent') } },
                { provide: PmdAuthService, useValue: { isSignedIn: () => false } },
                {
                    provide: CrashReportService,
                    useValue: { reportRejection: () => (error: unknown) => void errors.push(error) },
                },
            ],
            TestBed.inject(EnvironmentInjector),
        );
        injectors.push(injector);
        injector.get(PartyStoryListener).start();
        return {
            story: injector.get(PackSessionService),
            wait: injector.get(PartySceneWaitService),
            played,
        };
    }

    async function pair() {
        const bus = partyBus();
        const open = async (joinedBy: 'create' | 'join') => {
            const session = TestBed.runInInjectionContext(() => new PartySessionService());
            sessions.push(session);
            await session.joinParty(CODE, joinedBy);
            return session;
        };
        const hostSession = await open('create');
        const guestSession = await open('join');
        bus.linkPeers(bus.rooms[0]!, bus.rooms[1]!);
        vi.setSystemTime(Date.now() + BALANCE.partyFullRefusalWindowMs);
        for (let i = 0; i < 5; i++) await Promise.resolve();
        return { hostSession, guestSession, rooms: bus.rooms };
    }

    it('plays one story on both clients: the guest waits for the host, a stale phase moves nothing, and the vote resolves', async () => {
        const { hostSession, guestSession, rooms } = await pair();
        const gate = deferred();
        const hostBox = box({ way: 'right', mood: 'sad', moodR: 'sad' }, { holdOn: 's1', gate });
        const guestBox = box({ way: 'left', mood: 'glad', moodR: 'glad' });
        const host = client(hostSession, hostBox);
        const guest = client(guestSession, guestBox);

        const shown = host.story.show(STORY);

        // The guest said Watch, got the story off the wire (checked), and read ahead to the choice:
        // it waits there, the host still on its first lines, with the party's notice up.
        await vi.waitFor(() => expect(guest.wait.notice()?.messageKey).toBe('story.playerStories.party.wait'));
        expect(guest.played).toHaveLength(1);
        expect(guest.played[0]!.pack).toEqual(STORY);
        expect(guestBox.shown).toEqual(['scene:s', 's1', 's2']);
        expect(hostBox.shown).toEqual(['scene:s', 's1']);

        // A stale phase (the scene's start, delivered late) and a duplicate leave the guest where it is.
        const hostRoom = rooms[0]!;
        const phases = guestSession as unknown as { onStoryPhase: (message: unknown, from: string) => void };
        const hash = await scenePackHash(STORY);
        phases.onStoryPhase({ k: 'phase', hash, scene: 's', step: 0, watchers: [] }, hostRoom.peerId);
        phases.onStoryPhase({ k: 'phase', hash, scene: 's', step: 1, watchers: [] }, hostRoom.peerId);
        for (let i = 0; i < 5; i++) await Promise.resolve();
        expect(guestBox.shown).toEqual(['scene:s', 's1', 's2']);
        expect(guest.wait.notice()).not.toBeNull();

        // The host reads on and reaches the choice: the guest is let go, and both vote.
        gate.resolve();
        expect(await shown).toBe('shown');
        await vi.waitFor(() => expect(guest.story.inSitting()).toBe(false));
        expect(guest.wait.notice()).toBeNull();

        // One verdict, a tie broken the same on both: both clients went the same way.
        const hostWay = hostBox.shown.find(text => text === 'went left' || text === 'went right');
        const guestWay = guestBox.shown.find(text => text === 'went left' || text === 'went right');
        expect(hostWay).toBeDefined();
        expect(guestWay).toBe(hostWay);
        const scene = hostWay === 'went left' ? 'scene:l' : 'scene:r';
        expect(hostBox.shown).toContain(scene);
        expect(guestBox.shown).toContain(scene);
        // The local choice was each player's own.
        expect(hostBox.shown).toContain('sad');
        expect(guestBox.shown).toContain('glad');
        // The guest's box closed on whose story it was.
        expect(guestBox.shown.at(-1)).toBe('story.playerStories.party.closing.line');
        // The guest played the host's premises (this story asks none).
        expect(guest.played[0]!.opts.premises).toEqual({});
        expect(errors).toEqual([]);
    });

    it('lets a guest stop watching from inside the box, mid-batch: the host hears it, and the closing box says so', async () => {
        const { hostSession, guestSession } = await pair();
        const hostBox = box({});
        const guestBox = box({}, { leaveOn: 's1' });
        const host = client(hostSession, hostBox);
        const guest = client(guestSession, guestBox);

        expect(await host.story.show(STORY)).toBe('shown');
        await vi.waitFor(() => expect(guest.story.inSitting()).toBe(false));

        // The host's box offers nothing; the guest's carries Stop watching.
        expect(host.played[0]!.opts.party?.leave).toBeUndefined();
        expect(guest.played[0]!.opts.party?.leave?.label).toBe('story.playerStories.party.stopWatching');
        // Nothing after the line it was pressed on: not the rest of the batch, not the choice.
        expect(guestBox.shown).toEqual(['scene:s', 's1', 'story.playerStories.party.closing.stopped']);
        expect(guest.wait.notice()).toBeNull();
        // The host played on to its end, the vote its own once the guest declined.
        expect(hostBox.shown).toContain('Which way?');
        expect(hostBox.shown.some(text => text === 'glad' || text === 'sad')).toBe(true);
        expect(errors).toEqual([]);
    });

    it('plays nothing when nobody watches, and says so', async () => {
        const { hostSession, guestSession } = await pair();
        const hostBox = box({});
        const host = client(hostSession, hostBox);
        // The guest says Not now.
        const guest = client(guestSession, box({}), false);

        expect(await host.story.show(STORY)).toBe('nobody');
        expect(hostBox.shown).toEqual([]);
        expect(guest.played).toEqual([]);
    });

    it('does not offer a story that stands a scene on a map, nor to a party of one', async () => {
        const { hostSession } = await pair();
        const host = client(hostSession, box({}));
        const onMap: ScenePack = {
            ...STORY,
            acts: [{ ...STORY.acts[0]!, scenes: [{ ...STORY.acts[0]!.scenes[0]!, stage: { map: 'square' } }, ...STORY.acts[0]!.scenes.slice(1)] }],
        };

        expect(await host.story.show(onMap)).toBe('solo');
        await hostSession.leaveParty();
        expect(await host.story.show(STORY)).toBe('alone');
    });
});
