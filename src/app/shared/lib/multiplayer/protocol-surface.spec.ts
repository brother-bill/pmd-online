import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * T3 acceptance guard (doc 27 / doc 10 bucket 2): fishing is
 * owner-authoritative and rides presence ONLY. This spec pins two facts:
 *
 * 1. protocol.ts declares exactly the kinds listed below — the floor
 *    protocol is multiplayer-load-bearing, so growth has to be a
 *    deliberate edit here rather than a side effect somewhere else.
 *    Fishing added none; sparring (T5b) added six, listed and explained.
 * 2. The presence payload carries the optional `fs` pose (0/1/2) with a
 *    0 default, and the public PeerPresence mirrors it as optional so
 *    older peers read as "not fishing".
 *
 * Source-scan, same technique as dialog-scroll-ownership.spec.ts: the
 * kinds are type-level unions with no runtime value to import.
 */
const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const SRC = join(nodeProcess?.cwd() ?? '', 'src/app');

const PROTOCOL_KINDS = [
    // FloorIntent (13)
    'move', 'attack', 'claimItem', 'reviveTeammate', 'itemHitPeer', 'attackHitPeer',
    'defeatEnemy', 'damageEnemy', 'damageEscort', 'enemyEffect', 'throwItem', 'dropItem', 'wait',
    // FloorEventBody (20)
    'peerMoved', 'peerActed', 'peerWaited', 'roundAdvanced', 'itemClaimed', 'peerRevived',
    'peerItemApplied', 'peerAttackApplied', 'enemyDefeated', 'enemyReinforced', 'enemyActed',
    'enemyHpSet', 'escortMoved', 'escortHpSet', 'escortDefeated', 'escortsCarried',
    'enemyEffectSet', 'peerThrew', 'itemDropped', 'moveRejected',
    'peerLeftFloor', 'hostChanged', 'stateHash',
    // Thrown-gift duplication fix (2026-09-21): one event, the twin of
    // moveRejected. A losing CLAIM has to travel — a host that refuses by
    // returning nothing tells only itself, so a non-host kept the item it
    // had already banked and one thrown object became two.
    'itemClaimRejected',
    // Co-op revive from the bag / a throw (doc 10 §5, 2026-09-21): one event,
    // the twin of itemClaimRejected for the same reason. The reviver spends
    // the seed BEFORE the host rules, so a refusal that travels is the only
    // thing that can hand it back.
    'reviveRejected',
    // Sparring (T5b, doc 25 §6): a match is a floor with a verdict, so the
    // arena's surrender/knockout/rematch beats are intents and events like
    // any other. Pinned here deliberately — the guard is against ACCIDENTAL
    // growth, and each of these was added by the sparring ticket on purpose.
    'faint', 'forfeit', 'matchEnded', 'matchRestarted', 'peerFainted', 'peerForfeited',
    // In-dungeon Kecleon shop (G3, doc 30 §1.3): theft plus checkout each
    // have an ordered verdict. Stock still derives from the floor seed, but
    // its claims now carry host-visible debt so a guest's return/payment and
    // the resulting hostility cannot exist on only one client.
    'kecleonTheft', 'kecleonCheckout', 'shopTurnedHostile', 'shopDebtSettled',
    // Floor turn limit + wind (G6, doc 30 §1.3): one event, no intent. The
    // counter is the shared floor clock and is already identical on every
    // client, so nothing about the COUNT travels — only the host's verdict
    // that the run ends now, ordered once so the party collapses together.
    'windEjected',
    // Stairs wait (2026-09-22): one intent and one event. A player parked on
    // the stairs is off the combat grid on every client already, but shared
    // state still counted them as a live round participant — so the teammate
    // still fighting got a turn only when the 60s AFK backstop fired. The
    // flag has to be ORDERED rather than read from presence: a round gate two
    // clients compute from their own 100ms samples turns over on one screen
    // and not the other.
    'stairsWait', 'peerAtStairs',
    // Traps (doc 30 §1.2): one intent and one event. Before this, `resolveTrap`
    // was local-only — a trap revealed, sprang or was smashed on exactly one
    // screen, so half a party routed around a trap the other half could not
    // see and a smashed one was still armed everywhere else. The intent
    // carries a per-sender `reportId` because springing a trap is NOT
    // idempotent (a sprung trap stays armed), so the host needs a dedupe key
    // before the report can be re-asserted at all — doc 39 §2.2's rule, for
    // the one kind that needs it today.
    'trapSprung', 'trapResolved',
    // Co-op mission objectives use the same intent-up / ordered-event-down
    // spine, so completion survives history replay and late-join snapshots.
    'completeMission', 'missionCompleted',
    // A claimed find-item is durable independently of its tile. If its owner
    // reconnects under a new Trystero id, this intent/event pair reassigns
    // the stranded copy through the same ordered floor stream.
    'adoptMissionItem', 'missionItemAdopted',
    // Escort allies have their own host-ordered identity/vitals/movement and
    // carry events; they do not enter the party-peer or danger ledger.
    // Doc 39: one ordered delivery watermark closes the unreliable
    // peer→host hop without adding per-action acknowledgement kinds.
    'intentsSeen',
].sort();

describe('multiplayer surface (pinned protocol growth)', () => {
    it('protocol.ts still declares exactly the pinned intent/event kinds', () => {
        const source = readFileSync(
            join(SRC, 'shared/lib/multiplayer/protocol.ts'),
            'utf8',
        );
        const kinds = [...source.matchAll(/kind: '([a-zA-Z]+)'/g)].map(m => m[1]).sort();
        expect(kinds).toEqual(PROTOCOL_KINDS);
    });

    it('the presence payload carries the fs pose with a not-fishing default', () => {
        const source = readFileSync(
            join(SRC, 'core/services/party/party-session.service.ts'),
            'utf8',
        );
        // Wire shape: required numeric field on PresencePayload…
        const payload = source.slice(source.indexOf('interface PresencePayload'));
        expect(payload).toMatch(/fs: number;/);
        // …defaulted to 0 in the local status template…
        const defaults = source.slice(
            source.indexOf('private localStatus: PresencePayload'),
            source.indexOf('private readonly _shareCode'),
        );
        expect(defaults).toMatch(/fs: 0,/);
        // …and optional on the public PeerPresence (older peers = absent).
        const peer = source.slice(
            source.indexOf('export interface PeerPresence'),
            source.indexOf('interface PresencePayload'),
        );
        expect(peer).toMatch(/fs\?: number;/);
        // The scene can actually send it.
        expect(source).toMatch(/\| 'fs'/);
    });
});
