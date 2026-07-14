/**
 * Floor-host arbitration protocol (design doc 10 §2/§3).
 *
 * Non-hosts send INTENTS; the floor host validates them against its
 * authoritative state and broadcasts ordered EVENTS (seq-numbered).
 * Every sim — host included — applies events through the same pure
 * reducer (floor-state.ts), so identical event logs produce identical
 * states (the doc 11 sim-test invariant).
 *
 * Everything here must stay JSON-serializable and free of Angular/Phaser.
 */

export interface GridPos {
    x: number;
    y: number;
}

// ─── intents (non-host → host) ───

export type FloorIntent =
    /** roomIndex: sender-computed room at `to` (0xFF corridor) — keeps the
     *  shared peer roomIndex live so locked-room rotation can gate actors. */
    | { kind: 'move'; to: GridPos; roomIndex?: number }
    | { kind: 'attack'; direction: string; moveName: string }
    | { kind: 'claimItem'; at: GridPos; itemKey: string }
    | { kind: 'enterRoom'; roomIndex: number }
    | { kind: 'leaveRoom'; roomIndex: number }
    | { kind: 'reviveTeammate'; targetPeerId: string }
    | { kind: 'defeatEnemy'; enemyId: string }
    /** My hit landed on an enemy — the host applies it to the authoritative copy. */
    | { kind: 'damageEnemy'; enemyId: string; damage: number }
    /** I threw an item — peers replay the flight from my tile (visual). */
    | { kind: 'throwItem'; direction: string; itemKey: string }
    | { kind: 'wait' };

export interface IntentEnvelope {
    from: string;
    intent: FloorIntent;
    /** Client's local time — the host's turn timer references its own clock. */
    sentAt: number;
}

// ─── events (host → everyone, ordered) ───

export type FloorEventBody =
    | { kind: 'peerMoved'; peerId: string; to: GridPos; roomIndex?: number }
    | { kind: 'peerActed'; peerId: string; direction: string; moveName: string }
    | { kind: 'itemClaimed'; peerId: string; at: GridPos; itemKey: string }
    | { kind: 'combatStarted'; roomIndex: number; order: string[] }
    | { kind: 'combatTurnAdvanced'; roomIndex: number; nextActor: string }
    | { kind: 'peerJoinedRotation'; roomIndex: number; peerId: string }
    | { kind: 'peerLeftRotation'; roomIndex: number; peerId: string }
    | { kind: 'combatEnded'; roomIndex: number }
    | { kind: 'peerRevived'; peerId: string; byPeerId: string }
    | { kind: 'enemyDefeated'; enemyId: string; byPeerId: string }
    | {
          kind: 'enemyReinforced';
          enemyId: string;
          species: string;
          level: number;
          at: GridPos;
          shiny?: boolean;
      }
    /**
     * Host-authoritative enemy turn (doc 10 §2 upgrade): the host's sim is
     * the only one running enemy AI; every enemy move/attack is replayed on
     * non-host clients so positions, facing, and moves used stay identical.
     */
    | {
          kind: 'enemyActed';
          enemyId: string;
          action: 'move' | 'attack';
          direction: string;
          to?: GridPos;
          moveName?: string;
      }
    /** Authoritative enemy HP (host-applied damage from any peer). */
    | { kind: 'enemyHpSet'; enemyId: string; hp: number }
    /** A peer threw an item — replay the flight from their tile (visual). */
    | { kind: 'peerThrew'; peerId: string; direction: string; itemKey: string }
    | { kind: 'peerLeftFloor'; peerId: string }
    | { kind: 'hostChanged'; hostId: string }
    | { kind: 'stateHash'; hash: number };

export interface FloorEvent {
    seq: number;
    floor: number;
    body: FloorEventBody;
}

/** Soft turn timer in locked rooms (doc 10 §3): auto-wait on expiry. */
export const TURN_TIMER_MS = 15_000;
/** Missed turns before the host drops a peer from a rotation (doc 10 §4). */
export const MAX_MISSED_TURNS = 2;
/** Turns a dropped peer's entity persists for rejoin before despawn (doc 10 §4). */
export const DROPPED_PEER_GRACE_TURNS = 10;
