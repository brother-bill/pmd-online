import { TestBed } from '@angular/core/testing';
import { BugReportConnectionSchema } from '@singularity/pmd-contracts';
import { BuildVersionService } from '../../../core/services/build-version/build-version.service';
import { UiSettingsService } from '../../../core/services/ui-settings/ui-settings.service';
import type { MpLogEntry } from '../../../shared/lib/net/mp-event-log';
import type { FloorRoundDiagnostics, PartyConnectionDiagnostics } from '../lib/connection-diagnostics';
import { ChatService } from './chat.service';
import { FloorSyncService } from './floor-sync.service';
import { IssueSummaryService } from './issue-summary.service';
import { MpEventLogService } from './mp-event-log.service';
import { PartySessionService } from './party-session.service';
import { WorldAvailabilityService } from './world-availability.service';

/**
 * `IssueSummaryService`'s Report a bug half (#6942): the connection section,
 * the floor's round state aliased, and null for a session with nothing online.
 */

const BOB = 'p-bob-Hh3Jk9Lm2Nn4';
const CY = 'p-cy-Zz8Yy7Xx6Ww5';
const ALIASES: Record<string, string> = { [BOB]: 'P1', [CY]: 'P2' };

function floorRound(): FloorRoundDiagnostics {
    return {
        floor: 3,
        hostId: BOB,
        hosting: false,
        seq: 10,
        round: 4,
        engine: null,
        desync: null,
        lastDesync: null,
        lastUnstuck: null,
        resyncing: false,
        recovering: false,
        handover: false,
        turn: {
            open: true,
            engaged: true,
            spent: 0,
            allowance: 1,
            pendingSpends: 0,
            catchingUp: false,
            pendingEffects: 0,
            pendingWork: 0,
            waitingOn: [CY],
        },
    };
}

describe('IssueSummaryService: the bug report connection section (#6942)', () => {
    let inParty: boolean;
    let round: FloorRoundDiagnostics | null;
    let events: MpLogEntry[];
    let partyTraffic: number;
    let chatUnlocked: boolean;

    function setup(): IssueSummaryService {
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: PartySessionService,
                    useValue: {
                        connectionDiagnostics: async (): Promise<PartyConnectionDiagnostics> => ({
                            measuredAt: '2026-12-17T12:00:00.000Z',
                            joinedBy: inParty ? 'join' : null,
                            firstPeerAfterJoinMs: null,
                            relays: [],
                            peers: [],
                            attempts: [],
                        }),
                        localWhereabouts: () => (round ? { location: 'dungeon', floor: 3 } : { location: 'hub', floor: 0 }),
                        isActive: () => inParty,
                        peers: () => (inParty ? [{ peerId: BOB }] : []),
                        inWorld: () => false,
                        worldState: () => ({ state: 'off' }),
                        worldTransitions: () => [],
                    },
                },
                {
                    provide: MpEventLogService,
                    useValue: {
                        alias: (peerId: string) => ALIASES[peerId] ?? 'P9',
                        snapshot: () => events,
                        attemptSnapshots: () => [],
                        summary: () => ({
                            entries: events.length,
                            dropped: 0,
                            sessionMs: 5_000,
                            traffic: { party: { send: partyTraffic, recv: 0 }, world: { send: 0, recv: 0 } },
                            rtt: [],
                            host: round ? 'P1' : null,
                            hostChanges: 0,
                            desyncs: 0,
                            recoveries: 0,
                        }),
                    },
                },
                { provide: BuildVersionService, useValue: { version: () => '2026.12.17+abc1234' } },
                {
                    provide: FloorSyncService,
                    useValue: {
                        roundDiagnostics: () => round,
                        intentDeliveryStats: () => null,
                        turnClocks: () => new Map(),
                    },
                },
                { provide: ChatService, useValue: { chatEnabled: () => chatUnlocked } },
                { provide: UiSettingsService, useValue: { chatUi: () => 'hide' } },
                { provide: WorldAvailabilityService, useValue: { cause: () => null } },
            ],
        });
        return TestBed.inject(IssueSummaryService);
    }

    beforeEach(() => {
        inParty = false;
        round = null;
        events = [];
        partyTraffic = 0;
        chatUnlocked = false;
    });
    afterEach(() => TestBed.resetTestingModule());

    it('swaps every peer id in the round state for its event-log alias', () => {
        round = floorRound();
        const aliased = setup().aliasedRoundDiagnostics();
        expect(aliased?.hostId).toBe('P1');
        expect(aliased?.turn.waitingOn).toEqual(['P2']);
        expect(JSON.stringify(aliased)).not.toMatch(/p-bob|p-cy/);
    });

    it('reads the chat unlock and the Show or Hide setting, in the summary too (report 8108)', async () => {
        const service = setup();
        expect(service.chat()).toEqual({ unlocked: false, ui: 'hide' });
        chatUnlocked = true;
        expect((await service.summary()).chat).toEqual({ unlocked: true, ui: 'hide' });
    });

    it('has no round state off a floor', () => {
        expect(setup().aliasedRoundDiagnostics()).toBeNull();
    });

    it('is null for a session with no party, no Zosma and no join attempt', async () => {
        await expect(setup().bugReportConnection()).resolves.toBeNull();
    });

    it('carries the round, aliased, and the newest 30 entries for a party on a floor', async () => {
        inParty = true;
        partyTraffic = 50;
        round = floorRound();
        events = Array.from({ length: 50 }, (_, t): MpLogEntry => ({ t, room: 'party', dir: 'recv', kind: 'event', peer: 'P1' }));
        const section = await setup().bugReportConnection();
        expect(BugReportConnectionSchema.safeParse(section).success).toBe(true);
        expect(section?.party).toEqual({ active: true, size: 2 });
        expect(section?.round).toMatchObject({ floor: 3, hostId: 'P1', turn: { waitingOn: ['P2'] } });
        expect(section?.recentEvents).toHaveLength(30);
        expect(section?.recentEvents[0].t).toBe(20);
        expect(JSON.stringify(section)).not.toMatch(/p-bob|p-cy/);
    });

    it('is a section after a party that has ended, by its traffic alone', async () => {
        partyTraffic = 3;
        const section = await setup().bugReportConnection();
        expect(section?.party).toEqual({ active: false, size: 1 });
        expect(section?.round).toBeNull();
    });
});
