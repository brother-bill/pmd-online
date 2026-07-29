/**
 * Floor-host arbitration protocol (design doc 10 §2/§3).
 *
 * Non-hosts send INTENTS; the floor host validates them against its
 * authoritative state and broadcasts ordered EVENTS (seq-numbered).
 * Every sim — host included — applies events through the same pure
 * reducer (floor-state.ts), so identical event logs produce identical
 * states (the doc 11 sim-test invariant).
 *
 * Turn model (2026-07-15, DANGER-SCOPED round lockstep): rounds gate only
 * the ENGAGED players — anyone within DANGER_RANGE_TILES of an enemy
 * (shared-state positions), plus anyone who spent an action this round
 * (attacking engages you even from outside the radius). Engaged players
 * spend their allowance (1, or 2 with doubled travel speed) in any order;
 * when every engaged player has spent, the host emits `roundAdvanced` and
 * each client runs exactly one world tick (enemy + world phases).
 * Everyone else moves FREELY: out-of-combat steps neither spend nor wait,
 * and when nobody is engaged the world ticks after roughly one free step
 * per player so enemies keep wandering. Because "in combat" is derived
 * from shared state (never stored), combat starts and ENDS identically on
 * every screen — the moment the last in-range enemy dies, movement is
 * free again. The round timer is a generous AFK backstop only — it
 * auto-waits laggards but NEVER drops them; floor membership is
 * presence-driven (a peer leaves the round roster only when their
 * presence says hub, or they disconnected).
 *
 * Combat authority (2026-07-14): the HOST resolves every enemy attack —
 * targets, accuracy, damage roll, crit, secondary effects — and
 * broadcasts the outcome as `hits` on the `enemyActed` event. Non-host
 * clients apply those numbers verbatim (each client applies REAL damage
 * only to its own player; teammate hits render cosmetically and presence
 * re-syncs their HP). Re-rolling combat per client was the root cause of
 * split-brain HP/targets ("Ember hurt the enemy on one screen only").
 *
 * Everything here must stay JSON-serializable and free of Angular/Phaser.
 */

export interface GridPos {
    x: number;
    y: number;
}

// ─── intents (non-host → host) ───


/** Serializable move-VFX geometry (grid tiles) riding attack intents/events
 *  so observers replay the attacker's real particles — see combat-vfx.ts. */
export interface PeerVfxHit {
    particleKey?: string;
    animationType?: string;
    attacker?: GridPos;
    target?: GridPos;
}

export type FloorIntent =
    /** roomIndex: sender-computed room at `to` (0xFF corridor). spd: the
     *  sender's live actions-per-round allowance (travel speed, 1..2). */
    | { kind: 'move'; to: GridPos; roomIndex?: number; spd?: number; swap?: boolean }
    | { kind: 'attack'; direction: string; moveName: string; spd?: number; vfx?: PeerVfxHit[] }
    | { kind: 'claimItem'; at: GridPos; itemKey: string }
    | { kind: 'reviveTeammate'; targetPeerId: string }
    /** My thrown item struck a teammate — the owner applies its real effect. */
    | { kind: 'itemHitPeer'; targetPeerId: string; itemKey: string }
    /**
     * My ATTACK struck a teammate — confusion flailing into them, or a
     * room-wide `target: 'all'` move (Surf). Same owner-authority rule as
     * itemHitPeer: I resolved the numbers against my cosmetic mirror of
     * them, only their client can make the HP loss real.
     */
    | {
          kind: 'attackHitPeer';
          targetPeerId: string;
          damage: number;
          moveName?: string;
          status?: string[];
          crit?: boolean;
          eff?: number;
      }
    | { kind: 'defeatEnemy'; enemyId: string }
    /** My hit landed on an enemy — the host applies it to the authoritative copy. */
    | { kind: 'damageEnemy'; enemyId: string; damage: number }
    /** My move inflicted status/stat-stage effects on an enemy — the host
     *  (and every other client) applies them to their copy. Stat stages
     *  feed damage calc, so an unsynced Screech would split-brain damage. */
    | {
          kind: 'enemyEffect';
          enemyId: string;
          status?: string[];
          boosts?: Record<string, number>;
      }
    /** I threw an item — peers replay the flight from my tile (visual). */
    | { kind: 'throwItem'; direction: string; itemKey: string; spd?: number }
    /**
     * An item left my bag onto the floor (Trip trap, full-bag swap). Costs no
     * action — it's a consequence of one already spent. Without this the
     * stack existed on the dropper's client only: teammates saw an empty
     * tile and could never pick it up.
     */
    | { kind: 'dropItem'; at: GridPos; itemKey: string }
    | { kind: 'wait'; spd?: number };

export interface IntentEnvelope {
    from: string;
    intent: FloorIntent;
    /** Client's local time — the host's round timer references its own clock. */
    sentAt: number;
}

// ─── events (host → everyone, ordered) ───

export type FloorEventBody =
    | { kind: 'peerMoved'; peerId: string; to: GridPos; roomIndex?: number; spd?: number; free?: boolean }
    | { kind: 'peerActed'; peerId: string; direction: string; moveName: string; spd?: number; vfx?: PeerVfxHit[] }
    /** A peer passed their action (explicit wait, or timer auto-wait). */
    | { kind: 'peerWaited'; peerId: string; spd?: number }
    /** Everyone spent their allowance — run ONE world tick, start round+1. */
    | { kind: 'roundAdvanced'; round: number }
    | { kind: 'itemClaimed'; peerId: string; at: GridPos; itemKey: string }
    | { kind: 'peerRevived'; peerId: string; byPeerId: string }
    | { kind: 'peerItemApplied'; targetPeerId: string; byPeerId: string; itemKey: string }
    /** A teammate's attack hit another teammate — the TARGET's client
     *  applies the reported numbers (owner authority, see attackHitPeer). */
    | {
          kind: 'peerAttackApplied';
          targetPeerId: string;
          byPeerId: string;
          damage: number;
          moveName?: string;
          status?: string[];
          crit?: boolean;
          eff?: number;
      }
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
     * Attacks carry the attacker's authoritative tile (`at`) plus the fully
     * resolved outcome (`hits`) — puppets apply these numbers, they never
     * re-roll targeting/accuracy/damage locally.
     */
    | {
          kind: 'enemyActed';
          enemyId: string;
          action: 'move' | 'attack';
          direction: string;
          to?: GridPos;
          moveName?: string;
          /** Attacker's tile when the action resolved (drift re-anchor). */
          at?: GridPos;
          /** Host-resolved outcome, one entry per target (attacks only). */
          hits?: ReplicatedHit[];
      }
    /** Authoritative enemy HP (host-applied damage from any peer). */
    | { kind: 'enemyHpSet'; enemyId: string; hp: number }
    /** Ordered player-inflicted enemy status/stage effects — every client
     *  except the reporter applies them to its local enemy copy. */
    | {
          kind: 'enemyEffectSet';
          enemyId: string;
          byPeerId: string;
          status?: string[];
          boosts?: Record<string, number>;
      }
    /** A peer threw an item — replay the flight from their tile (visual). */
    | { kind: 'peerThrew'; peerId: string; direction: string; itemKey: string }
    /** A peer's item hit the floor — everyone else materializes it there.
     *  Clears any claim on that tile so the fresh drop is pickable. */
    | { kind: 'itemDropped'; byPeerId: string; at: GridPos; itemKey: string }
    /**
     * A move intent lost host arbitration (tile already taken, or the
     * sender was out of allowance). Shared state is untouched — the event
     * exists so the SENDER can roll back its optimistic local step to `at`
     * (the host's authoritative position for them). Everyone else ignores
     * it. Without this, the loser of a same-tile race kept its optimistic
     * position forever and drifted from every other screen.
     */
    | { kind: 'moveRejected'; peerId: string; at: GridPos; reason: 'occupied' | 'allowance' }
    | { kind: 'peerLeftFloor'; peerId: string }
    | { kind: 'hostChanged'; hostId: string }
    | { kind: 'stateHash'; hash: number };

export interface FloorEvent {
    seq: number;
    floor: number;
    body: FloorEventBody;
}

/**
 * One host-resolved hit of an enemy attack. Exactly one of targetPeerId /
 * targetEnemyId is set. Numbers are final (post-tuning); status/boosts are
 * the effects the host actually applied, so every client lands identically.
 */
export interface ReplicatedHit {
    /** Player-side target — the peer who OWNS the hit entity. */
    targetPeerId?: string;
    /** Enemy-side target (confusion friendly-fire, etc.). */
    targetEnemyId?: string;
    /** Accuracy roll failed — render the miss, apply nothing. */
    miss?: boolean;
    damage: number;
    crit?: boolean;
    /** Type effectiveness multiplier (message/sfx flavor). */
    eff?: number;
    /** Host-applied status conditions (StatusType names). */
    status?: string[];
    /** Host-applied PMD stat-stage deltas (post-clamp), by stage key. */
    boosts?: Record<string, number>;
    /** HP restored on the target (Absorb-style or self-heal moves). */
    heal?: number;
}

/**
 * Round timer (doc 10 §3): a generous AFK backstop. Expiry auto-waits
 * laggards (never drops them) so one absent player can't freeze the party
 * forever — but within the window, enemies CANNOT act until every player
 * on the floor has taken their turn.
 */
export const ROUND_TIMER_MS = 60_000;
/** Presence-sweep cadence: host checks for departed/hub peers this often. */
export const FLOOR_SWEEP_INTERVAL_MS = 3_000;
/** Sweep strikes before a hub-located peer is removed from the round roster. */
export const SWEEP_STRIKES_HUB = 4;
/** Sweep strikes before a fully disconnected peer is removed (faster). */
export const SWEEP_STRIKES_GONE = 2;
/**
 * Sweep strikes for a peer whose presence names a DIFFERENT floor. That's
 * positive evidence they're not in this fight (unlike 'in-hub', which a
 * floor transition can report transiently), so it needs only a confirmation
 * tick rather than the full hub grace window.
 */
export const SWEEP_STRIKES_OTHER_FLOOR = 2;
/**
 * How long a peer waits for the host's ordered `enemyDefeated` echo before
 * re-sending its KO report (doc 10 §4 upstream back-stop). Long enough to be
 * well clear of a normal round-trip, short enough that a dropped intent
 * self-heals within a turn or two instead of never.
 */
export const DEFEAT_REASSERT_INTERVAL_MS = 2_000;
