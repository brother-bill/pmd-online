/**
 * Floor-host arbitration protocol (design doc 10 §2/§3).
 *
 * Non-hosts send INTENTS; the floor host validates them against its
 * authoritative state and broadcasts ordered EVENTS (seq-numbered).
 * Every sim — host included — applies events through the same pure
 * reducer (floor-state.ts), so identical event logs produce identical
 * states (the doc 11 sim-test invariant).
 *
 * Turn model (2026-07-14, round lockstep): every player spends their
 * action allowance (1, or 2 with doubled travel speed) each ROUND, in any
 * order and in parallel. When everyone has spent — or the round timer
 * expires and laggards are auto-waited — the host emits `roundAdvanced`
 * and each client runs exactly one world tick (enemy + world phases).
 * This replaced the locked-room rotation AND free-roam per-step world
 * ticks: nobody acts twice while a teammate is owed a turn, and enemies
 * act once per round no matter how many players stepped.
 *
 * Everything here must stay JSON-serializable and free of Angular/Phaser.
 */

export interface GridPos {
    x: number;
    y: number;
}

// ─── intents (non-host → host) ───

export type FloorIntent =
    /** roomIndex: sender-computed room at `to` (0xFF corridor). spd: the
     *  sender's live actions-per-round allowance (travel speed, 1..2). */
    | { kind: 'move'; to: GridPos; roomIndex?: number; spd?: number }
    | { kind: 'attack'; direction: string; moveName: string; spd?: number }
    | { kind: 'claimItem'; at: GridPos; itemKey: string }
    | { kind: 'reviveTeammate'; targetPeerId: string }
    | { kind: 'defeatEnemy'; enemyId: string }
    /** My hit landed on an enemy — the host applies it to the authoritative copy. */
    | { kind: 'damageEnemy'; enemyId: string; damage: number }
    /** I threw an item — peers replay the flight from my tile (visual). */
    | { kind: 'throwItem'; direction: string; itemKey: string; spd?: number }
    | { kind: 'wait'; spd?: number };

export interface IntentEnvelope {
    from: string;
    intent: FloorIntent;
    /** Client's local time — the host's round timer references its own clock. */
    sentAt: number;
}

// ─── events (host → everyone, ordered) ───

export type FloorEventBody =
    | { kind: 'peerMoved'; peerId: string; to: GridPos; roomIndex?: number; spd?: number }
    | { kind: 'peerActed'; peerId: string; direction: string; moveName: string; spd?: number }
    /** A peer passed their action (explicit wait, or timer auto-wait). */
    | { kind: 'peerWaited'; peerId: string; spd?: number }
    /** Everyone spent their allowance — run ONE world tick, start round+1. */
    | { kind: 'roundAdvanced'; round: number }
    | { kind: 'itemClaimed'; peerId: string; at: GridPos; itemKey: string }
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

/** Round timer (doc 10 §3): expiry auto-waits laggards and advances. */
export const ROUND_TIMER_MS = 10_000;
/** Consecutive timed-out rounds before the host drops a peer from the floor. */
export const MAX_MISSED_TURNS = 3;
