import { hashString } from '@singularity/pmd-contracts';
import type { Direction8 } from '../../../../shared/types/grid';
import { DIRECTION_OFFSETS } from '../../../../shared/lib/grid/grid-util';
import { chance, mixSeed, withSeededRng } from '../../../../shared/lib/util/rng';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { PeerSelfEffect, ReplicatedHit, ResolvedStrike } from '../../../multiplayer/lib/protocol';
import { chainForMove, linkAccuracyScale } from '../progression/move-links';
import { abilityDoubleStrikeName, abilityNamed, abilityStrikesAgainScale } from './ability-engine';
import { CombatResolver, type CombatResult } from './combat-resolver';
import { strikeSfxFromResults, vfxHitsFromResults } from './combat-vfx';
import { rollConfusedDirection } from './confusion-roll';
import { isEnemy } from './entity-queries';
import type { EntityAction, EntityStats, TurnEngineContext } from './entity-types';
import { iqExtraStrikeChance } from './iq-skills';
import { strikesOnCast } from './move-support';
import { logLine, type LogLine } from '../../../../shared/lib/log-line/log-line';
import { reformMirror, type RemotePeerEntity } from './remote-peer-entity';
import { battleFormeSpecies, getMoveMechanics } from '../../../../shared/lib/pokemon-data';
import { replicatedHitsFromResults } from './replicated-hits';
import { StatusEngine } from './status-engine';
import type { HostThrowResolution, ItemUseHandler } from './item-use-handler';
import type { ItemResolution } from '../../../multiplayer/lib/item-resolution';
import { who } from './log-ref';

/** The slice of a `strike` intent the resolver reads (doc 55 §4.2). */
export interface PartyStrikeIntent {
    /** Absent = the regular attack. */
    moveName?: string;
    direction: string;
    /**
     * The moves of the linked chain its owner paid for: the only later links
     * cast. Absent (an older game, a move that heads no chain) = every link.
     */
    paidMoves?: readonly string[];
}

/** Which action this is: the floor it happened on, and its sender's `seq`. */
export interface PartyStrikeSeed {
    floorSeed: number;
    seq: number;
}

export interface PartyStrikeOptions {
    /** The host's own peer id, so a hit on the host's leader names it. */
    localPeerId?: string;
    /**
     * Told of every swing as it resolves: the move it cast (undefined for
     * the regular attack) and the swing as it goes on the wire. A linked
     * chain's swing names its own link, so a watcher can tell which move
     * did what (`foeHurtBy`). It only watches: the resolution is the same
     * with it or without it. A Destiny Bond's share is not in it yet: that
     * is not damage or a KO of the move's own.
     */
    onSwing?: (moveName: string | undefined, strike: ResolvedStrike) => void;
}

/**
 * The moves whose own swing took HP off a foe, once each, in cast order
 * (doc 87 §3.4, §6): `strikeResolved.foeHurtBy`, what the attacker earns its
 * own move rank points from. Pass `watch` as `PartyStrikeOptions.onSwing`
 * and read `moves` once the strike resolved. A hit on an enemy-side body
 * counts; a miss, a heal, a hit on a teammate or an escort, and the regular
 * attack (Extra Striker's swing among them) do not.
 */
export function foeHurtByWatcher(): {
    watch: NonNullable<PartyStrikeOptions['onSwing']>;
    readonly moves: string[];
} {
    const moves: string[] = [];
    return {
        moves,
        watch: (moveName, strike) => {
            if (!moveName || moves.includes(moveName)) return;
            if (strike.hits.some(hit => hit.targetEnemyId !== undefined && !hit.miss && hit.damage > 0)) {
                moves.push(moveName);
            }
        },
    };
}

/**
 * Everything one teammate's action did, as the floor host resolved it — what
 * ticket 6 puts on `strikeResolved` (+ `enemyDefeated` per KO).
 */
export interface PartyStrikeResolution {
    /** The direction the action actually went: a confused swing's is a roll. */
    direction: Direction8;
    /** Confusion redirected (or, with Nontraitor boxed in, held) the swing. */
    confused: boolean;
    /** One entry per swing: a multi-hit's every hit, a chain's every move. */
    strikes: ResolvedStrike[];
    /** What the action did to the attacker's own body; its owner applies it. */
    self: PeerSelfEffect;
    /** Every line the resolution logged, in order. Nothing reached the host's log. */
    log: LogLine[];
    /** Enemies this action knocked out, in the order they fell. */
    defeats: string[];
    /** The `defeats` that nobody earned: felled by a Destiny Bond's share. Absent when none were. */
    uncredited?: string[];
    /** PP the owner still owes past its own cast (Pressure, No-Charger). */
    extraPp: { moveName: string; amount: number }[];
    /**
     * Volt Switch traded the attacker's tile with this teammate player's (the
     * host's own peer id when it was the host's leader). Nobody moved here:
     * `FloorHost.resolvedStrike` orders both steps behind the strike.
     */
    swapWith?: string;
}

/**
 * The action's private stream seed (doc 55 §4.3): the floor, the sender, and
 * its per-floor `seq`. A re-sent intent, or a successor host re-resolving
 * one, lands on the same numbers.
 */
export function partyStrikeSeed(floorSeed: number, peerId: string, seq: number): number {
    return mixSeed(floorSeed, hashString(peerId) ^ seq);
}

/**
 * The floor host resolves a teammate's strike (doc 55 §4.3, the owner's rule:
 * the host resolves every roll on a shared target). Fold the strike's
 * `CombatSheet` onto `mirror` first (`applyCombatSheet`) and stand it on its
 * ordered tile; this then runs the action through the host's own engine.
 *
 * Every draw comes from a sub-stream (`partyStrikeSeed`), so the host's
 * `gameplayRng` — enemy AI, and everything solo play draws — never moves.
 * The confusion roll, the multi-hit count, accuracy, crits, damage variance,
 * secondaries and Extra Striker are all on it.
 *
 * Nothing is drawn or printed on the host's screen while it runs: the
 * resolver's EventBus emits go to `captureCombatEvent` and are dropped (the
 * outcome carries what they said), and every log line — the resolver's and
 * the host's own status/wake hooks' — lands in `log`. The engine's side
 * effects on its copies are real: enemy HP, statuses and stages, the mirror's
 * body. `resolve()` is synchronous, so the scoped stream cannot leak.
 *
 * What the owner decides before it sends is not re-decided here: PP, a seal,
 * Taunt, Encore's rewrite and whether its body could act at all. A strike
 * naming the move the mirror is charging is its release.
 */
export function resolvePartyStrike(
    ctx: TurnEngineContext,
    mirror: RemotePeerEntity,
    intent: PartyStrikeIntent,
    seed: PartyStrikeSeed,
    options: PartyStrikeOptions = {},
): PartyStrikeResolution {
    return withSeededRng(partyStrikeSeed(seed.floorSeed, mirror.peerId, seed.seq), () =>
        resolveOnStream(ctx, mirror, intent, options),
    );
}

function resolveOnStream(
    ctx: TurnEngineContext,
    mirror: RemotePeerEntity,
    intent: PartyStrikeIntent,
    options: PartyStrikeOptions,
): PartyStrikeResolution {
    const log: LogLine[] = [];
    const selfStatus: string[] = [];
    const extraPp: PartyStrikeResolution['extraPp'] = [];
    const stagesBefore = { ...mirror.stats.statStages };
    const speedBefore = mirror.stats.travelSpeed ?? 1;
    const stocksBefore = mirror.stats.stockpile ?? 0;
    const failedBefore = mirror.stats.lastMoveFailed === true;
    const statusesBefore = (mirror.statuses ?? []).map(status => status.type);
    const grudgeBefore = mirror.stats.grudge === true;
    const sealedBefore = mirror.stats.sealedMoves ?? [];
    const formeBefore = mirror.formeSpecies;
    const abilityBefore = mirror.stats.abilityOverride;
    // Belly Drum's and Teleport's halves are the owner's (its Belly, its
    // tile): recorded here, applied by `applyOwnStrikeSelf`.
    let bellyAfter: number | undefined;
    let warp = false;
    // Volt Switch's partner: both tiles are their owners', ordered by the host.
    let swapWith: string | undefined;
    // A stage RAISE landed on the mirror (doc 83 §3.11), as the host's engine
    // noted it: what `self.statsRose` tells the owner. `boosts` alone cannot,
    // since a Psych Up copy or a Spectral Thief steal moves stages up too.
    let statsRose = false;
    const hp = watchHp(mirror.stats);
    // Where each target's lines end in `log`, for its hit's `logTo` (doc 55 §4.2).
    const logEnds = new Map<CombatResult, number>();
    // What a Destiny Bond dealt to enemies during the swing now resolving.
    let bondShares: { enemyId: string; damage: number; felled: boolean }[] = [];
    const uncredited: string[] = [];

    const context = capturingContext(ctx, host => ({
        addMessage: (key, params) => log.push(typeof key === 'string' ? logLine(key, params) : key),
        endTargetHit: (index, target, result) => {
            logEnds.set(result, log.length);
            host.endTargetHit?.(index, target, result);
        },
        // Dropped on purpose: the hit's number, the faint and the flash are
        // all in the outcome, and the timeline plays them (doc 55 §4.5).
        captureCombatEvent: () => undefined,
        // …except a Destiny Bond's share, which no result names (`swing`).
        noteBondShare: (body, damage) => {
            if (isEnemy(body) && !body.isRemotePeer) bondShares.push({ enemyId: body.id, damage, felled: body.stats.hp <= 0 });
        },
        applyStatusToEntity: (target, status, source, data, options) => {
            const applied = host.applyStatusToEntity?.(target, status, source, data, options) ?? false;
            if (applied && target === mirror) selfStatus.push(status);
            return applied;
        },
        payBelly: (entity, keep) => {
            if (entity !== mirror) return host.payBelly?.(entity, keep) ?? 'none';
            if (mirror.belly === undefined) return 'none';
            if (mirror.belly <= keep) return 'short';
            bellyAfter = keep;
            return 'paid';
        },
        warpEntity: entity => {
            if (entity !== mirror) return host.warpEntity?.(entity) ?? false;
            warp = true;
            return true;
        },
        swapTeammates: (user, mate) => {
            if (user !== mirror) return host.swapTeammates?.(user, mate) ?? false;
            const partner = mate.isRemotePeer
                ? (mate as RemotePeerEntity).peerId
                : mate.isPlayer ? options.localPeerId : undefined;
            // One trade an action: a second swing would only trade back.
            if (partner === undefined || swapWith !== undefined) return false;
            swapWith = partner;
            return true;
        },
        // A teammate's Relic Song is HOST-RECORDED, not owner-applied: only
        // this resolution knows the move was really used (a confused hold
        // never casts it, a user felled by its own move stays as it fell,
        // a weather repeat switches it twice), so the mirror is re-formed
        // here, at once, as the attacker's own engine re-forms its body:
        // the rest of the chain and the next enemy hit meet the new forme.
        // The result rides `self.forme`, and the owner re-forms its own
        // body from it (`applyOwnStrikeSelf`) and tells the party (the
        // `formeChange` cue). Nothing is logged here: that line is the
        // owner's. Our own bodies pass through.
        changeForme: (body, formeSpecies) =>
            body === mirror ? reformMirror(mirror, formeSpecies) : (host.changeForme?.(body, formeSpecies) ?? false),
        // Mummy, Lingering Aroma, Wandering Spirit (#6486, part 17): the
        // mirror whose strike this is may change, as the attacker's own
        // engine would change its body, so the rest of the chain meets the
        // new ability; it rides `self.ability` back to its owner. The line
        // is the strike log's, on every screen. Any other mirror is its
        // owner's alone, and the door refuses it.
        changeAbilities: (changes, resolving) => host.changeAbilities?.(changes, resolving ?? mirror) ?? false,
        // Noted on our engine as ever (the mirror's record is ours); the
        // owner hears of a raise on the mirror through `self.statsRose`.
        noteStatsRose: entity => {
            if (entity === mirror) statsRose = true;
            host.noteStatsRose?.(entity);
        },
        // The owner's PP tracker, not ours: report it, spend nothing here.
        spendExtraPp: (entity, moveName, amount) => {
            if (entity === mirror) extraPp.push({ moveName, amount });
            else host.spendExtraPp?.(entity, moveName, amount);
        },
    }));

    const strikes: ResolvedStrike[] = [];
    const lookup = {
        entityById: (id: string) => context.getEntitiesById?.(id),
        localPeerId: options.localPeerId,
    };
    const swing = (action: EntityAction): void => {
        for (const resolve of CombatResolver.strikes(mirror, action, context)) {
            bondShares = [];
            const results = resolve();
            const sfx = strikeSfxFromResults(results);
            const strike: ResolvedStrike = {
                vfx: vfxHitsFromResults(results),
                ...(Object.keys(sfx).length > 0 ? { sfx } : {}),
                // A result on the attacker itself (Swords Dance, Rest) is
                // `self`'s to report, once: its owner applies `self`, and the
                // same boost as a hit naming its own peer id would land twice.
                hits: replicatedHitsFromResults(results, lookup, true, logEnds).filter(
                    hit => hit.targetPeerId !== mirror.peerId,
                ),
            };
            strikes.push(strike);
            options.onSwing?.(action.moveName, strike);
            // An enemy sharing a Destiny Bond may never have been hit, so its
            // damage and its faint go out as a hit of their own, behind the
            // swing's: its HP, its number and its `enemyDefeated` need one.
            for (const { enemyId, damage, felled } of bondShares) {
                strike.hits.push(bondShareHit(enemyId, damage, felled, lookup.entityById(enemyId)?.stats.hp));
                if (felled) uncredited.push(enemyId);
            }
        }
    };

    let direction = toDirection(intent.direction, mirror.direction);
    let confused = false;
    // Nontraitor IQ boxed in by teammates: the turn is spent going nowhere.
    let hold = false;
    try {
        const charging = mirror.stats.charging;
        mirror.stats.charging = undefined;
        // A release fires what was charged, where it was aimed (the turn
        // engine's `chargedRelease`): no confusion roll, no chain.
        const release = !!intent.moveName && charging?.moveName === intent.moveName;
        if (release) {
            context.addMessage('dungeon.log.combat.unleashed', {
                name: who(mirror),
                move: intent.moveName!,
            });
        } else {
            const flail = rollConfusedDirection(mirror, 'attack', {
                confusionRoll: entity => new StatusEngine().confusionRoll(entity),
                getEntityAt: pos => context.getEntityAt(pos),
                addMessage: context.addMessage,
            });
            // The leader's rule (`playerConfusionRedirect`): a flail that
            // lands on the intended direction is no flail at all.
            if (flail === 'hold') {
                confused = true;
                hold = true;
            } else if (flail !== null && flail !== direction) {
                direction = flail;
                confused = true;
            }
        }

        if (!hold) {
            mirror.direction = direction;
            const action: EntityAction = {
                type: 'attack',
                moveName: intent.moveName,
                direction,
                ...(release ? { chargedRelease: true } : {}),
                ...(confused ? { confused: true } : {}),
            };
            castChain(mirror, action, intent.paidMoves, context, swing);
            extraSwing(mirror, action, context, swing);
        }
        // Moxie and its kin (#6486, part 9): a KO this action made is the
        // mirror's, so its rise is applied here, on the strike's stream and
        // under this capture, where `self` measures it for the owner and
        // `log` keeps its line. The faint handler never sees a party
        // member's KO (the ordered `enemyDefeated` removes it). A foe a
        // Destiny Bond took down is no KO of its, as in solo.
        for (const enemyId of knockouts(strikes)) {
            if (uncredited.includes(enemyId)) continue;
            const defeated = context.getEntitiesById?.(enemyId);
            if (defeated) context.creditKnockout?.(mirror, defeated);
        }
    } finally {
        hp.restore();
    }

    const self: PeerSelfEffect = {};
    if (hp.damage > 0) self.damage = hp.damage;
    if (hp.heal > 0) self.heal = hp.heal;
    if (selfStatus.length > 0) self.status = selfStatus;
    const boosts = stageDeltas(stagesBefore, mirror.stats, speedBefore);
    if (Object.keys(boosts).length > 0) self.boosts = boosts;
    if (statsRose) self.statsRose = true;
    const stocks = mirror.stats.stockpile ?? 0;
    if (stocks !== stocksBefore) self.stockpile = stocks;
    const failed = mirror.stats.lastMoveFailed === true;
    if (failed !== failedBefore) self.lastMoveFailed = failed;
    const statusesAfter = new Set((mirror.statuses ?? []).map(status => status.type));
    const cured = statusesBefore.filter(type => !statusesAfter.has(type));
    if (cured.length > 0) self.cured = cured;
    if (bellyAfter !== undefined) self.belly = bellyAfter;
    // The flag is the owner's to keep (its body falls on its own board), so
    // the mirror is put back: a stale one here would fail the next Grudge.
    if (mirror.stats.grudge === true && !grudgeBefore) {
        self.grudge = true;
        mirror.stats.grudge = undefined;
    }
    // A teammate's bag item sealed the attacker's move (doc 88 §8 EX-6b). The
    // mirror keeps it, so a second seal here picks another move.
    const sealed = (mirror.stats.sealedMoves ?? []).filter(move => !sealedBefore.includes(move));
    if (sealed.length > 0) self.sealed = sealed;
    if (warp) self.warp = true;
    // The forme the strike left the attacker in, when it changed (see
    // `changeForme` above): the base species' own name for a way back.
    if (mirror.formeSpecies !== formeBefore) {
        self.forme = mirror.formeSpecies ?? battleFormeSpecies(mirror.speciesName) ?? mirror.speciesName;
    }
    // The ability an ability swap left the attacker holding for the floor
    // (see `changeAbilities` above). A swap never hands a body back its own.
    const abilityAfter = mirror.stats.abilityOverride;
    if (abilityAfter && abilityAfter !== abilityBefore) self.ability = abilityAfter;

    const defeats = knockouts(strikes);
    return {
        direction,
        confused,
        strikes,
        self,
        log,
        defeats,
        extraPp,
        ...(uncredited.length > 0 ? { uncredited } : {}),
        ...(swapWith !== undefined ? { swapWith } : {}),
    };
}

/** A Destiny Bond's share on an enemy, as the wire carries any other hit on it. */
function bondShareHit(enemyId: string, damage: number, felled: boolean, hp = 0): ReplicatedHit {
    return {
        targetEnemyId: enemyId,
        miss: false,
        damage,
        crit: false,
        hpAfter: Math.max(0, hp),
        ...(felled ? { fainted: true } : {}),
    };
}

/** The enemies an action's swings knocked out, in the order they fell. */
function knockouts(strikes: readonly ResolvedStrike[]): string[] {
    return strikes.flatMap(strike =>
        strike.hits.filter(hit => hit.fainted && hit.targetEnemyId).map(hit => hit.targetEnemyId!),
    );
}

/**
 * The cast, or the linked chain it heads (doc 30 §1.6), exactly as the
 * leader's `executeLinkedChain` fires it: one swing per move, every move
 * taxed, stopping only when the attacker goes down.
 *
 * Which later links had PP is the owner's word (`paid`), never the sheet's
 * `pp`, which is what was left after paying. It only takes links out of the
 * chain the sheet spells: it adds none and reorders nothing.
 */
function castChain(
    mirror: RemotePeerEntity,
    action: EntityAction,
    paid: readonly string[] | undefined,
    context: TurnEngineContext,
    swing: (action: EntityAction) => void,
): void {
    const linked =
        action.moveName && !action.chargedRelease && BALANCE.linkedMovesEnabled
            ? chainForMove(mirror.moves, mirror.moveLinks, action.moveName)
            : [];
    const chain = paid ? linked.filter((move, step) => step === 0 || paid.includes(move)) : linked;
    if (chain.length <= 1) {
        swing(action);
        return;
    }
    const scale = linkAccuracyScale(chain.length);
    context.addMessage('dungeon.log.move.linked-chain', {
        name: who(mirror),
        chain: chain.join(' → '),
    });
    for (const moveName of chain) {
        if (mirror.stats.hp <= 0) break;
        swing({ ...action, moveName, accuracyScale: scale });
    }
}

/**
 * The leader's second swing in one turn (`TurnEngine.executeExtraSwing`,
 * #5821), in the same order and with the same single gated draw.
 *
 * Extra/Quick Striker repeat the regular attack only, as in Explorers of
 * Sky. Chlorophyll / Swift Swim repeat the cast as part of the same use, so
 * the owner pays one PP for both strikes (Discord 2026-12-09, owner
 * 2026-12-10) and the host repeats whatever the sheet's PP says: the owner
 * already turned away a cast it had no PP for before the strike was sent.
 * Parental Bond's smaller second strike (#6486, part 14) comes where theirs
 * would, as on the owner's game.
 */
function extraSwing(
    mirror: RemotePeerEntity,
    action: EntityAction,
    context: TurnEngineContext,
    swing: (action: EntityAction) => void,
): void {
    if (mirror.stats.hp <= 0 || !isDamaging(action)) return;
    const moveName = action.moveName;
    if (!moveName) {
        const strikeChance = iqExtraStrikeChance(mirror);
        if (strikeChance > 0 && chance(strikeChance)) {
            context.addMessage('dungeon.log.iq.extra-strike', { name: who(mirror) });
            swing(action);
            return;
        }
    }
    const doubleStrike = abilityDoubleStrikeName(mirror, context.getWeather?.(), context.getFloorConditions?.());
    if (doubleStrike !== undefined) {
        context.addMessage('dungeon.log.ability.strike-again', {
            name: who(mirror),
            ability: doubleStrike,
        });
        swing(action);
        return;
    }
    // Parental Bond (#6486, part 14): `TurnEngine.executeExtraSwing`'s second,
    // smaller strike. The factor is never sent, so the host lays it here.
    const scale = moveName ? abilityStrikesAgainScale(mirror, !getMoveMechanics(moveName).hits) : 0;
    if (scale <= 0) return;
    context.addMessage('dungeon.log.ability.strike-again', {
        name: who(mirror),
        ability: abilityNamed(mirror, 'moveStrikesAgain'),
    });
    swing({ ...action, damageScale: (action.damageScale ?? 1) * scale });
}

/** The regular attack and every non-Status move (`TurnEngine.isDamagingAttack`). */
function isDamaging(action: EntityAction): boolean {
    if (!action.moveName) return true;
    return strikesOnCast(action.moveName);
}

function toDirection(value: string, fallback: Direction8): Direction8 {
    return value in DIRECTION_OFFSETS ? (value as Direction8) : fallback;
}

/**
 * The attacker's own stage changes (a self boost, Practice Swinger, a drop
 * it paid for) as the deltas its owner applies, and a travel-speed change as
 * the one-level step `applyStatStageDeltas` reads under `speed`.
 */
function stageDeltas(
    before: EntityStats['statStages'],
    stats: EntityStats,
    speedBefore: number,
): Record<string, number> {
    const deltas: Record<string, number> = {};
    const after = stats.statStages as unknown as Record<string, number>;
    for (const [key, stage] of Object.entries(before as unknown as Record<string, number>)) {
        if (after[key] !== stage) deltas[key] = after[key] - stage;
    }
    const speed = stats.travelSpeed ?? 1;
    if (speed !== speedBefore) deltas['speed'] = speed > speedBefore ? 1 : -1;
    return deltas;
}

/**
 * Every change to the attacker's HP while the action resolves, split into
 * what it lost and what it gained. Recoil, Liquid Ooze, Rough Skin, a
 * Curse's price, an Explosion and a drain each write `stats.hp` in their own
 * place (and only some of them emit), so the one place they all meet is the
 * field itself. `restore` puts a plain data property back.
 */
function watchHp(stats: EntityStats): { damage: number; heal: number; restore(): void } {
    let value = stats.hp;
    const watch = {
        damage: 0,
        heal: 0,
        restore(): void {
            Object.defineProperty(stats, 'hp', {
                value,
                writable: true,
                enumerable: true,
                configurable: true,
            });
        },
    };
    Object.defineProperty(stats, 'hp', {
        get: () => value,
        set: (next: number) => {
            if (next < value) watch.damage += value - next;
            else watch.heal += next - value;
            value = next;
        },
        enumerable: true,
        configurable: true,
    });
    return watch;
}

/**
 * The host's context, seen through a Proxy that swaps in `overrides` and
 * runs every one of the host's own methods with `this` = the proxy.
 *
 * The second half is the point. The host's hooks log through their own
 * `this.addMessage` (a status landing, a sleeper waking), so overriding the
 * context's `addMessage` alone would miss every line they print and print it
 * on the host's log instead. Bound to the proxy, those calls find the
 * override. Writes still reach the real engine: a proxy with no `set` trap
 * forwards them.
 *
 * `overrides` receives `host`, the same context without the overrides, for
 * the hooks that wrap rather than replace (a status still lands for real).
 *
 * The owner uses it too, to take a host-resolved hit on its leader without
 * printing the lines the event's log already carries
 * (`TurnEngine.applyPeerAttackOnSelf`).
 */
export function capturingContext(
    ctx: TurnEngineContext,
    overrides: (host: TurnEngineContext) => Partial<TurnEngineContext>,
): TurnEngineContext {
    const table: Partial<TurnEngineContext> = {};
    const proxy = new Proxy(ctx, {
        get(target, prop, receiver) {
            if (Object.prototype.hasOwnProperty.call(table, prop)) {
                return table[prop as keyof TurnEngineContext];
            }
            const value: unknown = Reflect.get(target, prop, receiver);
            return typeof value === 'function'
                ? (value as (...args: unknown[]) => unknown).bind(receiver)
                : value;
        },
    });
    const host = new Proxy(ctx, {
        get(target, prop) {
            const value: unknown = Reflect.get(target, prop, proxy);
            return typeof value === 'function'
                ? (value as (...args: unknown[]) => unknown).bind(proxy)
                : value;
        },
    });
    Object.assign(table, overrides(host));
    return proxy;
}

/** Item rolls use the same isolated per-action stream as a strike. */
export function resolvePartyItem(
    handler: ItemUseHandler,
    ctx: TurnEngineContext,
    mirror: RemotePeerEntity,
    itemKey: string,
    seed: PartyStrikeSeed,
    resolve = true,
): ItemResolution {
    return withSeededRng(partyStrikeSeed(seed.floorSeed, mirror.peerId, seed.seq), () =>
        handler.resolveHostUse(itemKey, mirror, ctx, resolve),
    );
}

/** A thrown item as the floor host resolved it, with the lines it printed. */
export interface PartyThrowResolution extends HostThrowResolution {
    log: LogLine[];
}

/**
 * FLOOR HOST: a thrown item (doc 55 ticket 8), on the action's private
 * stream like a strike, through the host's engine seen the way a strike
 * sees it: every line into the outcome's log, the resolver's own draws
 * dropped, and a warped enemy NOT announced as a step of its own — the
 * displacement rides the throw's hit, so it lands with the throw on every
 * screen instead of ahead of its flight. Stand the mirror on its ordered tile
 * facing the way it threw, with its sheet folded on, before calling.
 */
export function resolvePartyThrow(
    handler: ItemUseHandler,
    ctx: TurnEngineContext,
    mirror: RemotePeerEntity,
    itemKey: string,
    seed: PartyStrikeSeed,
): PartyThrowResolution {
    const log: LogLine[] = [];
    const context = capturingContext(ctx, () => ({
        addMessage: (key, params) => log.push(typeof key === 'string' ? logLine(key, params) : key),
        captureCombatEvent: () => undefined,
        // `TurnEngine.warpEntity` announces a warped enemy through this hook.
        ...({ onEnemyActed: undefined } as Partial<TurnEngineContext>),
    }));
    const resolution = withSeededRng(partyStrikeSeed(seed.floorSeed, mirror.peerId, seed.seq), () =>
        handler.resolveHostThrow(itemKey, mirror, context),
    );
    return { ...resolution, log };
}
