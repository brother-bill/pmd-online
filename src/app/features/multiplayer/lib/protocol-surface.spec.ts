import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * T3 acceptance guard (doc 27 / doc 10 bucket 2): fishing is
 * owner-authoritative and rides presence ONLY. This spec pins three facts:
 *
 * 1. protocol.ts declares exactly the kinds listed below — the floor
 *    protocol is multiplayer-load-bearing, so growth has to be a
 *    deliberate edit here rather than a side effect somewhere else.
 *    Fishing added none; sparring (T5b) added six, listed and explained.
 * 2. seq-table.ts (the Play Yard / café / dojo-lobby table protocol, doc 26
 *    §2) declares exactly its own pinned intent and event kinds — the app's
 *    SECOND wire protocol, which grew for a year outside this guard (audit
 *    2026-09-11 §3). Two of its kinds, `hostChanged` and `stateHash`, share a
 *    name with floor kinds and carry different payloads, so the two lists
 *    are pinned separately, never merged.
 * 3. The presence payload carries its flat numeric flags — the `fs` pose
 *    (0/1/2), the `rc` raid claim and the `vf` register seal (0/1) with a
 *    0 default, the `dsv` seal capability, the `ssv` party-scene capability and the `hsv` Hiding-floor capability at 1, the `scv` shortcut capability (doc 105 §7) at 0 until the dungeon scene can land a party, the `pov` Pit-order version (doc 106 §5.3) at `PIT_ORDER_VERSION`, and the `md` Pit-gate flag (0/1/2, doc 97 §5.4) at 0, and the `cof` cut-off flag (0/1) at 0 — and the public PeerPresence mirrors each as optional so an
 *    older peer reads as "no". Presence is a fixed-shape record older peers
 *    must keep parsing; a rename here is a silent wire break.
 * 4. Party presence carries `wid`, the sender's world peer id (doc 50 §7.2),
 *    with a '' default, and `parsePresence` has a row for it — the Zosma
 *    dedupe reads it, and an older peer without it simply shows twice for a
 *    heartbeat. It is party-only: `world-contract.spec.ts` pins it out of
 *    `WORLD_PRESENCE_KEYS`. Beside it rides `wld`, the world the sender is
 *    seated in (§7a.2), the same way: a '' default, a parse row, party-only.
 *    `partyWorld` reads it, and an older peer without it counts as in no world.
 *
 * 5. trade-protocol.ts (player trade, doc 54 §3.2) declares exactly its ten
 *    message kinds, on the one `trade` action. It is the app's THIRD wire
 *    protocol, and the one that moves items between two saves: every kind
 *    is part of the exactly-once argument in doc 54 §3.3–§4.3, so a new one
 *    has to be added here on purpose, with that argument re-read.
 *
 * 6. `ReplicatedHit.logTo` (doc 55 §4.2), the per-hit log grouping, is an
 *    OPTIONAL number: an older client ignores it, and an older host's hit
 *    has none, so a required field here would be a silent wire break. The
 *    parse reads it only where the event has a log to index.
 *
 * 7. Presence carries `hd`, the heading (doc 73 §2.2), with a 0 default, and
 *    PeerPresence has it and `z` (§2.3) as optional numbers with a
 *    `parsePresence` row each: an older peer sends neither and its ghost
 *    faces by `dir`. `world-contract.spec.ts` pins both into
 *    `WORLD_PRESENCE_KEYS`.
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
    // A Reviver Seed on a fallen escort (Discord dec7, owner 2026-12-06): the
    // KO is ordered before the seed question is answered, so the revive has
    // to travel too, or the host's living escort stays dead in the carry.
    'escortRevived',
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
    // Walking past the calm shopkeeper (owner 2026-10-05): one intent, no new
    // event. An ALLY's trade with him has no move intent to ride (allies are
    // not in shared state), so his half goes up on its own and comes back as
    // an ordinary `enemyActed` step, marked `swap`.
    'shopkeeperSwap',
    // Floor turn limit + wind (G6, doc 30 §1.3): one event, no intent. The
    // counter is the shared floor clock and is already identical on every
    // client, so nothing about the COUNT travels — only the host's verdict
    // that the run ends now, ordered once so the party collapses together.
    'windEjected',
    // The party's story scene (owner report 2026-11-28, scene-sync.ts): one
    // host-only event. Each client still plays a boss scene locally; only
    // the floor host moves its PHASE (intro, battle, outro, done), so a
    // guest who skipped the lines never starts a fight, or an outro, the
    // host is not in. It is in the state hash, so a missed one heals.
    'scenePhase',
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
    // Breakable walls (ticket mp-wall-sync's protocol half): one intent and
    // one event. A wall broken on one screen only is a floor one player walks
    // through and the other cannot. Unlike `trapSprung` the intent needs no
    // watermark, because breaking is idempotent: a broken wall stays broken,
    // so the host answers a re-sent report for a key already open with
    // nothing. The ledger (`brokenWalls`) is in the hash and the snapshot.
    'breakWall', 'wallBroken',
    // Co-op mission objectives use the same intent-up / ordered-event-down
    // spine, so completion survives history replay and late-join snapshots.
    'completeMission', 'missionCompleted',
    // Leave after a finished request (owner 2026-12-10): one intent, no new
    // event. Each member answers the question alone, and the one who leaves
    // tells the host, which takes them off the floor at once with the
    // existing `peerLeftFloor` (`reason: 'leftRun'`) rather than holding the
    // round until the presence sweep proves they went home.
    'leaveRun',
    // A claimed find-item is durable independently of its tile. If its owner
    // reconnects under a new Trystero id, this intent/event pair reassigns
    // the stranded copy through the same ordered floor stream.
    'adoptMissionItem', 'missionItemAdopted',
    // Escort allies have their own host-ordered identity/vitals/movement and
    // carry events; they do not enter the party-peer or danger ledger.
    // Doc 39: one ordered delivery watermark closes the unreliable
    // peer→host hop without adding per-action acknowledgement kinds.
    'intentsSeen',
    // Host-authoritative combat (doc 55 §4.2, ticket 3): the floor host
    // resolves every roll on a shared target, because each attacker rolling
    // its own strike against its own copy of the enemy is how one fight
    // showed 112 damage on one screen and 23 on the other (doc 55 §1). A
    // peer sends the ACTION (`strike`, `useItem`); the host answers with ONE
    // ordered outcome (`strikeResolved`, `itemUsed`) or a refusal that
    // travels (`strikeRefused`, the twin of moveRejected). `peerCue` is the
    // non-spending level-up / mega / eat animation, and is BOTH an intent
    // and an event of the same name, so it is listed twice.
    'strike', 'useItem', 'peerCue',
    'strikeResolved', 'strikeRefused', 'itemUsed', 'peerCue',
    // Floor weather (2026-12-07): one host-only event, no intent. A sky was
    // each screen's own: rolled from the seed, changed by each screen's copy
    // of a weather move, run down on each screen's own count, and the
    // weather abilities were skipped in a party outright, because the teams
    // that carry them are on no one screen. The host settles the sky from
    // every team's abilities (presence `wab`) and orders each change, and
    // `FloorSimState.weather` is in the hash and the snapshot.
    'weatherSet',
].sort();

const TABLE_INTENT_KINDS = [
    'sit', 'stand', 'spectate', 'ready', 'addNpc', 'removeNpc',
    // Generic lobby configuration (doc 45 §3.8) — the café's menu pick.
    'propose', 'veto',
    'start', 'move', 'resign', 'offerDraw', 'acceptDraw', 'leave',
].sort();

const TABLE_EVENT_KINDS = [
    'seated', 'stood', 'spectating', 'readySet',
    // The ordered answers to `propose` / `veto` (doc 45 §3.8).
    'configured', 'vetoed',
    'started', 'moved', 'drawOffered', 'drawCleared', 'ended', 'hostChanged', 'stateHash',
    // The intent-delivery watermark (doc 39 §2.10).
    'intentsSeen',
].sort();

/**
 * Player trade (doc 54 §3.2). Pre-escrow: ask/ans, offer, ready/unready,
 * cancel — none resent, all superseded or timed out. Commit: give (the only
 * kind ever broadcast), take/void (answered with the reply key), fin. A kind
 * that moves items without a key, or a second broadcast kind, breaks §3.1.
 */
const TRADE_KINDS = [
    'ask', 'ans', 'offer', 'ready', 'unready', 'cancel',
    'give', 'take', 'void', 'fin',
].sort();

/**
 * Flat numeric presence fields pinned on the wire, with the default the
 * local status template carries. `fs` is 0/1/2, `fl` 0 to 6, `fcs`, `rc` and `vf` 0/1, and `dsv`
 * (doc 62 §10.2a) is the seal capability, always 1 on a build that has it
 * (see `PeerPresence`). `md` is 0/1/2, and its presence is the capability. Add a new flag HERE when it is added there.
 */
const PRESENCE_FLAGS = [['fs', 0], ['fl', 0], ['fcs', 0], ['rc', 0], ['vf', 0], ['dsv', 1], ['ssv', 1], ['hsv', 1], ['scv', 1], ['pov', 'PIT_ORDER_VERSION'], ['lnv', 1], ['md', 0], ['cof', 0], ['mn', 0], ['ml', 0]] as const;
/** Flags the build sets once, which no scene patches through `updateLocalStatus`. */
const BUILD_FLAGS: ReadonlySet<string> = new Set(['dsv', 'ssv', 'hsv', 'scv', 'pov', 'lnv']);

/** The `kind: '…'` literals between two markers of a source file. */
function kindsBetween(source: string, from: string, to: string): string[] {
    const start = source.indexOf(from);
    const end = source.indexOf(to, start);
    expect(start, `marker not found: ${from}`).toBeGreaterThanOrEqual(0);
    expect(end, `marker not found: ${to}`).toBeGreaterThan(start);
    return [...source.slice(start, end).matchAll(/kind: '([a-zA-Z]+)'/g)].map(m => m[1]).sort();
}

describe('multiplayer surface (pinned protocol growth)', () => {
    it('protocol.ts still declares exactly the pinned intent/event kinds', () => {
        const source = readFileSync(
            join(SRC, 'features/multiplayer/lib/protocol.ts'),
            'utf8',
        );
        const kinds = [...source.matchAll(/kind: '([a-zA-Z]+)'/g)].map(m => m[1]).sort();
        expect(kinds).toEqual(PROTOCOL_KINDS);
    });

    it('seq-table.ts still declares exactly the pinned table intent/event kinds', () => {
        const source = readFileSync(join(SRC, 'features/multiplayer/lib/seq-table.ts'), 'utf8');
        expect(
            kindsBetween(source, 'export type TableIntent<', 'export interface TableIntentEnvelope'),
        ).toEqual(TABLE_INTENT_KINDS);
        expect(
            kindsBetween(source, 'export type TableEventBody<', 'export interface TableEvent<'),
        ).toEqual(TABLE_EVENT_KINDS);
    });

    it('trade-protocol.ts still declares exactly the pinned trade kinds, on one action', () => {
        const source = readFileSync(join(SRC, 'features/multiplayer/lib/trade-protocol.ts'), 'utf8');
        const start = source.indexOf('export type TradeMessage =');
        const end = source.indexOf('export type TradeMessageKind');
        expect(start).toBeGreaterThanOrEqual(0);
        expect(end).toBeGreaterThan(start);
        const kinds = [...source.slice(start, end).matchAll(/k: '([a-z]+)'/g)].map(m => m[1]).sort();
        expect(kinds).toEqual(TRADE_KINDS);
        expect(source).toMatch(/TRADE_ACTIONS = \{ message: 'trade' \} as const/);
    });

    it.each(PRESENCE_FLAGS)('the presence payload carries %s with a %s default', (flag, fallback) => {
        const source = readFileSync(
            join(SRC, 'features/multiplayer/services/party-session.service.ts'),
            'utf8',
        );
        // Wire shape: required numeric field on PresencePayload…
        const payload = source.slice(
            source.indexOf('interface PresencePayload'),
            source.indexOf('interface TableHelloPayload'),
        );
        expect(payload).toMatch(new RegExp(`\\b${flag}: number;`));
        // …defaulted to 0 in the local status template…
        const defaults = source.slice(
            source.indexOf('private localStatus: PresencePayload'),
            source.indexOf('private readonly _shareCode'),
        );
        expect(defaults).toMatch(new RegExp(`\\b${flag}: ${fallback},`));
        // …and optional on the public PeerPresence (older peers = absent).
        const peer = source.slice(
            source.indexOf('export interface PeerPresence'),
            source.indexOf('interface PresencePayload'),
        );
        expect(peer).toMatch(new RegExp(`\\b${flag}\\?: number;`));
        // The scene can actually send it (a build flag is never patched).
        if (!BUILD_FLAGS.has(flag)) expect(source).toMatch(new RegExp(`\\| '${flag}'`));
    });

    it('the presence payload carries fc, the species held up at the lake, with a \'\' default (doc 108 §5)', () => {
        const source = readFileSync(
            join(SRC, 'features/multiplayer/services/party-session.service.ts'),
            'utf8',
        );
        const payload = source.slice(
            source.indexOf('interface PresencePayload'),
            source.indexOf('interface TableHelloPayload'),
        );
        expect(payload).toMatch(/\bfc: string;/);
        const defaults = source.slice(
            source.indexOf('private localStatus: PresencePayload'),
            source.indexOf('private readonly _shareCode'),
        );
        expect(defaults).toMatch(/\bfc: '',/);
        const peer = source.slice(
            source.indexOf('export interface PeerPresence'),
            source.indexOf('interface PresencePayload'),
        );
        expect(peer).toMatch(/\bfc\?: string;/);
        expect(source).toMatch(/\| 'fc'/);
        // …and the receive gate keeps all three rather than dropping them as unknown.
        const parse = readFileSync(join(SRC, 'features/multiplayer/lib/parse.ts'), 'utf8');
        const optional = parse.slice(parse.indexOf('const PRESENCE_OPTIONAL'));
        for (const key of ['fl', 'fc', 'fcs']) expect(optional, key).toMatch(new RegExp(`\\n\\s+${key}: `));
    });

    it('the party presence carries wid, the world peer id, with a \'\' default (doc 50 §7.2)', () => {
        const source = readFileSync(
            join(SRC, 'features/multiplayer/services/party-session.service.ts'),
            'utf8',
        );
        const payload = source.slice(
            source.indexOf('interface PresencePayload'),
            source.indexOf('interface TableHelloPayload'),
        );
        expect(payload).toMatch(/\bwid: string;/);
        const defaults = source.slice(
            source.indexOf('private localStatus: PresencePayload'),
            source.indexOf('private readonly _shareCode'),
        );
        expect(defaults).toMatch(/\bwid: '',/);
        const peer = source.slice(
            source.indexOf('export interface PeerPresence'),
            source.indexOf('interface PresencePayload'),
        );
        expect(peer).toMatch(/\bwid\?: string;/);
        // …and the receive gate keeps it rather than dropping it as unknown.
        const parse = readFileSync(join(SRC, 'features/multiplayer/lib/parse.ts'), 'utf8');
        expect(parse.slice(parse.indexOf('const PRESENCE_OPTIONAL'))).toMatch(/\n\s+wid: /);
    });

    it('the party presence carries wld, the world the sender is in, with a \'\' default (doc 50 §7a.2)', () => {
        const source = readFileSync(
            join(SRC, 'features/multiplayer/services/party-session.service.ts'),
            'utf8',
        );
        const payload = source.slice(
            source.indexOf('interface PresencePayload'),
            source.indexOf('interface TableHelloPayload'),
        );
        expect(payload).toMatch(/\bwld: string;/);
        const defaults = source.slice(
            source.indexOf('private localStatus: PresencePayload'),
            source.indexOf('private readonly _shareCode'),
        );
        expect(defaults).toMatch(/\bwld: '',/);
        const peer = source.slice(
            source.indexOf('export interface PeerPresence'),
            source.indexOf('interface PresencePayload'),
        );
        expect(peer).toMatch(/\bwld\?: string;/);
        // …and the receive gate keeps it rather than dropping it as unknown.
        const parse = readFileSync(join(SRC, 'features/multiplayer/lib/parse.ts'), 'utf8');
        expect(parse.slice(parse.indexOf('const PRESENCE_OPTIONAL'))).toMatch(/\n\s+wld: /);
    });

    it('presence carries hd, the heading, with a 0 default, and z on receive (doc 73 phase P)', () => {
        const source = readFileSync(
            join(SRC, 'features/multiplayer/services/party-session.service.ts'),
            'utf8',
        );
        const payload = source.slice(
            source.indexOf('interface PresencePayload'),
            source.indexOf('interface TableHelloPayload'),
        );
        expect(payload).toMatch(/\bhd: number;/);
        // `dir` stays beside it: an older parsePresence nulls a record without a valid one.
        expect(payload).toMatch(/\bdir: string;/);
        const defaults = source.slice(
            source.indexOf('private localStatus: PresencePayload'),
            source.indexOf('private readonly _shareCode'),
        );
        expect(defaults).toMatch(/\bhd: 0,/);
        expect(defaults).toMatch(/\bdir: 'down',/);
        const peer = source.slice(
            source.indexOf('export interface PeerPresence'),
            source.indexOf('interface PresencePayload'),
        );
        expect(peer).toMatch(/\bhd\?: number;/);
        expect(peer).toMatch(/\bz\?: number;/);
        // A scene can send the heading…
        expect(source).toMatch(/\| 'hd'/);
        // …and the receive gate keeps both rather than dropping them as unknown.
        const parse = readFileSync(join(SRC, 'features/multiplayer/lib/parse.ts'), 'utf8');
        const rows = parse.slice(parse.indexOf('const PRESENCE_OPTIONAL'));
        expect(rows).toMatch(/\n\s+hd: /);
        expect(rows).toMatch(/\n\s+z: /);
    });

    it('ReplicatedHit carries logTo as an optional number, read only beside a log (doc 55 §4.2)', () => {
        const source = readFileSync(join(SRC, 'features/multiplayer/lib/protocol.ts'), 'utf8');
        const hit = source.slice(
            source.indexOf('export interface ReplicatedHit'),
            source.indexOf('export const FLOOR_SWEEP_INTERVAL_MS'),
        );
        expect(hit).toMatch(/\n\s+logTo\?: number;/);
        const parse = readFileSync(join(SRC, 'features/multiplayer/lib/parse.ts'), 'utf8');
        // strikeResolved's swings and itemUsed read it; enemyActed (no log) does not.
        expect(parse).toMatch(/replicatedHits\(value\['hits'\], true\)/);
        expect(parse).toMatch(/optional\(raw\['hits'\], v => replicatedHits\(v, true\)\)/);
        expect(parse).toMatch(/optional\(raw\['hits'\], replicatedHits\)/);
    });
});

describe('the exclusive set wire (EX-1e, doc 88 §3 Co-op)', () => {
    it('is one party action, inside the transport name limit, read through the parse gate', async () => {
        const { EXCLUSIVE_SET_ACTION } = await import('./protocol');
        expect(EXCLUSIVE_SET_ACTION).toBe('exSet');
        expect(new TextEncoder().encode(EXCLUSIVE_SET_ACTION).length).toBeLessThanOrEqual(12);
        const source = readFileSync(join(SRC, 'features/multiplayer/services/party-session.service.ts'), 'utf8');
        // Made once, in the party room, and parsed before anything keeps it.
        expect(source.match(/makeAction<ExclusiveSetPayload>\(EXCLUSIVE_SET_ACTION\)/g)).toHaveLength(1);
        expect(source).toMatch(/const message = parseExclusiveSetMessage\(payload\);/);
        // …and its set goes through `parseExclusiveBagSet`, refused whole.
        const parse = readFileSync(join(SRC, 'features/multiplayer/lib/parse.ts'), 'utf8');
        const reader = parse.slice(parse.indexOf('export function parseExclusiveSetMessage'));
        expect(reader.slice(0, reader.indexOf('\n}\n'))).toMatch(/parseExclusiveBagSet\(raw\['set'\]\)/);
    });

    it('is party-only: never a world action, never a presence field', async () => {
        const { WORLD_ACTIONS, WORLD_PRESENCE_KEYS } = await import('@singularity/pmd-contracts');
        const worldActions = Object.values(WORLD_ACTIONS).flatMap(phase => Object.keys(phase));
        expect(worldActions).toContain('presence');
        expect(worldActions).not.toContain('exSet');
        expect([...WORLD_PRESENCE_KEYS].some(key => /excl|exSet/i.test(String(key)))).toBe(false);
        const source = readFileSync(join(SRC, 'features/multiplayer/services/party-session.service.ts'), 'utf8');
        const payload = source.slice(
            source.indexOf('interface PresencePayload'),
            source.indexOf('interface TableHelloPayload'),
        );
        expect(payload).not.toMatch(/exclusive|exSet/i);
    });
});

describe('reusable party vote wire', () => {
    it('pins one broadcast action within the transport name limit', async () => {
        const { VOTE_ACTIONS } = await import('./party-vote');
        expect(VOTE_ACTIONS).toEqual({ message: 'pVote' });
        expect(new TextEncoder().encode(VOTE_ACTIONS.message).length).toBeLessThanOrEqual(12);
    });
});
