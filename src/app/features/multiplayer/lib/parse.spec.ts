import { floorStateHash, initialFloorState, upsertPeer } from './floor-state';
import type { FloorSimState } from './floor-state';
import { FloorHost } from './floor-host';
import {
    MAX_SHARED_MISSIONS,
    parseFloorEvent,
    parseFloorIntent,
    parseFloorSnapshot,
    parseIntentEnvelope,
    parseLateNumber,
    parsePresence,
    parseRunStart,
    parsePartyEscape,
    parseStairsVote,
    parseTableBye,
    parseTableEvent,
    parseTableHello,
    parseTableIntentEnvelope,
    parseTableSnapReq,
    parseTableSnapshot,
    parseWhereabouts,
    parsePartyInvite,
    parsePartyInviteReply,
} from './parse';
import type { PresenceBody } from './parse';
import { parsePresenceStatuses } from './party-status';
import { TEAM_NAME_MAX_LENGTH } from '../../../shared/lib/team/team-name';
import type { FloorEventBody, FloorIntent } from './protocol';
import { MOVE_VIA_MAX } from './protocol';
import { MISSION_MAX_TARGET_FLOOR } from '@singularity/pmd-contracts';
import type { TableEvent, TableIntentEnvelope, TableSnapshot } from './seq-table';
import { initialTableState } from './seq-table';
import { DOJO_DEFAULT_RULESET } from './dojo-ruleset';
import { startSparringMatch } from './floor-state';
import type { MoveVfxHit } from '../../dungeon/lib/turn-system/combat-vfx';
import { STATUS_META } from '../../dungeon/lib/turn-system/status-engine';

/**
 * F1 — the parse gate (doc 19 §1, MP-1).
 *
 * Four channels used to reach the reducer (and, through it, a bag and a save)
 * on a cast: `runStart`, `intent`, `event`/`snap` and the `tbl*` trio. These
 * are the tests that fail if any of them goes back to casting.
 *
 * Both halves matter and the first is the one that bites in practice: the gate
 * must refuse a forged payload AND pass the game's own traffic through
 * unchanged, or closing MP-1 would simply break multiplayer instead.
 */

/** Anything at all, in the shapes a hostile or broken client really sends. */
const HOSTILE: unknown[] = [
    undefined,
    null,
    0,
    '',
    'itemDropped',
    [],
    [{ kind: 'move' }],
    {},
    { kind: 'nope' },
    { kind: null },
    true,
    NaN,
];

describe('parse gate — move VFX', () => {
    // Both co-op attacks and peer hits carry the same geometry in each direction.
    function messages(vfx: unknown[]) {
        return [
            {
                parse: parseFloorIntent,
                payload: { kind: 'attack', direction: 'right', moveName: 'Thunder', vfx },
            },
            {
                parse: parseFloorIntent,
                payload: { kind: 'attackHitPeer', targetPeerId: 'peer-b', damage: 12, vfx },
            },
            {
                parse: parseFloorEvent,
                payload: { seq: 1, floor: 1, body: {
                    kind: 'peerActed', peerId: 'peer-a', direction: 'right', moveName: 'Thunder', vfx,
                } },
            },
            {
                parse: parseFloorEvent,
                payload: { seq: 1, floor: 1, body: {
                    kind: 'peerAttackApplied', byPeerId: 'peer-a', targetPeerId: 'peer-b', damage: 12, vfx,
                } },
            },
        ];
    }

    it('preserves beam geometry and per-client fallbacks through JSON', () => {
        const hits: MoveVfxHit[] = [
            {
                particleKey: 'Thunder',
                fallbackKey: 'electric',
                animationType: 'projectile',
                beamKey: 'Lightning',
                beamFallbackKey: 'Lightning_RSE',
                beamShape: 'column',
                attacker: { x: 1, y: 1 },
                target: { x: 3, y: 1 },
            },
            { beamKey: 'Beam', beamShape: 'line', attacker: { x: 1, y: 1 } },
            { particleKey: 'Ember', fallbackKey: 'fire' },
            // Nobody hit: where it ended, at a partner and at a wall.
            { particleKey: 'Ember', attacker: { x: 1, y: 1 }, end: { x: 2, y: 1 } },
            { particleKey: 'Ember', attacker: { x: 1, y: 1 }, end: { x: 4, y: 1, wall: true } },
            { particleKey: 'Thunder', beamFallbackKey: 'Lightning_RSE' },
            // Older clients omit every beam/fallback field.
            { particleKey: 'normal', attacker: { x: 1, y: 1 }, target: { x: 2, y: 1 } },
        ];
        for (const { parse, payload } of messages(hits)) {
            expect(parse(JSON.parse(JSON.stringify(payload)))).toEqual(payload);
        }
    });

    it.each(['fallbackKey', 'beamKey', 'beamFallbackKey'])(
        'refuses a malformed %s instead of silently dropping it',
        field => {
            for (const value of [null, '', 'x'.repeat(65), 1, true, [], {}]) {
                for (const { parse, payload } of messages([{ [field]: value }])) {
                    expect(parse(payload)).toBeNull();
                }
            }
        },
    );

    it('refuses any beam shape other than line or column', () => {
        for (const beamShape of [null, '', 'cone', 'LINE', 1, true, [], {}]) {
            for (const { parse, payload } of messages([{ beamShape }])) {
                expect(parse(payload)).toBeNull();
            }
        }
    });
});

describe('parse gate — floor intents', () => {
    it("carries a collapsed walk's path through both wire directions, bounded (doc 39 §2.5.1)", () => {
        const path = (n: number) => Array.from({ length: n }, (_, x) => ({ x, y: 2 }));
        const intent = { kind: 'move', to: { x: 9, y: 2 }, via: path(MOVE_VIA_MAX) };
        expect(parseFloorIntent(JSON.parse(JSON.stringify(intent)))).toMatchObject(intent);
        const event = { seq: 1, floor: 1, body: { kind: 'peerMoved', peerId: 'peer-a', to: { x: 9, y: 2 }, via: path(2) } };
        expect(parseFloorEvent(JSON.parse(JSON.stringify(event)))).toMatchObject(event);
        // An empty path is no path; a longer one, a bad tile or a non-array is refused.
        expect(parseFloorIntent({ ...intent, via: [] })).toEqual({ kind: 'move', to: { x: 9, y: 2 } });
        for (const via of [path(MOVE_VIA_MAX + 1), [{ x: -1, y: 0 }], [{ x: 1 }], 'path', {}, null]) {
            expect(parseFloorIntent({ ...intent, via })).toBeNull();
            expect(parseFloorEvent({ ...event, body: { ...event.body, via } })).toBeNull();
        }
    });

    it("carries where an enemy's attack ended, and refuses a malformed end", () => {
        const body = { kind: 'enemyActed', enemyId: 'enemy-0', action: 'attack', direction: 'left', hits: [] };
        const event = (end: unknown) => ({ seq: 1, floor: 1, body: { ...body, end } });
        for (const end of [{ x: 4, y: 1 }, { x: 4, y: 1, wall: true }]) {
            expect(parseFloorEvent(JSON.parse(JSON.stringify(event(end))))).toEqual(event(end));
        }
        for (const end of [{ x: -1, y: 1 }, { x: 1.5, y: 1 }, { x: 1 }, { x: 1, y: 1, wall: 'yes' }, 'wall', 3]) {
            expect(parseFloorEvent(event(end)), JSON.stringify(end)).toBeNull();
        }
    });

    it('carries a follow-up strike through both wire directions, and nothing else in its place', () => {
        const vfx = [{ particleKey: 'normal', attacker: { x: 1, y: 1 }, target: { x: 2, y: 1 } }];
        const intent = { kind: 'attack', direction: 'right', moveName: 'Fury Attack', vfx, followUp: true };
        expect(parseFloorIntent(JSON.parse(JSON.stringify(intent)))).toEqual(intent);
        const event = {
            seq: 1, floor: 1,
            body: { kind: 'peerActed', peerId: 'peer-a', direction: 'right', moveName: 'Fury Attack', vfx, followUp: true },
        };
        expect(parseFloorEvent(JSON.parse(JSON.stringify(event)))).toEqual(event);
        for (const followUp of [1, 'true', null]) {
            expect(parseFloorIntent({ ...intent, followUp })).toBeNull();
            expect(parseFloorEvent({ ...event, body: { ...event.body, followUp } })).toBeNull();
        }
    });

    it("carries a strike's timeline and sounds through both wire directions (doc 51 §2)", () => {
        const timing = {
            hitDelayMs: 283,
            animMs: 667,
            sfx: { outcome: 'hit', eff: 1.4, impactMs: 218, critMs: 218 },
        };
        const intent = { kind: 'attack', direction: 'right', moveName: 'Ember', ...timing };
        expect(parseFloorIntent(JSON.parse(JSON.stringify(intent)))).toEqual(intent);
        const event = {
            seq: 1, floor: 1,
            body: { kind: 'peerActed', peerId: 'peer-a', direction: 'right', moveName: 'Ember', ...timing },
        };
        expect(parseFloorEvent(JSON.parse(JSON.stringify(event)))).toEqual(event);
        // A whiff and a strike with no sound of its own are strikes too
        for (const sfx of [{ outcome: 'miss' }, {}]) {
            expect(parseFloorIntent({ ...intent, sfx })).toEqual({ ...intent, sfx });
        }
    });

    it("refuses a strike whose timeline or sounds are malformed rather than dropping them", () => {
        const intent = { kind: 'attack', direction: 'right', moveName: 'Ember' };
        const event = { seq: 1, floor: 1, body: { kind: 'peerActed', peerId: 'peer-a', direction: 'right', moveName: 'Ember' } };
        const malformed: Record<string, unknown>[] = [
            { hitDelayMs: -1 },
            { hitDelayMs: 283.5 },
            { hitDelayMs: '283' },
            { hitDelayMs: 5001 },
            { animMs: NaN },
            { animMs: Infinity },
            { animMs: null },
            { sfx: 'hit' },
            { sfx: [] },
            { sfx: { outcome: 'crit' } },
            { sfx: { eff: -1 } },
            { sfx: { eff: 99 } },
            { sfx: { impactMs: 10_000 } },
            { sfx: { critMs: true } },
        ];
        for (const field of malformed) {
            expect(parseFloorIntent({ ...intent, ...field }), JSON.stringify(field)).toBeNull();
            expect(parseFloorEvent({ ...event, body: { ...event.body, ...field } }), JSON.stringify(field)).toBeNull();
        }
    });

    it('passes every intent kind the game actually sends, unchanged', () => {
        const intents: FloorIntent[] = [
            { kind: 'move', to: { x: 4, y: 9 }, roomIndex: 2, spd: 1, swap: true },
            { kind: 'move', to: { x: 4, y: 9 }, roomIndex: 2, spd: 1, swapOffer: true },
            { kind: 'move', to: { x: 4, y: 9 }, roomIndex: 2, spd: 1, ashore: true },
            { kind: 'move', to: { x: 0, y: 0 } },
            { kind: 'attack', direction: 'down', moveName: 'Ember', spd: 1, vfx: [
                { particleKey: 'fire', attacker: { x: 1, y: 1 }, target: { x: 1, y: 2 } },
            ], hitDelayMs: 250, animMs: 600, sfx: { outcome: 'miss' } },
            { kind: 'claimItem', at: { x: 3, y: 3 }, itemKey: 'oran_berry' },
            { kind: 'claimItem', at: { x: 3, y: 3 }, itemKey: 'oran_berry', consumed: true },
            { kind: 'adoptMissionItem', missionId: 'daily-find-berry' },
            { kind: 'reviveTeammate', targetPeerId: 'peer-b' },
            { kind: 'itemHitPeer', targetPeerId: 'peer-b', itemKey: 'reviver_seed' },
            {
                kind: 'attackHitPeer',
                targetPeerId: 'peer-b',
                damage: 17,
                moveName: 'Surf',
                status: ['burn'],
                crit: true,
                eff: 1.4,
                speed: 80,
            },
            // The whole hit, not its damage alone: a heal, a cure, a raise.
            {
                kind: 'attackHitPeer', targetPeerId: 'peer-b', damage: 0, moveName: 'Life Dew',
                heal: 25, cured: ['poison'], boosts: { atk: 1 }, stockpile: 1, grudge: true, warp: true, typeShift: 'Fire',
            },
            { kind: 'faint', by: 'peer-b' },
            { kind: 'forfeit' },
            { kind: 'stairsWait', waiting: true, floor: 2, transitionId: 3 },
            { kind: 'defeatEnemy', enemyId: 'enemy-3' },
            { kind: 'damageEnemy', enemyId: 'enemy-3', damage: 9 },
            { kind: 'damageEscort', escortId: 'escort-daily', damage: 3 },
            { kind: 'enemyEffect', enemyId: 'enemy-3', status: ['sleep'], boosts: { atk: -1 } },
            { kind: 'throwItem', direction: 'up', itemKey: 'gravelerock', spd: 1 },
            {
                kind: 'throwItem', direction: 'up', itemKey: 'gravelerock', spd: 1,
                flight: { from: { x: 2, y: 5 }, to: { x: 2, y: 0 }, pierce: false, impactMs: 144 },
                hitDelayMs: 180, animMs: 180,
            },
            { kind: 'dropItem', at: { x: 2, y: 8 }, itemKey: 'apple_red' },
            { kind: 'dropItem', at: { x: 2, y: 8 }, itemKey: 'apple_red', catcher: 'peer-b' },
            { kind: 'kecleonTheft', cause: 'unpaid' },
            { kind: 'shopkeeperSwap', from: { x: 4, y: 1 }, to: { x: 3, y: 1 } },
            {
                kind: 'kecleonCheckout',
                action: 'returned',
                items: [{ x: 4, y: 4 }],
                transactionId: 2,
            },
            {
                kind: 'trapSprung',
                reportId: 3,
                at: { x: 11, y: 7 },
                trapType: 'Slow',
                outcome: 'sprung',
                targetEnemyId: 'enemy-3',
                status: ['sleep'],
                boosts: { speed: -1 },
            },
            {
                kind: 'trapSprung',
                reportId: 1,
                at: { x: 11, y: 7 },
                trapType: 'Wonder Tile',
                outcome: 'revealed',
            },
            { kind: 'breakWall', at: { x: 14, y: 3 } },
            { kind: 'wait', spd: 2 },
            { kind: 'wait', spd: 2, chargeLost: true },
        ];
        for (const intent of intents) {
            // Through JSON, exactly as Trystero delivers it.
            expect(parseFloorIntent(JSON.parse(JSON.stringify(intent)))).toEqual(intent);
        }
    });

    it('never throws, whatever arrives', () => {
        for (const raw of HOSTILE) {
            expect(() => parseFloorIntent(raw)).not.toThrow();
            expect(parseFloorIntent(raw)).toBeNull();
            expect(parseIntentEnvelope(raw)).toBeNull();
        }
    });

    /**
     * The MP-1 chain starts here: an `itemKey` nobody can look up would still
     * have been materialised on every floor, picked up, and written to the save
     * by `returnLootToBag`. Same rule `sanitizePlaced` uses for furniture.
     */
    it('carries a status list as long as the table, and refuses a longer one', () => {
        // `list` REFUSES rather than truncating, so a ceiling below the
        // table's size does not trim a greedy message — it silently drops
        // the whole hit, and the peer stops seeing a teammate's conditions.
        // That is what a status list at the bound has to prove it survives.
        const every = (Object.keys(STATUS_META) as string[]);
        const hit = (status: string[]): FloorIntent => ({
            kind: 'attackHitPeer',
            targetPeerId: 'peer-b',
            damage: 1,
            moveName: 'Surf',
            status,
        });
        expect(parseFloorIntent(JSON.parse(JSON.stringify(hit(every))))).toEqual(hit(every));
        // And one past it is still a refusal — the bound is real.
        expect(parseFloorIntent(JSON.parse(JSON.stringify(hit([...every, 'burn']))))).toBeNull();
    });

    /**
     * A trap type travels straight into the tile state and out again as a
     * sprite key and a display name, so it is held to the trap TABLE the way
     * an item key is held to the registry. The report counter is 1-based:
     * zero would sit at the initial watermark and be deduped into silence.
     */
    it('refuses a trap this build does not have, and a report numbered zero', () => {
        const good = {
            kind: 'trapSprung',
            reportId: 1,
            at: { x: 4, y: 4 },
            trapType: 'Mud',
            outcome: 'sprung',
        };
        expect(parseFloorIntent(good)).toEqual(good);
        expect(parseFloorIntent({ ...good, trapType: 'Nonexistent Trap' })).toBeNull();
        expect(parseFloorIntent({ ...good, outcome: 'defused' })).toBeNull();
        expect(parseFloorIntent({ ...good, reportId: 0 })).toBeNull();
        expect(parseFloorIntent({ ...good, reportId: 1.5 })).toBeNull();
        // Present-but-wrong is a refusal, absent is absent (file rule 1)
        expect(parseFloorIntent({ ...good, boosts: { atk: 99 } })).toBeNull();
        expect(
            parseFloorEvent({
                seq: 1,
                floor: 2,
                body: { ...good, kind: 'trapResolved', byPeerId: 'p' },
            }),
        ).not.toBeNull();
        expect(
            parseFloorEvent({
                seq: 1,
                floor: 2,
                body: { ...good, kind: 'trapResolved' },
            }),
        ).toBeNull();
    });

    it('refuses a claim whose consumed flag is not a flag', () => {
        const intent = { kind: 'claimItem', at: { x: 1, y: 1 }, itemKey: 'oran_berry' };
        const event = {
            seq: 1,
            floor: 1,
            body: { kind: 'itemClaimed', peerId: 'p', at: { x: 1, y: 1 }, itemKey: 'oran_berry', instanceId: 'i1:1' },
        };
        for (const consumed of ['yes', 1, null, {}]) {
            expect(parseFloorIntent({ ...intent, consumed }), JSON.stringify(consumed)).toBeNull();
            expect(parseFloorEvent({ ...event, body: { ...event.body, consumed } }), JSON.stringify(consumed)).toBeNull();
        }
    });

    it('refuses an item key this build does not have', () => {
        expect(
            parseFloorIntent({ kind: 'dropItem', at: { x: 1, y: 1 }, itemKey: 'forged_mythic' }),
        ).toBeNull();
        expect(
            parseFloorIntent({ kind: 'claimItem', at: { x: 1, y: 1 }, itemKey: '../../etc/passwd' }),
        ).toBeNull();
        expect(
            parseFloorIntent({ kind: 'throwItem', direction: 'up', itemKey: '' }),
        ).toBeNull();
    });

    it('refuses a throw whose flight is not a flight', () => {
        expect(parseFloorIntent({
            kind: 'throwItem', direction: 'up', itemKey: 'gravelerock',
            flight: { from: { x: 2, y: 5 }, to: 'the moon', pierce: false },
        })).toBeNull();
    });

    it('refuses a tile that is not a tile', () => {
        for (const at of [
            { x: -1, y: 4 },
            { x: 1.5, y: 4 },
            { x: 1e99, y: 4 },
            { x: Number.NaN, y: 4 },
            { x: '4', y: 4 },
            { x: 4 },
            null,
        ]) {
            expect(parseFloorIntent({ kind: 'dropItem', at, itemKey: 'apple_red' })).toBeNull();
        }
    });

    it('refuses a wall break whose tile is not a tile on the floor', () => {
        for (const at of [
            { x: -1, y: 4 },
            { x: 4, y: 2.5 },
            { x: 257, y: 4 },
            { x: '4', y: 4 },
            { x: 4 },
            [4, 4],
            null,
            undefined,
        ]) {
            expect(parseFloorIntent({ kind: 'breakWall', at })).toBeNull();
        }
        // Extra fields are not carried: the intent is the tile and nothing else.
        expect(parseFloorIntent({ kind: 'breakWall', at: { x: 4, y: 4 }, by: 'someone-else' }))
            .toEqual({ kind: 'breakWall', at: { x: 4, y: 4 } });
    });

    it('refuses a caught throw whose catcher is not a peer id', () => {
        for (const catcher of [null, 7, '', { peerId: 'p' }]) {
            expect(
                parseFloorIntent({ kind: 'dropItem', at: { x: 1, y: 1 }, itemKey: 'apple_red', catcher }),
            ).toBeNull();
        }
    });

    it('refuses a hit that would HEAL its target, and a malformed optional field', () => {
        expect(
            parseFloorIntent({ kind: 'attackHitPeer', targetPeerId: 'p', damage: -9999 }),
        ).toBeNull();
        expect(
            parseFloorIntent({ kind: 'damageEnemy', enemyId: 'e', damage: -5 }),
        ).toBeNull();
        expect(
            parseFloorIntent({ kind: 'damageEscort', escortId: 'enemy-1', damage: 5 }),
        ).toBeNull();
        // Present-but-wrong is a refusal, not a silent drop.
        expect(
            parseFloorIntent({ kind: 'move', to: { x: 1, y: 1 }, swap: 'yes' }),
        ).toBeNull();
        expect(parseFloorIntent({ kind: 'shopkeeperSwap', from: { x: 1, y: 1 } })).toBeNull();
        expect(
            parseFloorIntent({ kind: 'shopkeeperSwap', from: { x: 1, y: 1 }, to: 'there' }),
        ).toBeNull();
        expect(
            parseFloorIntent({ kind: 'attack', direction: 'up', moveName: 'Tackle', vfx: 'boom' }),
        ).toBeNull();
        for (const transitionId of [0, -1, 1.5, Infinity, '2']) {
            expect(parseFloorIntent({
                kind: 'stairsWait', waiting: true, transitionId,
            })).toBeNull();
        }
    });

    /**
     * Leave after a finished request (owner 2026-12-10): the intent carries
     * nothing, and the host's `peerLeftFloor` names why only with the one
     * reason it knows. An older host's bare departure still parses.
     */
    it('parses a leaveRun intent and the peerLeftFloor reason it produces', () => {
        expect(parseFloorIntent({ kind: 'leaveRun' })).toEqual({ kind: 'leaveRun' });
        const left = { seq: 4, floor: 2, body: { kind: 'peerLeftFloor', peerId: 'peer-b', reason: 'leftRun' } };
        expect(parseFloorEvent(JSON.parse(JSON.stringify(left)))).toEqual(left);
        const bare = { seq: 4, floor: 2, body: { kind: 'peerLeftFloor', peerId: 'peer-b' } };
        expect(parseFloorEvent(bare)).toEqual(bare);
        for (const reason of ['quit', '', 1, null, true]) {
            expect(parseFloorEvent({ ...left, body: { ...left.body, reason } }), JSON.stringify(reason)).toBeNull();
        }
    });

    /**
     * F2's wire half: `from` keeps travelling so older peers still parse the
     * envelope — what changed is that nothing downstream reads it.
     */
    it('keeps envelope.from on the wire and still refuses a bad intent inside it', () => {
        expect(
            parseIntentEnvelope({
                from: 'peer-b',
                sentAt: 1000,
                intent: { kind: 'wait' },
            }),
        ).toEqual({ from: 'peer-b', sentAt: 1000, intent: { kind: 'wait' } });
        expect(
            parseIntentEnvelope({ from: 'peer-b', sentAt: 1000, intent: { kind: 'explode' } }),
        ).toBeNull();
        expect(parseIntentEnvelope({ from: 'peer-b', intent: { kind: 'wait' } })).toBeNull();
        expect(
            parseIntentEnvelope({
                from: 'peer-b', sentAt: 1000, seq: 7, intent: { kind: 'wait' },
            }),
        ).toEqual({ from: 'peer-b', sentAt: 1000, seq: 7, intent: { kind: 'wait' } });
        for (const seq of [0, -1, 1.5, Number.NaN]) {
            expect(parseIntentEnvelope({
                from: 'peer-b', sentAt: 1000, seq, intent: { kind: 'wait' },
            })).toBeNull();
        }
    });
});

describe('parse gate — floor events', () => {
    it('passes every event the host actually emits, unchanged', () => {
        const bodies: FloorEventBody[] = [
            { kind: 'intentsSeen', through: { p: 3 } },
            { kind: 'peerMoved', peerId: 'p', to: { x: 1, y: 2 }, roomIndex: 0xff, free: true },
            { kind: 'peerMoved', peerId: 'p', to: { x: 1, y: 2 }, roomIndex: 0, spd: 1, swap: true },
            { kind: 'peerMoved', peerId: 'p', to: { x: 1, y: 2 }, roomIndex: 0, free: true, ashore: true },
            { kind: 'peerActed', peerId: 'p', direction: 'up', moveName: 'Ember', spd: 1 },
            {
                kind: 'peerActed', peerId: 'p', direction: 'up', moveName: 'Ember', spd: 1,
                hitDelayMs: 250, animMs: 600, sfx: { outcome: 'hit', eff: 0.7, impactMs: 145 },
            },
            { kind: 'peerWaited', peerId: 'p', spd: 1 },
            { kind: 'peerWaited', peerId: 'p', spd: 1, chargeLost: true },
            { kind: 'roundAdvanced', round: 4 },
            {
                kind: 'itemClaimed',
                peerId: 'p',
                at: { x: 1, y: 2 },
                itemKey: 'oran_berry',
                instanceId: 'shop:1,2',
                count: 1,
                shopPrice: 120,
            },
            {
                kind: 'itemClaimed',
                peerId: 'p',
                at: { x: 1, y: 2 },
                itemKey: 'oran_berry',
                instanceId: 'i1:3',
                consumed: true,
            },
            {
                kind: 'missionItemAdopted',
                missionId: 'daily-find-berry',
                recipientPeerId: 'new-owner',
            },
            { kind: 'peerRevived', peerId: 'p', byPeerId: 'q' },
            { kind: 'reviveRejected', peerId: 'p', byPeerId: 'q' },
            { kind: 'peerItemApplied', targetPeerId: 'p', byPeerId: 'q', itemKey: 'reviver_seed' },
            {
                kind: 'peerAttackApplied',
                targetPeerId: 'p',
                byPeerId: 'q',
                damage: 12,
                moveName: 'Surf',
                status: ['burn'],
                crit: false,
                eff: 2,
            },
            {
                kind: 'peerAttackApplied', targetPeerId: 'p', byPeerId: 'q', damage: 0, moveName: 'Life Dew',
                heal: 25, cured: ['poison'], boosts: { atk: 1 }, stockpile: 1, grudge: true, warp: true, typeShift: 'Fire',
            },
            { kind: 'peerFainted', peerId: 'p', by: 'q' },
            { kind: 'peerForfeited', peerId: 'p', reason: 'disconnect' },
            { kind: 'matchEnded', winnerTeam: null, reason: 'turnLimit', game: 2 },
            { kind: 'matchRestarted', game: 2, round: 7 },
            { kind: 'enemyDefeated', enemyId: 'e', byPeerId: 'p' },
            {
                kind: 'enemyReinforced',
                enemyId: 'e',
                species: 'Caterpie',
                level: 12,
                at: { x: 5, y: 5 },
                shiny: false,
            },
            {
                kind: 'enemyReinforced',
                enemyId: 'e2',
                species: 'Caterpie',
                level: 12,
                at: { x: 6, y: 5 },
                shiny: true,
                coatDraw: 0,
            },
            {
                kind: 'enemyActed',
                enemyId: 'e',
                action: 'attack',
                direction: 'left',
                at: { x: 5, y: 5 },
                moveName: 'Tackle',
                hits: [
                    { targetPeerId: 'p', damage: 6, eff: 1, miss: false, heal: 0 },
                    { targetEscortId: 'escort-daily', damage: 2 },
                ],
            },
            // The shopkeeper trading places with a walker — the host replays it too
            {
                kind: 'enemyActed',
                enemyId: 'kecleon-shopkeeper',
                action: 'move',
                direction: 'up',
                to: { x: 5, y: 5 },
                swap: true,
            },
            { kind: 'enemyHpSet', enemyId: 'e', hp: 0 },
            // Whose strike did it: the observer's number waits for that swing
            { kind: 'enemyHpSet', enemyId: 'e', hp: 3, byPeerId: 'p' },
            { kind: 'escortMoved', escortId: 'escort-daily', to: { x: 4, y: 5 }, direction: 'right' },
            { kind: 'escortHpSet', escortId: 'escort-daily', hp: 6 },
            { kind: 'escortDefeated', escortId: 'escort-daily' },
            { kind: 'escortsCarried' },
            { kind: 'enemyEffectSet', enemyId: 'e', byPeerId: 'p', boosts: { def: -2 } },
            // The host's own report: what its copy of the enemy lost this round
            { kind: 'enemyEffectSet', enemyId: 'e', byPeerId: 'h', ended: ['sleep', 'immobilized'] },
            { kind: 'peerThrew', peerId: 'p', direction: 'up', itemKey: 'gravelerock' },
            { kind: 'itemDropped', byPeerId: 'p', at: { x: 9, y: 9 }, itemKey: 'apple_red', count: 3, instanceId: 'i2:8' },
            { kind: 'itemDropped', byPeerId: 'p', at: { x: 9, y: 9 }, itemKey: 'apple_red', instanceId: 'i2:9', catcherPeerId: 'q' },
            { kind: 'moveRejected', peerId: 'p', at: { x: 1, y: 1 }, reason: 'occupied' },
            { kind: 'peerAtStairs', peerId: 'p', waiting: true, transitionId: 3 },
            {
                kind: 'itemClaimRejected',
                peerId: 'p',
                at: { x: 1, y: 1 },
                itemKey: 'apple_red',
            },
            {
                kind: 'trapResolved',
                byPeerId: 'p',
                reportId: 2,
                at: { x: 11, y: 7 },
                trapType: 'Self-Destruct',
                outcome: 'smashed',
                targetPeerId: 'p',
            },
            { kind: 'shopTurnedHostile', byPeerId: 'p', value: 120 },
            {
                kind: 'shopDebtSettled',
                peerId: 'p',
                action: 'returned',
                transactionId: 2,
                items: [{
                    at: { x: 1, y: 2 },
                    instanceId: 'shop:1,2',
                    itemKey: 'oran_berry',
                    count: 1,
                    price: 120,
                }],
            },
            { kind: 'wallBroken', at: { x: 14, y: 3 }, by: 'p' },
            { kind: 'peerLeftFloor', peerId: 'p' },
            { kind: 'hostChanged', hostId: 'q' },
            { kind: 'stateHash', hash: 4294967295 },
        ];
        for (const body of bodies) {
            const event = { seq: 3, floor: 2, body };
            expect(parseFloorEvent(JSON.parse(JSON.stringify(event)))).toEqual(event);
        }
    });

    it('passes a real FloorHost batch through untouched', () => {
        const host = new FloorHost(2);
        let state = initialFloorState(2, 'aaa');
        state = upsertPeer(state, 'aaa', { x: 5, y: 5 }, 0);
        const events = host.validate(state, 'aaa', {
            kind: 'dropItem',
            at: { x: 5, y: 6 },
            itemKey: 'oran_berry',
        });
        expect(events).toHaveLength(1);
        expect(parseFloorEvent(JSON.parse(JSON.stringify(events[0])))).toEqual(events[0]);
    });

    it('never throws, and refuses an unknown or malformed body', () => {
        for (const raw of HOSTILE) {
            expect(() => parseFloorEvent(raw)).not.toThrow();
            expect(parseFloorEvent(raw)).toBeNull();
        }
        expect(
            parseFloorEvent({ seq: 1, floor: 1, body: { kind: 'giveMeEverything' } }),
        ).toBeNull();
        expect(parseFloorEvent({ seq: -1, floor: 1, body: { kind: 'peerLeftFloor', peerId: 'p' } }))
            .toBeNull();
        // Whose strike an HP belongs to is a peer id, when it is anything
        for (const byPeerId of ['', 7, null, 'x'.repeat(65)]) {
            expect(parseFloorEvent({ seq: 1, floor: 1, body: { kind: 'enemyHpSet', enemyId: 'e', hp: 3, byPeerId } }))
                .toBeNull();
        }
        // What an enemy's host copy lost is a status list, when it is anything
        for (const ended of ['sleep', [7], [''], {}, null]) {
            expect(parseFloorEvent({ seq: 1, floor: 1, body: { kind: 'enemyEffectSet', enemyId: 'e', byPeerId: 'h', ended } }))
                .toBeNull();
        }
        // A broken wall names a tile on the floor and the peer who broke it.
        for (const body of [
            { kind: 'wallBroken', at: { x: 4, y: 4 } },
            { kind: 'wallBroken', at: { x: 4, y: 4 }, by: '' },
            { kind: 'wallBroken', at: { x: 4, y: 4 }, by: 7 },
            { kind: 'wallBroken', at: { x: 4, y: 4 }, by: 'x'.repeat(65) },
            { kind: 'wallBroken', at: { x: -1, y: 4 }, by: 'p' },
            { kind: 'wallBroken', at: { x: 1.5, y: 4 }, by: 'p' },
            { kind: 'wallBroken', by: 'p' },
        ]) {
            expect(parseFloorEvent({ seq: 1, floor: 1, body })).toBeNull();
        }
        // A forged drop of an item that does not exist dies at the boundary,
        // whether or not the sender bothered to pretend to be the host.
        expect(
            parseFloorEvent({
                seq: 2,
                floor: 1,
                body: {
                    kind: 'itemDropped',
                    byPeerId: 'p',
                    at: { x: 1, y: 1 },
                    itemKey: 'x_cash',
                    instanceId: 'i1:2',
                },
            }),
        ).toBeNull();
    });
});

describe('parse gate — floor snapshots', () => {
    function sampleState(): FloorSimState {
        let state = initialFloorState(3, 'aaa');
        state = upsertPeer(state, 'aaa', { x: 5, y: 5 }, 1);
        state = upsertPeer(state, 'bbb', { x: 6, y: 5 }, 1);
        return {
            ...state,
            seq: 11,
            round: 4,
            freeMoves: 2,
            items: {
                '5,6': {
                    id: 'i3:4', itemKey: 'oran_berry', count: 1, by: 'bbb', shopPrice: 120,
                },
                '7,8': { id: 'i3:9', itemKey: 'apple_red', count: 2 },
            },
            shopHostile: false,
            shopTransactions: { bbb: 2 },
            traps: {
                '11,7': { trapType: 'Slow' },
                '12,7': { trapType: 'Mud', gone: true },
            },
            trapReports: { bbb: 4 },
            atStairs: ['bbb'],
            stairsTransitions: { bbb: 3 },
            defeatedEnemies: ['enemy-1'],
            reinforcements: [
                { enemyId: 'enemy-9', species: 'Caterpie', level: 7, at: { x: 2, y: 2 } },
                { enemyId: 'enemy-10', species: 'Caterpie', level: 7, at: { x: 3, y: 2 }, shiny: true, coatDraw: 11 },
            ],
            enemies: {
                'enemy-10': { pos: { x: 3, y: 2 }, dir: 'down', hp: 12, species: 'Caterpie', level: 7, shiny: true, coatDraw: 11 },
                'enemy-2': { pos: { x: 4, y: 9 }, dir: 'down', hp: 12, species: 'Caterpie', level: 7, shiny: true },
                // Minted by an event before anybody told us who it is.
                'enemy-3': { pos: { x: -1, y: -1 }, dir: 'down', hp: -1, species: '', level: 0, shiny: false },
            },
        };
    }

    /**
     * The gate must be invisible to honest traffic: a snapshot that survives
     * it has to hash identically, or the desync detector would start chasing
     * a divergence the parser itself introduced.
     */
    it('round-trips a real snapshot with an identical state hash', () => {
        const state = sampleState();
        const parsed = parseFloorSnapshot(JSON.parse(JSON.stringify(state)));
        expect(parsed).toEqual(state);
        expect(floorStateHash(parsed!)).toBe(floorStateHash(state));
    });

    it('a coat draw out of the parked row\'s range refuses the snapshot, and one never moves the hash (owner 2026-12-23)', () => {
        const wire = () => JSON.parse(JSON.stringify(sampleState())) as FloorSimState;
        for (const bad of [-1, 1.5, 100001, '3', null]) {
            const live = wire();
            Object.assign(live.enemies!['enemy-10'], { coatDraw: bad });
            expect(parseFloorSnapshot(live), String(bad)).toBeNull();
            const announced = wire();
            Object.assign(announced.reinforcements[1], { coatDraw: bad });
            expect(parseFloorSnapshot(announced), String(bad)).toBeNull();
        }
        // An older host names none, and its floor is still the same floor
        const older = wire();
        delete older.enemies!['enemy-10'].coatDraw;
        delete older.reinforcements[1].coatDraw;
        expect(floorStateHash(older)).toBe(floorStateHash(sampleState()));
    });

    it('round-trips a sparring snapshot, match and all', () => {
        const state = startSparringMatch(sampleState(), DOJO_DEFAULT_RULESET, ['aaa', 'bbb']);
        const parsed = parseFloorSnapshot(JSON.parse(JSON.stringify(state)));
        expect(parsed).toEqual(state);
        expect(floorStateHash(parsed!)).toBe(floorStateHash(state));
    });

    it('leaves absent optional fields absent — a co-op floor must hash as one', () => {
        const state = initialFloorState(1, 'aaa');
        const bare = {
            floor: 1,
            seq: 0,
            hostId: 'aaa',
            peers: {},
            round: 0,
            items: {},
            defeatedEnemies: [],
            reinforcements: [],
        };
        const parsed = parseFloorSnapshot(bare)!;
        expect('teams' in parsed).toBe(false);
        expect('match' in parsed).toBe(false);
        expect('freeMoves' in parsed).toBe(false);
        expect(floorStateHash(parsed)).toBe(
            floorStateHash({ ...state, freeMoves: undefined, enemies: undefined }),
        );
    });

    it('carries the broken walls, sorted once each, and refuses a list that is not tile keys', () => {
        const state: FloorSimState = { ...sampleState(), brokenWalls: ['14,3', '2,9'] };
        const parsed = parseFloorSnapshot(JSON.parse(JSON.stringify(state)));
        expect(parsed).toEqual(state);
        expect(floorStateHash(parsed!)).toBe(floorStateHash(state));

        // A host that sent them out of order, or twice, is read in the
        // reducer's own shape, so the two floors hash as one.
        const shuffled = parseFloorSnapshot({
            ...JSON.parse(JSON.stringify(state)),
            brokenWalls: ['2,9', '14,3', '2,9'],
        });
        expect(shuffled?.brokenWalls).toEqual(['14,3', '2,9']);
        expect(floorStateHash(shuffled!)).toBe(floorStateHash(state));

        for (const brokenWalls of [
            '14,3',
            { '14,3': true },
            [14, 3],
            [{ x: 14, y: 3 }],
            ['14;3'],
            ['14,3,1'],
            ['-1,3'],
            ['1.5,3'],
            ['07,3'],
            ['999,3'],
            [''],
            null,
        ]) {
            expect(parseFloorSnapshot({ ...JSON.parse(JSON.stringify(state)), brokenWalls }), String(brokenWalls))
                .toBeNull();
        }

        // Absent stays absent: an older host's snapshot means no broken walls.
        expect('brokenWalls' in parseFloorSnapshot(JSON.parse(JSON.stringify(sampleState())))!).toBe(false);
    });

    /**
     * The robustness half of F3: `peers: null` reached
     * `Object.values(this.state.peers)` inside a WebRTC message handler, where
     * a throw has nowhere to go.
     */
    it('refuses a snapshot with no peer map rather than throwing later', () => {
        const state: Record<string, unknown> = { ...sampleState(), peers: null };
        expect(() => parseFloorSnapshot(state)).not.toThrow();
        expect(parseFloorSnapshot(state)).toBeNull();
        expect(parseFloorSnapshot({ ...sampleState(), items: 'all of them' })).toBeNull();
        // A ledger key that is not a tile, and an entry that is not an item.
        expect(
            parseFloorSnapshot({ ...sampleState(), items: { '; DROP TABLE': { id: 'i', itemKey: 'oran_berry', count: 1 } } }),
        ).toBeNull();
        expect(
            parseFloorSnapshot({ ...sampleState(), items: { '5,6': { id: 'i', itemKey: 'x_cash', count: 1 } } }),
        ).toBeNull();
        for (const raw of HOSTILE) expect(parseFloorSnapshot(raw)).toBeNull();
    });

    /**
     * Enemy identity (doc 51 §3) is what the state hash and the scene's
     * roster repair read, so a snapshot entry without it is refused rather
     * than defaulted: a guessed species would be spawned on screen.
     */
    it('checks every enemy entry\'s species, level and shininess', () => {
        const withEnemy = (enemy: Record<string, unknown>) => ({
            ...sampleState(),
            enemies: { 'enemy-2': enemy },
        });
        const honest = { pos: { x: 4, y: 9 }, dir: 'down', hp: 12, species: 'Caterpie', level: 7, shiny: true };
        expect(parseFloorSnapshot(withEnemy(honest))?.enemies).toEqual({ 'enemy-2': honest });
        for (const field of ['species', 'level', 'shiny']) {
            const missing: Record<string, unknown> = { ...honest };
            delete missing[field];
            expect(parseFloorSnapshot(withEnemy(missing))).toBeNull();
        }
        for (const forged of [
            { ...honest, species: 7 },
            { ...honest, species: 'x'.repeat(65) },
            { ...honest, level: 201 },
            { ...honest, level: 2.5 },
            { ...honest, level: -1 },
            { ...honest, shiny: 'yes' },
            // Half a sentinel is not a state any reducer writes.
            { ...honest, species: '' },
            { ...honest, level: 0 },
        ]) {
            expect(parseFloorSnapshot(withEnemy(forged))).toBeNull();
        }
        // The whole "not known yet" identity is honest traffic.
        const unknown = { ...honest, species: '', level: 0, shiny: false };
        expect(parseFloorSnapshot(withEnemy(unknown))?.enemies).toEqual({ 'enemy-2': unknown });
    });

    it('refuses a match on a floor with no teams — that is not a state we reduce', () => {
        const sparring = startSparringMatch(sampleState(), DOJO_DEFAULT_RULESET, ['aaa', 'bbb']);
        const noTeams: Record<string, unknown> = { ...sparring };
        delete noTeams['teams'];
        expect(parseFloorSnapshot(noTeams)).toBeNull();
    });
});

describe('parse gate — runStart', () => {
    const mission = {
        id: 'm-1',
        kind: 'daily',
        type: 'find-item',
        dungeonId: 'tiny-woods',
        targetFloor: 2,
        client: 'Bidoof',
        target: 'oran_berry',
        difficulty: 1,
        reward: { money: 100, rp: 10 },
    };

    it('passes a real run start, missions included', () => {
        const payload = {
            dungeonId: 'tiny-woods',
            runSeed: 12345,
            floor: 3,
            missions: [mission],
            raidWeekKey: '2026-W37',
        };
        expect(parseRunStart(JSON.parse(JSON.stringify(payload)))).toEqual(payload);
        expect(parseRunStart({ dungeonId: 'tiny-woods', runSeed: 1 })).toEqual({
            dungeonId: 'tiny-woods',
            runSeed: 1,
        });
    });

    it('keeps the boss arena\'s word on a whereabouts answer, true or nothing (2026-12-24)', () => {
        const parse = (arena: unknown) => parseRunStart({ dungeonId: 'tiny-woods', runSeed: 1, floor: 4, arena });
        expect(parse(true)?.arena).toBe(true);
        expect(parse(false)).not.toHaveProperty('arena');
        expect(parse(undefined)).not.toHaveProperty('arena');
        for (const bad of ['yes', 2, {}, null]) expect(parse(bad)).toBeNull();
    });

    it('passes a rescue run\'s contents salt and refuses one that is not a positive int32', () => {
        expect(parseRunStart({ dungeonId: 'tiny-woods', runSeed: 1, contentsSalt: 12345 })?.contentsSalt).toBe(12345);
        expect(parseRunStart({ dungeonId: 'tiny-woods', runSeed: 1, contentsSalt: 0x7fffffff })?.contentsSalt).toBe(0x7fffffff);
        expect(parseRunStart({ dungeonId: 'tiny-woods', runSeed: 1 })).not.toHaveProperty('contentsSalt');
        for (const bad of [0, -5, 1.5, 0x80000000, '7', null, Number.NaN]) {
            expect(parseRunStart({ dungeonId: 'tiny-woods', runSeed: 1, contentsSalt: bad })).toBeNull();
        }
    });

    it('passes a resume\'s kept coat salt on the same rule (owner 2026-12-19)', () => {
        expect(parseRunStart({ dungeonId: 'tiny-woods', runSeed: 1, contentsSalt: 5, coatSalt: 12345 })?.coatSalt).toBe(12345);
        expect(parseRunStart({ dungeonId: 'tiny-woods', runSeed: 1, contentsSalt: 5 })).not.toHaveProperty('coatSalt');
        for (const bad of [0, -5, 1.5, 0x80000000, '7', null, Number.NaN]) {
            expect(parseRunStart({ dungeonId: 'tiny-woods', runSeed: 1, contentsSalt: 5, coatSalt: bad })).toBeNull();
        }
    });

    it('passes the key of the run\'s number and refuses one that is no uuid (doc 28 §3.1.4)', () => {
        const numberKey = '0b6f3c1e-7a51-4f0e-9d63-2f1a1d6c9e02'; // gitleaks:allow (a fixture run number, not a secret)
        const parse = (key: unknown) => parseRunStart({ dungeonId: 'tiny-woods', runSeed: 1, contentsSalt: 5, coatSalt: 9, numberKey: key });
        expect(parse(numberKey)).toMatchObject({ coatSalt: 9, numberKey });
        expect(parse(undefined)).not.toHaveProperty('numberKey');
        // …or the word that there is none for want of an account
        const said = (noAccount: unknown) => parseRunStart({ dungeonId: 'tiny-woods', runSeed: 1, noAccount });
        expect(said(true)).toMatchObject({ noAccount: true });
        expect(said(false)).not.toHaveProperty('noAccount');
        expect(said('yes')).toBeNull();
        // …or any other reason; one only a newer build knows is still an answer that was no
        const why = (noNumber: unknown) => parseRunStart({ dungeonId: 'tiny-woods', runSeed: 1, noNumber });
        for (const word of ['day-cap', 'refused', 'no-answer']) expect(why(word)).toMatchObject({ noNumber: word });
        expect(why('a-newer-reason')).toMatchObject({ noNumber: 'refused' });
        expect(why(undefined)).not.toHaveProperty('noNumber');
        for (const bad of [true, 7, {}, null]) expect(why(bad)).toBeNull();
        for (const bad of ['', 'number-1', 7, {}, null]) expect(parse(bad)).toBeNull();
    });

    it('passes a number that came on the way, and refuses a run start whose one does not read (doc 28 §3.1.4)', () => {
        const lateNumber = { numberKey: '0b6f3c1e-7a51-4f0e-9d63-2f1a1d6c9e02', coatSalt: 1000, fromFloor: 5 }; // gitleaks:allow (a fixture run number, not a secret)
        const parse = (extra: object) => parseRunStart({ dungeonId: 'tiny-woods', runSeed: 1, contentsSalt: 5, ...extra });
        expect(parse({ lateNumber: { ...lateNumber, more: 1 } })?.lateNumber).toEqual(lateNumber);
        expect(parse({})).not.toHaveProperty('lateNumber');
        for (const bad of [true, null, {}, { ...lateNumber, fromFloor: 1 }, { ...lateNumber, numberKey: 'n' }]) expect(parse({ lateNumber: bad })).toBeNull();
        // When to ask is no floor's business: one that does not read costs only that
        expect(parse({ numberAskDay: '2027-01-04' })?.numberAskDay).toBe('2027-01-04');
        for (const bad of [7, 'soon', null]) expect(parse({ numberAskDay: bad })).not.toHaveProperty('numberAskDay');
        // The steps the party agrees by
        for (const step of ['offer', 'ready', 'go', 'armed'] as const) {
            expect(parseLateNumber({ step, runId: 'r', ...lateNumber, more: 1 })).toEqual({ step, runId: 'r', ...lateNumber });
        }
        for (const bad of [null, 'go', { step: 'maybe', runId: 'r', ...lateNumber }, { step: 'go', ...lateNumber }, { step: 'go', runId: 'r', ...lateNumber, coatSalt: 0 }]) {
            expect(parseLateNumber(bad)).toBeNull();
        }
    });

    it('passes the run\'s floor boosts, each a real true or absent (doc 88 §8, EX-6d)', () => {
        const parse = (floorBoosts: unknown) => parseRunStart({ dungeonId: 'tiny-woods', runSeed: 1, floorBoosts });
        expect(parse({ hiddenStairs: true, kecleonShop: true })?.floorBoosts).toEqual({ hiddenStairs: true, kecleonShop: true });
        expect(parse({ hiddenStairs: false, kecleonShop: true, extra: 9 })?.floorBoosts).toEqual({ kecleonShop: true });
        expect(parseRunStart({ dungeonId: 'tiny-woods', runSeed: 1 })).not.toHaveProperty('floorBoosts');
        for (const bad of [true, 'yes', null, { hiddenStairs: 1 }, { kecleonShop: 'yes' }]) {
            expect(parse(bad)).toBeNull();
        }
    });

    it('passes that the Pit floor\'s mini boss is down, a real true or nothing (doc 103 §6)', () => {
        const parse = (miniBossDown?: unknown) => parseRunStart({ dungeonId: 'the-pit', runSeed: 1, floor: 10, ...(miniBossDown === undefined ? {} : { miniBossDown }) });
        expect(parse(true)?.miniBossDown).toBe(true);
        for (const silent of [undefined, false]) expect(parse(silent)).not.toHaveProperty('miniBossDown');
        for (const bad of ['yes', 1, null]) expect(parse(bad)).toBeNull();
    });

    it('passes what the party works its shortcuts out from, whole or not at all (doc 105 §7)', () => {
        const start = { dungeonId: 'tiny-woods', runSeed: 1, floor: 30 };
        const parse = (shortcuts: unknown) => parseRunStart({ ...start, shortcuts });
        for (const good of [
            { rankTier: 5, skipped: 0, landing: 0 }, { rankTier: 10, skipped: 11, landing: 26 }, { rankTier: 1, skipped: 10, landing: 12 },
        ]) {
            expect(parse({ ...good, extra: 1 })).toEqual({ ...start, shortcuts: good });
            // A rejoiner is told in the whereabouts answer.
            expect(parseWhereabouts({ location: 'dungeon', run: { ...start, shortcuts: good } })?.run?.shortcuts).toEqual(good);
        }
        // An older build says nothing, and the run has none
        expect(parseRunStart(start)).toEqual(start);
        const good = { rankTier: 5, skipped: 11, landing: 26 };
        for (const bad of [
            null, 5, [], {}, { rankTier: 5 }, { ...good, rankTier: 0 }, { ...good, rankTier: 11 }, { ...good, rankTier: '5' },
            { ...good, skipped: -1 }, { ...good, skipped: 1.5 }, { ...good, landing: null }, { ...good, landing: 1e9 },
            // Skipped floors and a landing come together, below what was skipped
            { ...good, skipped: 0 }, { ...good, landing: 0 }, { ...good, landing: 12 },
        ]) expect(parse(bad), JSON.stringify(bad)).toBeNull();
    });

    it('passes the order the Pit\'s dungeons come in, and refuses one no run can have (doc 106 §5.3)', () => {
        const start = { dungeonId: 'the-pit', runSeed: 1, floor: 12 };
        const day = { pitDay: '2027-01-04', pitRule: 1 };
        // A newer build's rule goes through: the follow says it cannot go
        for (const order of [day, { ...day, pitRule: 2 }]) {
            expect(parseRunStart({ ...start, ...order })).toEqual({ ...start, ...order });
            expect(parseWhereabouts({ location: 'dungeon', run: { ...start, ...order } })?.run).toEqual({ ...start, ...order });
        }
        // The main quest's order reads as an older build's silence
        for (const old of [{}, { pitRule: 0 }]) expect(parseRunStart({ ...start, ...old })).toEqual(start);
        for (const bad of [{ pitRule: 1 }, { ...day, pitDay: '2027-02-29' }, { ...day, pitDay: 5 }, { ...day, pitRule: '1' }, { ...day, pitRule: null }, { ...day, pitRule: -1 }]) {
            expect(parseRunStart({ ...start, ...bad }), JSON.stringify(bad)).toBeNull();
        }
    });

    it('passes what a resumed run took on its floor, whole or not at all (owner 2026-12-23)', () => {
        const parse = (floorTaken: unknown) => parseRunStart({ dungeonId: 'tiny-woods', runSeed: 1, floor: 3, floorTaken });
        const taken = { lootedTiles: ['4,7', 'shelf:0', 'room@3,3'], trapUses: { '9,3': 2 } };
        expect(parse({ ...taken, extra: 1 })?.floorTaken).toEqual(taken);
        expect(parse({ lootedTiles: [], trapUses: {} })?.floorTaken).toEqual({ lootedTiles: [], trapUses: {} });
        // An older build says nothing
        expect(parseRunStart({ dungeonId: 'tiny-woods', runSeed: 1, floor: 3 })).not.toHaveProperty('floorTaken');
        for (const bad of [
            null, 'x', [], {}, { lootedTiles: ['4,7'] }, { trapUses: {} },
            { ...taken, lootedTiles: ['4,7', 5] }, { ...taken, lootedTiles: ['4;7'] }, { ...taken, lootedTiles: ['shelf:-1'] },
            // Each player's own, never the party's
            { ...taken, lootedTiles: ['bazaar-sold:2'] },
            { ...taken, lootedTiles: Array.from({ length: 2049 }, () => '1,1') },
            { ...taken, trapUses: { x: 1 } }, { ...taken, trapUses: { '9,3': 0 } }, { ...taken, trapUses: { '9,3': 100 } },
            { ...taken, trapUses: { '9,3': '2' } },
        ]) {
            expect(parse(bad), JSON.stringify(bad)?.slice(0, 60)).toBeNull();
        }
    });

    it('passes an expedition’s public seed and its source as a pair (doc 87 §9.2.3)', () => {
        expect(parseRunStart({ dungeonId: 'tiny-woods', runSeed: 9, publicSeed: -7, layoutSource: 'salted' })).toEqual({
            dungeonId: 'tiny-woods',
            runSeed: 9,
            publicSeed: -7,
            layoutSource: 'salted',
        });
        expect(parseRunStart({ dungeonId: 'tiny-woods', runSeed: 9, publicSeed: 9, layoutSource: 'offline' })).toMatchObject({
            publicSeed: 9,
            layoutSource: 'offline',
        });
        // A starter on an older build says nothing: `runSeed` played offline.
        expect(parseRunStart({ dungeonId: 'tiny-woods', runSeed: 9 })).not.toHaveProperty('publicSeed');
        for (const bad of [
            { publicSeed: 7 },
            { layoutSource: 'salted' },
            { publicSeed: 7, layoutSource: 'unsalted' },
            { publicSeed: 1.5, layoutSource: 'salted' },
            { publicSeed: 0x80000000, layoutSource: 'salted' },
            { publicSeed: '7', layoutSource: 'salted' },
            // An offline word names `runSeed` as its public seed, or it lies.
            { publicSeed: 7, layoutSource: 'offline' },
        ]) {
            expect(parseRunStart({ dungeonId: 'tiny-woods', runSeed: 9, ...bad })).toBeNull();
        }
    });

    it('passes the starter’s story beat, including the empty "none" (doc 68 §3.8)', () => {
        expect(parseRunStart({ dungeonId: 'foggy-forest', runSeed: 1, storyBeat: 'act2.uxie' })?.storyBeat).toBe('act2.uxie');
        expect(parseRunStart({ dungeonId: 'foggy-forest', runSeed: 1, storyBeat: '' })?.storyBeat).toBe('');
        expect(parseRunStart({ dungeonId: 'foggy-forest', runSeed: 1, storyBeat: 7 })).toBeNull();
    });

    it('passes an owner-aware union plan for host and guest missions', () => {
        const payload = {
            dungeonId: 'tiny-woods',
            runSeed: 42,
            missionPlan: {
                dungeonId: 'tiny-woods',
                entries: [
                    { mission, ownerPeerIds: ['guest-peer', 'host-peer'] },
                ],
            },
        };
        expect(parseRunStart(payload)).toEqual(payload);
        expect(parseRunStart({
            ...payload,
            missionPlan: {
                dungeonId: 'tiny-woods',
                entries: [{ mission, ownerPeerIds: [] }],
            },
        })).toBeNull();
    });

    it('passes a mission as deep as the schema allows (a rescue from a deep floor)', () => {
        const deep = { ...mission, targetFloor: MISSION_MAX_TARGET_FLOOR };
        expect(MISSION_MAX_TARGET_FLOOR).toBe(99);
        expect(parseRunStart({ dungeonId: 'tiny-woods', runSeed: 1, missions: [deep] })?.missions).toEqual([deep]);
    });

    it('refuses a mission list that is not a list of missions', () => {
        for (const missions of [
            'all of them',
            [{ ...mission, targetFloor: MISSION_MAX_TARGET_FLOOR + 1 }],
            [{ ...mission, targetFloor: 0 }],
            [{ ...mission, type: 'mint-me-an-item' }],
            [{ ...mission, reward: { money: -1, rp: 0 } }],
            [null],
            [mission, 'and one more'],
            Array.from({ length: MAX_SHARED_MISSIONS + 1 }, (_, i) => ({ ...mission, id: `m-${i}` })),
        ]) {
            expect(parseRunStart({ dungeonId: 'tiny-woods', runSeed: 1, missions })).toBeNull();
        }
    });

    describe('hostFirstClear (owner, 2026-10-05: the host\'s first clear caps the party)', () => {
        const start = { dungeonId: 'tiny-woods', runSeed: 9, floor: 2 };

        it('passes the host\'s first clear through', () => {
            const payload = { ...start, hostFirstClear: true };
            expect(parseRunStart(JSON.parse(JSON.stringify(payload)))).toEqual(payload);
        });

        it('reads an explicit false as no field at all', () => {
            expect(parseRunStart({ ...start, hostFirstClear: false })).toEqual(start);
        });

        it('refuses anything but a real boolean, rather than guessing a cap', () => {
            for (const hostFirstClear of ['true', 1, 0, null, {}, []]) {
                expect(parseRunStart({ ...start, hostFirstClear }), String(hostFirstClear)).toBeNull();
            }
        });

        it('a host on an older build (no field) parses exactly as before', () => {
            const parsed = parseRunStart(start);
            expect(parsed).toEqual(start);
            expect(parsed).not.toHaveProperty('hostFirstClear');
        });

        it('is purely additive: every field an older peer reads is unchanged beside it', () => {
            // An older follower reads the fields it knows and drops the rest,
            // so the run it builds from this payload is the run it always built.
            const { hostFirstClear, ...rest } = parseRunStart({ ...start, hostFirstClear: true })!;
            expect(hostFirstClear).toBe(true);
            expect(rest).toEqual(parseRunStart(start));
        });

        it('rides a whereabouts answer the same way', () => {
            const run = { ...start, hostFirstClear: true };
            expect(parseWhereabouts({ location: 'dungeon', run })).toEqual({ location: 'dungeon', run });
            expect(parseWhereabouts({ location: 'dungeon', run: { ...start, hostFirstClear: 'yes' } }))
                .toBeNull();
        });
    });

    it('never throws, and refuses a run start with no dungeon or seed', () => {
        for (const raw of HOSTILE) {
            expect(() => parseRunStart(raw)).not.toThrow();
            expect(parseRunStart(raw)).toBeNull();
        }
        expect(parseRunStart({ dungeonId: 'tiny-woods' })).toBeNull();
        expect(parseRunStart({ runSeed: 1 })).toBeNull();
        expect(parseRunStart({ dungeonId: 'tiny-woods', runSeed: Number.POSITIVE_INFINITY }))
            .toBeNull();
    });
});

describe('parse gate — whereabouts (reload → rejoin)', () => {
    it('passes the hub answer and the dungeon answer', () => {
        expect(parseWhereabouts({ location: 'hub' })).toEqual({ location: 'hub' });
        // The Stadium since 2026-09-21: it broadcasts `location: 'club'` like
        // any other world scene, so a peer answering from the dance floor has
        // to get through this gate. It used to be refused here — correctly, at
        // the time, because no peer could be standing in a room that had no
        // presence tag.
        expect(parseWhereabouts({ location: 'club' })).toEqual({ location: 'club' });
        const underground = {
            location: 'dungeon',
            run: { dungeonId: 'tiny-woods', runSeed: 7, floor: 3 },
        };
        expect(parseWhereabouts(JSON.parse(JSON.stringify(underground)))).toEqual(underground);
    });

    it('holds the nested run to the same gate a broadcast runStart goes through', () => {
        // It ends up in `followPartyRun`, which starts a real run off it —
        // arriving as an answer rather than an announcement earns it nothing.
        expect(parseWhereabouts({ location: 'dungeon', run: { dungeonId: 'tiny-woods' } }))
            .toBeNull();
        expect(parseWhereabouts({ location: 'dungeon', run: 'tiny-woods' })).toBeNull();
    });

    it('never throws, and refuses a place no peer could be standing in', () => {
        for (const raw of HOSTILE) {
            expect(() => parseWhereabouts(raw)).not.toThrow();
            expect(parseWhereabouts(raw)).toBeNull();
        }
        expect(parseWhereabouts({ location: 'atlantis' })).toBeNull();
        // A scene key is not a presence tag, and the gate reads the registry's
        // tags — `MainMenu` has none, so it never becomes a place.
        expect(parseWhereabouts({ location: 'MainMenu' })).toBeNull();
    });
});

describe('parse gate — party invites (doc 50 §7a.2)', () => {
    it('accepts a share code exactly as the generator writes it', () => {
        expect(parsePartyInvite({ c: 'ABCDEF', v: 1 })).toEqual({ c: 'ABCDEF', v: 1 });
        expect(parsePartyInvite({ c: 'Q7R2TX', v: 1, extra: 'dropped' })).toEqual({ c: 'Q7R2TX', v: 1 });
    });

    it('refuses a code it would have to repair, an unknown version and hostile shapes', () => {
        for (const raw of [
            { c: 'abcdef', v: 1 },
            { c: ' ABCDEF', v: 1 },
            { c: 'ABC-DEF', v: 1 },
            { c: 'ABCDE0', v: 1 },
            { c: 'ABCDEFG', v: 1 },
            { c: 'ABCDEF', v: 2 },
            { c: 'ABCDEF' },
            { c: 123456, v: 1 },
            ...HOSTILE,
        ]) {
            expect(() => parsePartyInvite(raw)).not.toThrow();
            expect(parsePartyInvite(raw)).toBeNull();
        }
    });

    it('answers are one of four words, nothing else', () => {
        for (const r of ['accept', 'decline', 'busy', 'full']) {
            expect(parsePartyInviteReply({ r })).toEqual({ r });
        }
        for (const raw of [{ r: 'maybe' }, { r: 1 }, {}, ...HOSTILE]) {
            expect(parsePartyInviteReply(raw)).toBeNull();
        }
    });
});

describe('parse gate — tables (doc 26 §2)', () => {
    it('passes real table intents and events, opaque move and all', () => {
        const envelope: TableIntentEnvelope = {
            tableId: 'yard:chess',
            from: 'peer-b',
            intent: { kind: 'move', move: { from: 12, to: 28 } },
        };
        expect(parseTableIntentEnvelope(JSON.parse(JSON.stringify(envelope)))).toEqual(envelope);

        const event: TableEvent = {
            tableId: 'yard:chess',
            seq: 4,
            body: { kind: 'moved', seat: 1, move: { from: 12, to: 28 } },
        };
        expect(parseTableEvent(JSON.parse(JSON.stringify(event)))).toEqual(event);
        expect(
            parseTableEvent({
                tableId: 'yard:chess',
                seq: 5,
                body: { kind: 'ended', outcome: { winner: null, reasonKey: 'story.yard.end.x' } },
            }),
        ).toEqual({
            tableId: 'yard:chess',
            seq: 5,
            body: { kind: 'ended', outcome: { winner: null, reasonKey: 'story.yard.end.x' } },
        });
    });

    it('never throws, and refuses unknown kinds or a missing table id', () => {
        for (const raw of HOSTILE) {
            expect(() => parseTableEvent(raw)).not.toThrow();
            expect(parseTableEvent(raw)).toBeNull();
            expect(parseTableIntentEnvelope(raw)).toBeNull();
            expect(parseTableSnapshot(raw)).toBeNull();
        }
        expect(parseTableIntentEnvelope({ from: 'p', intent: { kind: 'sit' } })).toBeNull();
        expect(
            parseTableEvent({ tableId: 't', seq: 1, body: { kind: 'payMeTickets' } }),
        ).toBeNull();
        expect(
            parseTableEvent({ tableId: 't', seq: 1, body: { kind: 'moved', seat: -1, move: 1 } }),
        ).toBeNull();
    });

    it('round-trips a table snapshot and refuses one that names another table', () => {
        const state = initialTableState('yard:chess', 'chess', 'aaa');
        const snapshot: TableSnapshot = { tableId: 'yard:chess', state };
        expect(parseTableSnapshot(JSON.parse(JSON.stringify(snapshot)))).toEqual(snapshot);
        expect(
            parseTableSnapshot({ tableId: 'yard:chess', state: { ...state, tableId: 'yard:other' } }),
        ).toBeNull();
        expect(
            parseTableSnapshot({ tableId: 'yard:chess', state: { ...state, phase: 'winning' } }),
        ).toBeNull();
        expect(
            parseTableSnapshot({ tableId: 'yard:chess', state: { ...state, seats: null } }),
        ).toBeNull();
    });

    it('carries the intent-delivery seq and watermark (doc 39 §2.10), and tolerates their absence', () => {
        const envelope: TableIntentEnvelope = {
            tableId: 'yard:chess',
            from: 'peer-b',
            intent: { kind: 'sit' },
            seq: 3,
        };
        expect(parseTableIntentEnvelope(JSON.parse(JSON.stringify(envelope)))).toEqual(envelope);
        // An older build's envelope has no seq, and still parses.
        expect(parseTableIntentEnvelope({ ...envelope, seq: undefined })).toEqual({
            tableId: 'yard:chess',
            from: 'peer-b',
            intent: { kind: 'sit' },
        });
        for (const seq of [0, -1, 1.5, '3', null]) {
            expect(parseTableIntentEnvelope({ ...envelope, seq })).toBeNull();
        }

        const ack: TableEvent = {
            tableId: 'yard:chess',
            seq: 6,
            body: { kind: 'intentsSeen', through: { 'peer-b': 3, gone: 0 } },
        };
        expect(parseTableEvent(JSON.parse(JSON.stringify(ack)))).toEqual(ack);
        expect(parseTableEvent({ ...ack, body: { kind: 'intentsSeen', through: {} } })).toBeNull();
        expect(
            parseTableEvent({ ...ack, body: { kind: 'intentsSeen', through: { 'peer-b': -1 } } }),
        ).toBeNull();

        const state = { ...initialTableState('yard:chess', 'chess', 'aaa'), intentSeen: { aaa: 2 } };
        expect(parseTableSnapshot({ tableId: 'yard:chess', state })?.state.intentSeen).toEqual({ aaa: 2 });
        expect(
            parseTableSnapshot({ tableId: 'yard:chess', state: { ...state, intentSeen: { aaa: 0 } } }),
        ).toBeNull();
    });
});

describe('parse gate — escape carry (doc 10 §5)', () => {
    it('round-trips an escape, with or without a dungeon id', () => {
        for (const payload of [
            { floor: 4, dungeon: 'tiny-woods' },
            { floor: 1, dungeon: '' },
        ]) {
            expect(parsePartyEscape(JSON.parse(JSON.stringify(payload)))).toEqual(payload);
        }
    });

    it('never throws on null or wrong types, and refuses a bad floor or id', () => {
        for (const raw of HOSTILE) {
            expect(() => parsePartyEscape(raw)).not.toThrow();
            expect(parsePartyEscape(raw)).toBeNull();
        }
        for (const floor of ['3', null, 0, -1, NaN, Infinity]) {
            expect(parsePartyEscape({ floor, dungeon: 'tiny-woods' })).toBeNull();
        }
        for (const dungeon of [undefined, 7, 'Tiny Woods', 'x'.repeat(65)]) {
            expect(parsePartyEscape({ floor: 2, dungeon })).toBeNull();
        }
    });
});

describe('parse gate — stairs vote / readiness (doc 10 §3)', () => {
    it('round-trips a vote, a detour vote and a readiness unchanged', () => {
        for (const payload of [
            { floor: 3, secret: 0 },
            { floor: 3, secret: 1 },
            { floor: 7, secret: 3 },
        ]) {
            expect(parseStairsVote(JSON.parse(JSON.stringify(payload)))).toEqual(payload);
        }
    });

    it('reads an absent detour code as the plain stairs, which is what it always meant', () => {
        expect(parseStairsVote({ floor: 2 })).toEqual({ floor: 2, secret: 0 });
    });

    it('never throws on null or wrong types', () => {
        for (const raw of HOSTILE) {
            expect(() => parseStairsVote(raw)).not.toThrow();
            expect(parseStairsVote(raw)).toBeNull();
        }
        for (const floor of ['3', null, true, NaN, Infinity]) {
            expect(parseStairsVote({ floor, secret: 0 })).toBeNull();
        }
        expect(parseStairsVote({ floor: 3, secret: '1' })).toBeNull();
        expect(parseStairsVote({ floor: 3, secret: null })).toBeNull();
    });

    it('refuses floors and detour codes out of range', () => {
        for (const floor of [0, -1, 2.5, 1e99]) {
            expect(parseStairsVote({ floor, secret: 0 })).toBeNull();
        }
        // An unknown detour is refused rather than decoded as the plain exit.
        for (const secret of [-1, 0.5, 99]) {
            expect(parseStairsVote({ floor: 3, secret })).toBeNull();
        }
    });

    it('drops fields it does not know', () => {
        expect(parseStairsVote({ floor: 3, secret: 1, from: 'forged', hp: 999 })).toEqual({
            floor: 3,
            secret: 1,
        });
    });
});

describe('parse gate — table hello / bye / snapshot request (doc 26 §2)', () => {
    const hello = { tableId: 'yard:chess', gameId: 'chess', hostId: 'peer-a', seq: 4 };

    it('round-trips each message unchanged', () => {
        expect(parseTableHello(JSON.parse(JSON.stringify(hello)))).toEqual(hello);
        // A late joiner says seq 0, and a table before its election has no host.
        expect(parseTableHello({ ...hello, hostId: '', seq: 0 })).toEqual({ ...hello, hostId: '', seq: 0 });
        expect(parseTableBye({ tableId: 'yard:chess' })).toEqual({ tableId: 'yard:chess' });
        expect(parseTableSnapReq({ tableId: 'yard:chess' })).toEqual({ tableId: 'yard:chess' });
    });

    it('never throws on null or wrong types', () => {
        for (const raw of HOSTILE) {
            for (const parse of [parseTableHello, parseTableBye, parseTableSnapReq]) {
                expect(() => parse(raw)).not.toThrow();
                expect(parse(raw)).toBeNull();
            }
        }
        // `payload.seq < now.seq` against a string or NaN is a comparison that lies.
        for (const seq of ['9', null, NaN, true]) {
            expect(parseTableHello({ ...hello, seq })).toBeNull();
        }
        expect(parseTableHello({ ...hello, tableId: 7 })).toBeNull();
        expect(parseTableHello({ ...hello, gameId: undefined })).toBeNull();
        expect(parseTableHello({ ...hello, hostId: null })).toBeNull();
        for (const tableId of [undefined, null, 7, '', ['yard:chess']]) {
            expect(parseTableBye({ tableId })).toBeNull();
            expect(parseTableSnapReq({ tableId })).toBeNull();
        }
    });

    it('refuses out-of-range values', () => {
        for (const seq of [-1, 1.5, Number.MAX_SAFE_INTEGER + 2]) {
            expect(parseTableHello({ ...hello, seq })).toBeNull();
        }
        const long = 'x'.repeat(65);
        expect(parseTableHello({ ...hello, tableId: long })).toBeNull();
        expect(parseTableHello({ ...hello, hostId: long })).toBeNull();
        expect(parseTableBye({ tableId: long })).toBeNull();
        expect(parseTableSnapReq({ tableId: long })).toBeNull();
    });

    it('drops fields it does not know', () => {
        expect(parseTableHello({ ...hello, seats: ['forged'], state: {} })).toEqual(hello);
        expect(parseTableBye({ tableId: 't', from: 'forged' })).toEqual({ tableId: 't' });
        expect(parseTableSnapReq({ tableId: 't', from: 'forged' })).toEqual({ tableId: 't' });
    });
});

describe('parse gate — presence', () => {
    /** What `PartySessionService.localStatus` broadcasts, field for field. */
    const presence: PresenceBody = {
        accessories: 'straw-hat',
        name: 'Rescue Team',
        species: 'Pikachu',
        badge: '🥉',
        rankTier: 2,
        location: 'dungeon',
        homeOwner: '',
        homeRoom: '',
        floor: 4,
        hp: 31,
        maxHp: 40,
        x: 12,
        y: 9,
        dir: 'down-left',
        hd: 45,
        mv: 1,
        inCutscene: 0,
        atStairs: 0,
        level: 12,
        st: 'burn,sleep',
        stg: 'atk:11',
        atk: 30,
        def: 25,
        spa: 28,
        spd: 22,
        mega: '',
        fm: 'Meloetta-Pirouette',
        shiny: 1,
        tm: 'Mega-X',
        mvs: 'Ember,Tackle,Quick Attack',
        rc: 0,
        vf: 1,
        dsv: 1,
        fs: 2,
    };
    const minimal = {
        name: 'Rescue Team', species: 'Pikachu', badge: '⚪', floor: 0, hp: 0, maxHp: 0, x: 0, y: 0,
    };

    it('round-trips a full heartbeat unchanged', () => {
        expect(parsePresence(JSON.parse(JSON.stringify(presence)))).toEqual(presence);
        // A town beat: scene pixels, not tiles, on doc 73's 1/4-px quantum.
        const town = { ...presence, location: 'north', floor: 0, x: 1480.25, y: 612.75 };
        expect(parsePresence(town)).toEqual(town);
    });

    it('carries the look lk (alt n of the alternate colors), absent from an older peer', () => {
        expect(parsePresence({ ...minimal, lk: 1 })?.lk).toBe(1);
        expect(parsePresence({ ...minimal, lk: 0 })?.lk).toBe(0);
        expect(parsePresence({ ...minimal, lk: 9 })?.lk).toBe(9);
        expect(parsePresence(minimal)).not.toHaveProperty('lk');
        // Out of range or not a whole number is a malformed heartbeat, as any field's.
        for (const lk of [-1, 10, 1.5, '1', null]) expect(parsePresence({ ...minimal, lk }), String(lk)).toBeNull();
    });

    it('carries the gender gd (0 none, 1 male, 2 female), absent from an older peer', () => {
        for (const gd of [0, 1, 2]) expect(parsePresence({ ...minimal, gd })?.gd, String(gd)).toBe(gd);
        expect(parsePresence(minimal)).not.toHaveProperty('gd');
        for (const gd of [-1, 3, 1.5, 'F', null]) expect(parsePresence({ ...minimal, gd }), String(gd)).toBeNull();
    });

    it('carries the Spinda spot seed sp (a 32-bit word, 0 = none), absent from an older peer', () => {
        expect(parsePresence({ ...minimal, sp: 0 })?.sp).toBe(0);
        expect(parsePresence({ ...minimal, sp: 1 })?.sp).toBe(1);
        expect(parsePresence({ ...minimal, sp: 0x12345678 })?.sp).toBe(0x12345678);
        expect(parsePresence({ ...minimal, sp: 0xffffffff })?.sp).toBe(0xffffffff);
        expect(parsePresence(minimal)).not.toHaveProperty('sp');
        // Out of range, not a whole number or not a number is a malformed heartbeat.
        for (const sp of [-1, 0x100000000, 1.5, Number.NaN, Infinity, '7', null, true, {}, [3]]) {
            expect(parsePresence({ ...minimal, sp }), String(sp)).toBeNull();
        }
    });

    it('reads the heading hd and the elevation z, and leaves both out for an older peer (doc 73)', () => {
        const pose = { ...minimal, x: 412.25, y: 96.75, z: 12.5, hd: 225, dir: 'up-right' };
        expect(parsePresence(pose)).toEqual(pose);
        // Every heading a sender can write, and 360 as the same facing as 0.
        for (const hd of [0, 1, 179.5, 359, 360]) expect(parsePresence({ ...minimal, hd })?.hd, String(hd)).toBe(hd);
        // A pre-doc-73 peer sends neither: no heading assumed, no height.
        expect(parsePresence(minimal)).not.toHaveProperty('hd');
        expect(parsePresence(minimal)).not.toHaveProperty('z');
        expect(parsePresence({ ...minimal, z: -4 })?.z).toBe(-4);
    });

    it('carries the party-only dungeon id and place key, and refuses a forged one (doc 69 §8.1)', () => {
        const below = { ...minimal, location: 'dungeon', floor: 3, dungeonId: 'tiny-woods', placeKey: '' };
        expect(parsePresence(below)).toEqual(below);
        const above = { ...minimal, location: 'north', dungeonId: '', placeKey: 'the-sealed-coast' };
        expect(parsePresence(above)).toEqual(above);
        // Absent on an older peer: nothing is assumed.
        expect(parsePresence(minimal)).not.toHaveProperty('dungeonId');
        for (const value of ['Tiny Woods', 'tiny_woods', '-x', 'x-', 'a'.repeat(65), 7, null, '<b>']) {
            expect(parsePresence({ ...minimal, dungeonId: value }), String(value)).toBeNull();
            expect(parsePresence({ ...minimal, placeKey: value }), String(value)).toBeNull();
        }
    });

    it('reads the advertised vote protocol without assuming an older peer supports it', () => {
        expect(parsePresence({ ...minimal, partyVoteVersion: 1 })?.partyVoteVersion).toBe(1);
        expect(parsePresence(minimal)?.partyVoteVersion).toBeUndefined();
        for (const value of [-1, 256, 1.5, '1', null]) expect(parsePresence({ ...minimal, partyVoteVersion: value })).toBeNull();
        expect(parseRunStart({ dungeonId: 'tiny-woods', runSeed: 42, runId: 'shared-run', partyVoteVersion: 1 })?.partyVoteVersion).toBe(1);
        expect(parseRunStart({ dungeonId: 'tiny-woods', runSeed: 42 })?.partyVoteVersion).toBeUndefined();
    });

    it('reads the advertised shortcuts, a later version included, and assumes none', () => {
        for (const scv of [0, 1, 2]) expect(parsePresence({ ...minimal, scv })?.scv).toBe(scv);
        expect(parsePresence(minimal)).not.toHaveProperty('scv');
        for (const scv of [-1, 256, 1.5, '1', null]) expect(parsePresence({ ...minimal, scv }), String(scv)).toBeNull();
    });

    it('reads whether a peer can take a number on the way, a later version included, and assumes not (doc 28 §3.1.4)', () => {
        for (const lnv of [0, 1, 2]) expect(parsePresence({ ...minimal, lnv })?.lnv).toBe(lnv);
        expect(parsePresence(minimal)).not.toHaveProperty('lnv');
        for (const lnv of [-1, 256, 1.5, '1', null]) expect(parsePresence({ ...minimal, lnv }), String(lnv)).toBeNull();
    });

    it('reads which Pit orders a peer lays, a later number included, and assumes none (doc 106 §5.3)', () => {
        for (const pov of [0, 1, 2]) expect(parsePresence({ ...minimal, pov })?.pov).toBe(pov);
        expect(parsePresence(minimal)).not.toHaveProperty('pov');
        for (const pov of [-1, 256, 1.5, '1', null]) expect(parsePresence({ ...minimal, pov }), String(pov)).toBeNull();
    });

    it('lets an older peer leave out every optional field', () => {
        expect(parsePresence(minimal)).toEqual(minimal);
    });

    it('filters a name and keeps an unknown status for the receiver to drop', () => {
        const parsed = parsePresence({ ...minimal, name: 'Team b1tch', st: 'burn,zombified' });
        expect(parsed?.name).toBe('Team ♪♪♪');
        // `st` stays wire text: the readers drop what this build has no status for.
        expect(parsed?.st).toBe('burn,zombified');
        expect(parsePresenceStatuses(parsed?.st)).toEqual(['burn']);
    });

    it('bounds a name to TEAM_NAME_MAX_LENGTH, never splitting a surrogate pair', () => {
        expect(parsePresence({ ...minimal, name: 'x'.repeat(128) })?.name).toBe('x'.repeat(TEAM_NAME_MAX_LENGTH));
        // The filter judges the whole word before the cut, so no fragment of it survives.
        const pad = 'x'.repeat(TEAM_NAME_MAX_LENGTH - 3);
        expect(parsePresence({ ...minimal, name: `${pad} bitch` })?.name).toBe(`${pad} ♪♪`);
        // An emoji straddling the cut goes whole, not as half a pair.
        const straddled = `${'x'.repeat(TEAM_NAME_MAX_LENGTH - 1)}🦊`;
        expect(parsePresence({ ...minimal, name: straddled })?.name).toBe('x'.repeat(TEAM_NAME_MAX_LENGTH - 1));
        // An honest name is untouched.
        expect(parsePresence(minimal)?.name).toBe('Rescue Team');
    });

    it('keeps a world peer id (wid) and a party tag (pt), and refuses malformed ones (doc 50 §7.2, §7a.3)', () => {
        expect(parsePresence({ ...minimal, wid: 'w-7', pt: '3fa' })).toEqual({ ...minimal, wid: 'w-7', pt: '3fa' });
        expect(parsePresence({ ...minimal, wid: '' })).toEqual({ ...minimal, wid: '' });
        for (const bad of [{ wid: 'has space' }, { wid: 'x'.repeat(33) }, { wid: 7 }, { pt: '3FA' }, { pt: '3fa0' }, { pt: 3 }]) {
            expect(parsePresence({ ...minimal, ...bad }), JSON.stringify(bad)).toBeNull();
        }
    });

    it('keeps the world a member is seated in (wld), \'\' outside one, and refuses a malformed id (doc 50 §7a.2)', () => {
        expect(parsePresence({ ...minimal, wld: 'zosma' })).toEqual({ ...minimal, wld: 'zosma' });
        expect(parsePresence({ ...minimal, wld: '' })).toEqual({ ...minimal, wld: '' });
        // An older build sends none, and reads as in no world.
        expect(parsePresence(minimal)).not.toHaveProperty('wld');
        for (const bad of ['Zosma', 'auto ', '7zosma', 'x'.repeat(33), 'has space', 7, null]) {
            expect(parsePresence({ ...minimal, wld: bad }), JSON.stringify(bad)).toBeNull();
        }
    });

    it('reads the seal capability dsv as exactly 1, and absent as legacy (doc 62 §10.2a)', () => {
        expect(parsePresence({ ...minimal, dsv: 1 })).toEqual({ ...minimal, dsv: 1 });
        // A legacy build sends nothing, and reads as no capability.
        expect(parsePresence(minimal)?.dsv).toBeUndefined();
        // One version exists: a 0, a future 2 or a wrong type is not a capability we speak.
        for (const value of [0, 2, 1.5, '1', true, null]) {
            expect(parsePresence({ ...minimal, dsv: value }), String(value)).toBeNull();
        }
    });

    it('never throws on null or wrong types', () => {
        for (const raw of HOSTILE) {
            expect(() => parsePresence(raw)).not.toThrow();
            expect(parsePresence(raw)).toBeNull();
        }
        const wrong: Record<string, unknown> = {
            name: 7, species: 25, badge: null, floor: '4', hp: '31', maxHp: null, x: NaN, y: Infinity,
            accessories: ['straw-hat'], rankTier: '2', location: 42, homeOwner: {}, homeRoom: 1,
            dir: 1, hd: '45', z: '2', mv: true, inCutscene: '1', atStairs: null, level: '12', st: ['burn'],
            stg: {}, atk: '30', def: [], spa: null, spd: false, mega: 0, fm: 1, shiny: true, tm: 1, mvs: ['Ember'], rc: 'yes', vf: true, fs: '1',
        };
        for (const [key, value] of Object.entries(wrong)) {
            expect(parsePresence({ ...presence, [key]: value }), key).toBeNull();
        }
        // The eight fields `PeerPresence` requires are required here.
        for (const key of Object.keys(minimal)) {
            expect(parsePresence({ ...presence, [key]: undefined }), key).toBeNull();
        }
    });

    it('refuses out-of-range values and unknown enums', () => {
        const out: [string, unknown][] = [
            ['name', 'x'.repeat(129)],
            ['species', ''],
            ['species', 'x'.repeat(65)],
            ['badge', 'x'.repeat(17)],
            ['floor', -1],
            ['floor', 1.5],
            ['floor', 1e99],
            ['hp', -1],
            ['maxHp', 1e99],
            ['x', 1e99],
            ['y', -1e99],
            ['accessories', 'x'.repeat(1025)],
            ['rankTier', 0],
            ['rankTier', 11],
            ['location', 'atlantis'],
            // `tm` is a closed set of formes, never free text.
            ['tm', 'Mega-Z'],
            ['tm', 'Primal'],
            ['tm', 'join my discord'],
            ['location', 'MainMenu'],
            ['homeOwner', 'x'.repeat(129)],
            ['dir', 'sideways'],
            ['hd', -1],
            ['hd', 360.5],
            ['hd', 1e99],
            ['z', 1e99],
            ['z', -1e99],
            ['mv', 2],
            ['inCutscene', -1],
            ['atStairs', 0.5],
            ['level', 0],
            ['level', 201],
            ['st', 'x'.repeat(1025)],
            ['atk', -5],
            ['mega', 'x'.repeat(65)],
            ['fm', 'x'.repeat(65)],
            ['rc', 2],
            ['vf', 2],
            ['fs', 3],
        ];
        for (const [key, value] of out) {
            expect(parsePresence({ ...presence, [key]: value }), `${key}=${String(value)}`).toBeNull();
        }
    });

    it("keeps fm, a move's dungeon forme, only as the battle-formes table spells one (Relic Song)", () => {
        expect(parsePresence({ ...minimal, fm: 'meloetta-pirouette' })?.fm).toBe('Meloetta-Pirouette');
        expect(parsePresence({ ...minimal, fm: '' })?.fm).toBe('');
        // A forme this build has no row for reads as the base forme, and the
        // heartbeat still arrives (a later build's forme costs one word).
        expect(parsePresence({ ...minimal, fm: 'Deoxys-Attack' })?.fm).toBe('');
        // An ability's forme is in the table too (#6486, part 18).
        expect(parsePresence({ ...minimal, fm: 'wishiwashi-school' })?.fm).toBe('Wishiwashi-School');
        // An older peer sends none at all.
        expect(parsePresence(minimal)).not.toHaveProperty('fm');
    });

    it("keeps il, Illusion's guise, only as a species the dex knows (#6486, part 19)", () => {
        expect(parsePresence({ ...minimal, il: 'pikachu' })?.il).toBe('Pikachu');
        expect(parsePresence({ ...minimal, il: '' })?.il).toBe('');
        // Not a Pokémon: no guise, and the heartbeat still arrives.
        expect(parsePresence({ ...minimal, il: 'join my discord' })?.il).toBe('');
        expect(parsePresence({ ...minimal, il: 7 })).toBeNull();
        expect(parsePresence(minimal)).not.toHaveProperty('il');
    });

    it('carries the lake: the phase fl, the held species fc and its coat fcs (doc 108 §5)', () => {
        for (let fl = 0; fl <= 6; fl++) expect(parsePresence({ ...minimal, fl })?.fl, String(fl)).toBe(fl);
        for (const fcs of [0, 1]) expect(parsePresence({ ...minimal, fcs })?.fcs, String(fcs)).toBe(fcs);
        for (const fl of [-1, 7, 1.5, Number.NaN, '1', true, null]) expect(parsePresence({ ...minimal, fl }), String(fl)).toBeNull();
        for (const fcs of [-1, 2, 0.5, '1', true, null]) expect(parsePresence({ ...minimal, fcs }), String(fcs)).toBeNull();
        expect(parsePresence({ ...minimal, fc: 'magikarp' })?.fc).toBe('Magikarp');
        expect(parsePresence({ ...minimal, fc: '' })?.fc).toBe('');
        // Not a Pokémon: nothing held, and the heartbeat still arrives.
        expect(parsePresence({ ...minimal, fl: 5, fc: 'join my discord' })).toMatchObject({ fl: 5, fc: '' });
        expect(parsePresence({ ...minimal, fc: 7 })).toBeNull();
        expect(parsePresence({ ...minimal, fc: 'x'.repeat(65) })).toBeNull();
    });

    it('reads an older build\'s record, which has no lake keys, and adds none', () => {
        const old = parsePresence(presence);
        expect(old).toEqual(presence);
        for (const key of ['fl', 'fc', 'fcs']) expect(old, key).not.toHaveProperty(key);
    });

    it('keeps hi, the held item, only as an id the item registry knows (doc 06 §3.12)', () => {
        expect(parsePresence({ ...minimal, hi: 'gaggle_specs' })?.hi).toBe('gaggle_specs');
        expect(parsePresence({ ...minimal, hi: '' })?.hi).toBe('');
        // Not an item this build knows: nothing held, and the heartbeat still arrives.
        expect(parsePresence({ ...minimal, hi: 'not_an_item' })?.hi).toBe('');
        expect(parsePresence({ ...minimal, hi: 7 })).toBeNull();
        expect(parsePresence({ ...minimal, hi: 'x'.repeat(65) })).toBeNull();
        // An older peer sends none at all, and its heartbeat still parses.
        expect(parsePresence(minimal)).not.toBeNull();
        expect(parsePresence(minimal)).not.toHaveProperty('hi');
    });

    it('drops fields it does not know, and never reads an identity off the wire', () => {
        const parsed = parsePresence({
            ...presence,
            peerId: 'forged',
            lastSeen: 9e15,
            isHost: 1,
        });
        expect(parsed).toEqual(presence);
        expect(parsed && 'peerId' in parsed).toBe(false);
        expect(parsed && 'lastSeen' in parsed).toBe(false);
    });
});

describe('parsePartyVoteMessage', () => {
    it('accepts arrivals, choices and host results', async () => {
        const { parsePartyVoteMessage } = await import('./parse');
        for (const option of [null, 'fight']) {
            const ballot = { kind: 'ballot', voteId: 'boss-1', option };
            expect(parsePartyVoteMessage(ballot)).toEqual(ballot);
        }
        const message = { kind: 'result', result: { voteId: 'boss-1', option: 'fight', tally: { fight: 8 }, reason: 'timeout' } };
        expect(parsePartyVoteMessage(message)).toEqual(message);
    });
    it('keeps a verdict\'s optional source and reads an ack, dropping an unknown source but not the verdict', async () => {
        const { parsePartyVoteMessage } = await import('./parse');
        const result = { voteId: 'boss-1', option: 'fight', tally: { fight: 2 }, reason: 'all-in' };
        for (const source of ['host', 'stand-in']) {
            expect(parsePartyVoteMessage({ kind: 'result', result, source })).toEqual({ kind: 'result', result, source });
        }
        expect(parsePartyVoteMessage({ kind: 'result', result, source: 'boss' })).toEqual({ kind: 'result', result });
        expect(parsePartyVoteMessage({ kind: 'ack', voteId: 'boss-1', extra: 1 })).toEqual({ kind: 'ack', voteId: 'boss-1' });
        for (const voteId of ['', 'a'.repeat(129), 3]) expect(parsePartyVoteMessage({ kind: 'ack', voteId })).toBeNull();
    });
    it('rejects malformed payloads and oversized tallies', async () => {
        const { parsePartyVoteMessage } = await import('./parse');
        for (const raw of [null, {}, { kind: 'ballot', voteId: '', option: null },
            { kind: 'ballot', voteId: 'x', option: 3 },
            { kind: 'ballot', voteId: 'x', option: 'a'.repeat(129) },
            ...[{}, { a: -1 }, { a: 1.5 }, { a: 9 }, { b: 1 },
                Object.fromEntries(Array.from({ length: 65 }, (_, i) => [String(i), 0]))]
                .map(tally => ({ kind: 'result', result: { voteId: 'x', option: 'a', tally, reason: 'timeout' } })),
            { kind: 'result', result: { voteId: 'x', option: 'a', tally: { a: 1 }, reason: 'fake' } },
        ]) expect(parsePartyVoteMessage(raw)).toBeNull();
    });
});


describe('run identity parsing', () => {
    it('keeps the starter identity and rejects malformed or oversized identities', async () => {
        const { parseRunStart } = await import('./parse');
        const base = { dungeonId: 'tiny-woods', runSeed: 42 };
        expect(parseRunStart({ ...base, runId: 'shared-instance' })?.runId).toBe('shared-instance');
        for (const runId of ['', 'x'.repeat(65), 123]) {
            expect(parseRunStart({ ...base, runId })).toBeNull();
        }
        expect(parseRunStart(base)).toEqual(base);
    });
});
