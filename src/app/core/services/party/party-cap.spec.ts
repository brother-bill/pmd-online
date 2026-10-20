import { MAX_VOTE_OPTIONS } from '../../../shared/lib/multiplayer/party-vote';
import { NEVER } from 'rxjs';
import { TestBed } from '@angular/core/testing';
import { PartySessionService } from './party-session.service';
import { SaveService } from '../save/save.service';
import { BALANCE, BOARD } from '../../../shared/config/balance.config';
import { buildBossArena } from '../../../shared/lib/dungeon/boss/boss-arena-builder';
import { parseSharedCutsceneState } from '../../../shared/lib/multiplayer/cutscene-barrier';
import { seatRangeForMode } from '../../../shared/lib/multiplayer/dojo-ruleset';
import {
    MAX_PEERS_IN_SNAPSHOT,
    MAX_SEATS,
    MAX_SHARED_MISSIONS,
    parseRunStart,
} from '../../../shared/lib/multiplayer/parse';

/**
 * The party cap is ONE value, `BALANCE.partyMaxPlayers` (doc 50 §7a.7), and
 * every ceiling a full party has to fit under is sized from it or pinned
 * against it here. Raising the cap is meant to be a one-line change; this
 * spec is what makes a wire ceiling that did not follow go red instead of
 * silently refusing the extra player's messages.
 *
 * The mission plan is the case that shipped broken: a flat 32 against a
 * party that could carry 8 x 8 distinct jobs, so a big enough party of
 * hoarders built a `runStart` every follower refused whole.
 */
const CAP = BALANCE.partyMaxPlayers;

const peerIds = Array.from({ length: CAP }, (_, i) => `peer-${String(i).padStart(3, '0')}`);

describe('party cap (BALANCE.partyMaxPlayers)', () => {
    it('is the session’s admission count', () => {
        TestBed.configureTestingModule({
            providers: [{ provide: SaveService, useValue: { profileChanges: () => NEVER } }],
        });
        const session = TestBed.runInInjectionContext(() => new PartySessionService());
        expect(session.maxPlayers).toBe(CAP);
        TestBed.resetTestingModule();
    });

    it('seats a full party in a free-for-all', () => {
        expect(BALANCE.dojoMaxSeats).toBeGreaterThanOrEqual(CAP);
        expect(seatRangeForMode('ffa').max).toBeGreaterThanOrEqual(CAP);
        expect(MAX_SEATS).toBeGreaterThanOrEqual(CAP);
    });

    it('gives every member of a full party its own boss-arena tile', () => {
        for (const bossCount of [1, 3]) {
            const spawns = buildBossArena(bossCount).partySpawns;
            expect(spawns.length).toBeGreaterThanOrEqual(CAP);
            expect(new Set(spawns.map(p => `${p.x},${p.y}`)).size).toBe(spawns.length);
        }
    });

    it('parses an older host’s full-party cutscene state', () => {
        const state = {
            instanceId: 'cutscene-1',
            scriptId: 'boss-intro',
            floor: 5,
            step: 0,
            phase: 'active',
            hostId: peerIds[0],
            participants: peerIds,
            ready: peerIds,
        };
        expect(parseSharedCutsceneState(state)).toEqual(state);
    });

    it('sizes every snapshot and plan ceiling to at least a full party', () => {
        expect(MAX_VOTE_OPTIONS).toBeGreaterThanOrEqual(CAP);
        expect(MAX_PEERS_IN_SNAPSHOT).toBeGreaterThanOrEqual(CAP);
        expect(MAX_SHARED_MISSIONS).toBeGreaterThanOrEqual(CAP * BOARD.maxAcceptedMissions);
    });

    it('round-trips a max-size mission plan through parseRunStart', () => {
        const mission = {
            kind: 'daily',
            type: 'find-item',
            dungeonId: 'tiny-woods',
            targetFloor: 2,
            client: 'Bidoof',
            target: 'oran_berry',
            difficulty: 1,
            reward: { money: 100, rp: 10 },
        };
        // Every member holding a full, distinct load — and the first job
        // owned by the whole party, so the owner list is full-width too.
        const entries = Array.from({ length: CAP * BOARD.maxAcceptedMissions }, (_, i) => ({
            mission: { ...mission, id: `m-${i}` },
            ownerPeerIds: i === 0 ? [...peerIds] : [peerIds[i % CAP]],
        }));
        const payload = {
            dungeonId: 'tiny-woods',
            runSeed: 42,
            missionPlan: { dungeonId: 'tiny-woods', entries },
        };

        const parsed = parseRunStart(JSON.parse(JSON.stringify(payload)));

        expect(parsed).toEqual(payload);
        expect(parsed?.missionPlan?.entries).toHaveLength(CAP * BOARD.maxAcceptedMissions);
    });
});
