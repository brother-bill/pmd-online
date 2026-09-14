import { getItemDef } from '../../../config/item-registry';
import { addCombatBonus } from './entity-stats-factory';
import type { ItemDef, ItemEffect } from '../../../config/item-registry';
import { EventBus, AppEvents } from '../../../events';
import { pmdGenerations } from '../../pokemon-data';
import { applyLevelUps, xpForLevel } from '../progression';
import type { DungeonTurnStore } from './dungeon-turn.store';
import type { DungeonEntity, GridPosition, TurnEngineContext } from './entity-types';
import type { PPTracker } from './pp-tracker';
import type { StatusEngine } from './status-engine';
import { statusBeamKey } from './status-engine';
import {
    iqHealMultiplier,
    iqSurvivalist,
    iqThrowDamageMultiplier,
    iqPierceHurler,
    iqGapProber,
} from './iq-skills';
import { chance } from '../rng';
import { emitColumn, emitStatusBeam } from '../sheets/column-vfx';
import { chebyshev, DIRECTION_OFFSETS } from '../grid-util';
import { BALANCE } from '../../../config/balance.config';


/**
 * Executes item effects from the data-driven registry (design doc 06 §4).
 * One executor per ItemEffect kind; using and throwing share them —
 * a thrown Sleep Seed feeds its eat effect to the target, PMD-style.
 * Pure logic, no Phaser.
 */
/** Effect kinds a thrown item may deliver TO a teammate (no friendly fire). */
export function isSupportiveEffect(kind: string): boolean {
    return (
        kind === 'heal-hp' ||
        kind === 'cure-status' ||
        kind === 'restore-pp' ||
        kind === 'heal-belly'
    );
}

export class ItemUseHandler {
    constructor(
        private readonly store: DungeonTurnStore,
        private ppTracker?: PPTracker,
        private statusEngine?: StatusEngine,
        /** Missed throws land as floor items (doc 06 §3.6). */
        private dungeonState?: {
            getTileStateAt(x: number, y: number): { hasItem?: { pickedUp: boolean } } | undefined;
            setItemAt(x: number, y: number, itemKey: string, count?: number): void;
        },
    ) {}

    setPPTracker(tracker: PPTracker): void {
        this.ppTracker = tracker;
    }

    setStatusEngine(engine: StatusEngine): void {
        this.statusEngine = engine;
    }

    async useItem(
        itemKey: string,
        entity: DungeonEntity,
        context: TurnEngineContext,
    ): Promise<boolean> {
        if (!this.hasItem(itemKey, context)) return false;
        const def = getItemDef(itemKey);
        if (!def) {
            context.addMessage("Nothing happens...");
            return false;
        }

        const used = await this.execute(def.effect, def, entity, entity, context);
        if (used) {
            this.store.removeFromInventory(itemKey);
            // Orb flash etc. — the scene resolves and plays the particle
            if (def.particle) {
                EventBus.emit(AppEvents.PLAY_PARTICLE, { key: def.particle, mode: 'once' });
            }
        }
        return used;
    }

    /**
     * Throw at the first entity within 10 tiles of the facing line
     * (piercing throwables hit everything on the line). Doc 06 §3.2.
     */
    async throwItem(
        itemKey: string,
        entity: DungeonEntity,
        context: TurnEngineContext,
    ): Promise<boolean> {
        if (!this.hasItem(itemKey, context)) return false;
        const def = getItemDef(itemKey);
        if (!def) return false;

        const offset = DIRECTION_OFFSETS[entity.direction];
        if (!offset) return false;

        const itemName = def.name;
        // Pierce Hurler IQ forces a pierce even on non-piercing throwables.
        const pierce = (def.throwable?.pierce ?? false) || iqPierceHurler(entity);
        // Gap Prober IQ lets a thrown item fly over allies to reach a foe.
        const gapProber = iqGapProber(entity);
        const arc = def.throwable?.arc ?? false;
        // Flight distance is per-item (doc 06 §3.6): spikes carry far,
        // lobbed rocks drop short
        const range = def.throwable?.range ?? BALANCE.throwRange;
        const targets: DungeonEntity[] = [];
        let landing = { ...entity.position };
        for (let i = 1; i <= range; i++) {
            const pos = {
                x: entity.position.x + offset.x * i,
                y: entity.position.y + offset.y * i,
            };
            if (!context.isWalkable(pos)) {
                // Straight throws smack into the first wall; lobbed items
                // (arc) sail over it — they just can't land there
                if (!arc) break;
                continue;
            }
            landing = pos;
            const target = context.getEntityAt(pos);
            if (target && target.id !== entity.id) {
                // Gap Prober: sail over the thrower's own side toward the foe.
                if (gapProber && (target.isAlly || target.isPlayer)) continue;
                targets.push(target);
                if (!pierce) break;
            }
        }

        context.addMessage(`${entity.speciesName} threw the ${itemName}!`);
        // Scene plays the arc/pierce tween along the flight path (doc 06 §3.6)
        EventBus.emit(AppEvents.ITEM_THROWN, {
            itemKey,
            from: { ...entity.position },
            to: targets.length > 0 && !pierce ? { ...targets[0].position } : landing,
            pierce,
        });
        if (targets.length === 0) {
            // Nothing in the flight path: the item lands on the last open
            // tile — for a straight throw that's the tile hugging the wall
            // it smacked into (doc 06 §3.6), not thin air.
            const rest = this.dropThrownItem(itemKey, entity.position, offset, landing, context);
            context.addMessage(
                rest
                    ? `The ${itemName} fell to the ground.`
                    : 'It sailed through the air and vanished.',
            );
            this.store.removeFromInventory(itemKey);
            return true;
        }

        for (const target of targets) {
            // A remote teammate mirror is cosmetic — presence re-clamps it
            // within a tick, so local effects are lies. Supportive throws
            // instead ride an intent to the OWNER, who applies the real
            // effect (doc 10 §2 owner authority). Thrown damage at peers
            // stays out (friendly-fire policy undecided).
            if (target.isRemotePeer) {
                if (
                    def.throwable?.applyEffectOnHit &&
                    isSupportiveEffect(def.effect.kind)
                ) {
                    EventBus.emit(AppEvents.PEER_ITEM_HIT, {
                        peerEntityId: target.id,
                        itemKey,
                    });
                    context.addMessage(`The ${itemName} hit ${target.speciesName}!`);
                } else {
                    context.addMessage(
                        `The ${itemName} bounced off ${target.speciesName}...`,
                    );
                }
                continue;
            }
            if (def.throwable?.damage) {
                // Power Pitcher IQ boosts thrown-item damage.
                const dmg = Math.round(def.throwable.damage * iqThrowDamageMultiplier(entity));
                await this.dealDamage(target, dmg, entity, context);
            }
            if (def.throwable?.applyEffectOnHit) {
                await this.execute(def.effect, def, entity, target, context);
                // Item-inflicted enemy statuses ride the same replication
                // channel as move-inflicted ones (doc 10 §2.1) — otherwise
                // a non-host's sleep seed slept the enemy locally only
                if (
                    def.effect.kind === 'apply-status' &&
                    !target.isPlayer &&
                    !target.isAlly
                ) {
                    context.reportEnemyItemEffect?.(target.id, [def.effect.status]);
                }
            }
        }

        this.store.removeFromInventory(itemKey);
        return true;
    }

    /**
     * Land a missed throw on the floor: the landing tile, or — when that
     * tile already holds an item — the first free tile walking back along
     * the flight path. Returns false only when every path tile is taken
     * (the item is lost, matching classic stacking rules).
     */
    private dropThrownItem(
        itemKey: string,
        from: GridPosition,
        offset: GridPosition,
        landing: GridPosition,
        context: TurnEngineContext,
    ): boolean {
        if (!this.dungeonState) return false;
        const steps = chebyshev(landing, from);
        for (let i = steps; i >= 0; i--) {
            const pos = { x: from.x + offset.x * i, y: from.y + offset.y * i };
            // Arc items overflew walls — the backtrack must skip them
            if (i > 0 && !context.isWalkable(pos)) continue;
            const existing = this.dungeonState.getTileStateAt(pos.x, pos.y)?.hasItem;
            if (existing && !existing.pickedUp) continue;
            this.dungeonState.setItemAt(pos.x, pos.y, itemKey, 1);
            EventBus.emit(AppEvents.ITEM_DROPPED, { x: pos.x, y: pos.y, itemKey });
            return true;
        }
        return false;
    }

    // ─── effect executors (doc 06 §4) ───

    /**
     * Apply a teammate's thrown supportive item to OUR live player — the
     * receiving end of the itemHitPeer intent. The thrower already paid
     * the item; only the effect lands here.
     */
    async applyPeerThrownItem(
        itemKey: string,
        target: DungeonEntity,
        context: TurnEngineContext,
    ): Promise<boolean> {
        const def = getItemDef(itemKey);
        if (!def || !isSupportiveEffect(def.effect.kind)) return false;
        return this.execute(def.effect, def, target, target, context);
    }

    private async execute(
        effect: ItemEffect,
        def: ItemDef,
        user: DungeonEntity,
        target: DungeonEntity,
        context: TurnEngineContext,
    ): Promise<boolean> {
        const name = def.name;
        switch (effect.kind) {
            case 'heal-hp': {
                // Wise Healer IQ skill boosts healing by 15%.
                const amount = Math.round(effect.amount * iqHealMultiplier(target));
                const healed = Math.min(amount, target.stats.maxHp - target.stats.hp);
                target.stats.hp += healed;
                context.addMessage(
                    `${target.speciesName} ate the ${name}! Restored ${healed} HP.`,
                );
                return true;
            }

            case 'heal-belly': {
                this.store.restoreBelly(effect.amount);
                context.addMessage(
                    `${target.speciesName} ate the ${name}! Belly restored by ${effect.amount}.`,
                );
                // Survivalist IQ: 50% chance to shrug off Grimy Food's risk.
                // The resist roll is drawn only when the risk would have fired
                // AND the eater has the skill, so non-holders keep the stream.
                if (effect.grimyRisk && chance(BALANCE.grimyStatusChance)) {
                    if (!(iqSurvivalist(target) && chance(0.5))) {
                        const status = chance(0.5) ? 'poison' : 'sleep';
                        this.statusEngine?.apply(target, status, m => context.addMessage(m));
                    }
                }
                return true;
            }

            case 'restore-pp': {
                if (!this.ppTracker) return false;
                if (effect.amount === 'all') {
                    this.ppTracker.restoreAllPP(target.id);
                    context.addMessage(`${target.speciesName} drank the ${name}! All PP restored!`);
                    return true;
                }
                const slots = this.ppTracker.getMoveSlotsForEntity(target.id);
                const slot = slots?.find(s => s.currentPp < s.maxPp);
                if (!slot) {
                    context.addMessage('All moves have full PP!');
                    return false;
                }
                this.ppTracker.restorePP(target.id, slot.name, effect.amount);
                context.addMessage(
                    `${target.speciesName} drank the ${name}! ${slot.name}'s PP was restored.`,
                );
                return true;
            }

            case 'cure-status': {
                if (!this.statusEngine) return false;
                const present = target.statuses ?? [];
                const toCure =
                    effect.statuses === 'all'
                        ? present.map(s => s.type)
                        : effect.statuses.filter(s => present.some(p => p.type === s));
                if (toCure.length === 0) {
                    context.addMessage(`${target.speciesName} ate the ${name}. Nothing happened.`);
                    return true; // still consumed
                }
                for (const status of toCure) {
                    this.statusEngine.cure(target, status, m => context.addMessage(m));
                }
                return true;
            }

            case 'apply-status': {
                // A Stun Seed paralyses, and paralysis lands with the GBA
                // bolt on it (doc 30 §3.3, A5) — the same beam the move half
                // plays, because the status is what the bolt is about.
                if (this.statusEngine?.apply(target, effect.status, m => context.addMessage(m))) {
                    emitStatusBeam(statusBeamKey(effect.status), target.position);
                }
                return true;
            }

            case 'damage': {
                // Eaten/used blast items hit the tile in front of the user
                const offset = DIRECTION_OFFSETS[user.direction];
                const frontTarget =
                    target !== user
                        ? target
                        : offset
                          ? context.getEntityAt({
                                x: user.position.x + offset.x,
                                y: user.position.y + offset.y,
                            })
                          : undefined;
                if (!frontTarget || frontTarget.id === user.id) {
                    context.addMessage(`${user.speciesName} used the ${name}! Nothing happened.`);
                    return true;
                }
                await this.dealDamage(frontTarget, effect.amount, user, context);
                return true;
            }

            case 'warp': {
                // Enemy positions are host-authoritative: a puppet-side
                // warp of an enemy would snap back on the next reconcile
                // (a lying item) — honest no-op instead. Self/ally warps
                // are owner-authoritative and sync via presence/moves.
                const isEnemyTarget = !target.isPlayer && !target.isAlly;
                if (isEnemyTarget && context.isMpPuppet?.()) {
                    context.addMessage('Nothing happened.');
                    return true;
                }
                const moved = context.warpEntity?.(target) ?? false;
                context.addMessage(
                    moved
                        ? `${target.speciesName} was warped away!`
                        : 'Nothing happened.',
                );
                return true;
            }

            case 'permanent-stat': {
                if (effect.stat === 'maxHp') {
                    target.stats.maxHp += effect.amount;
                    target.stats.hp += effect.amount;
                } else {
                    target.stats[effect.stat] += effect.amount;
                    // The damage calc rebuilds stats from species+level and
                    // only sees flat bonuses through combatBonuses — without
                    // this, a vitamin drunk MID-RUN had no combat effect
                    // until the next dungeon entry rebuilt the entity.
                    if (effect.stat !== 'speed') {
                        addCombatBonus(target.stats, effect.stat, effect.amount);
                    }
                }
                // Scene persists the boost to the eater's roster entry so it
                // outlives the run (doc 06 §4) — enemies/wilds are ignored.
                EventBus.emit(AppEvents.ITEM_STAT_BOOST, {
                    entityId: target.id,
                    stat: effect.stat,
                    amount: effect.amount,
                });
                context.addMessage(`${target.speciesName} drank the ${name}! Its power grew!`);
                return true;
            }

            case 'level-change': {
                if (effect.delta > 0) {
                    const result = applyLevelUps(
                        target.stats,
                        target.speciesName,
                        target.stats.level + effect.delta,
                    );
                    target.stats.xp = xpForLevel(result.newLevel);
                    context.addMessage(
                        `${target.speciesName} ate the ${name}! Grew to level ${result.newLevel}!`,
                    );
                } else {
                    target.stats.level = Math.max(1, target.stats.level + effect.delta);
                    target.stats.xp = xpForLevel(target.stats.level);
                    context.addMessage(
                        `${target.speciesName} ate the ${name}... Fell to level ${target.stats.level}!`,
                    );
                }
                return true;
            }

            case 'revive':
                context.addMessage(
                    `Can't use the ${name} directly. It activates automatically when a team member faints.`,
                );
                return false;

            case 'escape':
                context.addMessage(`${user.speciesName} used the ${name}! Escaping the dungeon...`);
                // Blue column on the way out (doc 30 §3.3) — the orb's own
                // exit, told apart from the warp trap's purple and the
                // staircase's white by colour alone.
                emitColumn('escape-orb', { at: user.position });
                this.store.setEndReason('escape');
                return true;

            case 'room-effect':
                return this.executeRoomEffect(effect.effect, def, user, context);

            case 'teach-move':
                return this.teachMove(effect.move, def, target, context);

            case 'iq-gain':
                // Gummis fill the belly AND raise IQ in-dungeon (doc 16) —
                // the scene persists the type-derived gain to the eater's
                // roster entry (team-menu Feed at base does the same math).
                this.store.restoreBelly(20);
                EventBus.emit(AppEvents.ITEM_IQ_GAIN, {
                    entityId: target.id,
                    itemKey: def.id,
                });
                context.addMessage(
                    `${target.speciesName} ate the ${name}! Belly restored a little.`,
                );
                return true;

            case 'cleanse-sticky': {
                // Cleanse Orb (doc 30 §1.4). Consumed even on an empty bag —
                // the orb went off, and refunding it would let a player poll
                // "am I sticky?" for free.
                const freed = this.store.cleanseStickyItems();
                context.addMessage(`${user.speciesName} used the ${name}!`);
                context.addMessage(
                    freed > 0
                        ? `A clean light washed over the bag! ${freed} item${
                              freed === 1 ? '' : 's'
                          } came unstuck.`
                        : 'A clean light washed over the bag… nothing was stuck.',
                );
                return true;
            }

            case 'held':
                context.addMessage(`The ${name} should be given to a team member in the hub.`);
                return false;

            case 'none':
            default:
                context.addMessage(`Can't use the ${name} right now.`);
                return false;
        }
    }

    private executeRoomEffect(
        effect: 'reveal-map' | 'confuse-foes' | 'warp-foes' | 'hold-foes' | 'team-speed',
        def: ItemDef,
        user: DungeonEntity,
        context: TurnEngineContext,
    ): boolean {
        const name = def.name;
        context.addMessage(`${user.speciesName} used the ${name}!`);
        const enemies = context.getAllEnemies?.() ?? [];

        switch (effect) {
            case 'reveal-map': {
                const terrain = this.store.terrainData();
                if (terrain) {
                    const tiles: { x: number; y: number }[] = [];
                    for (let x = 0; x < terrain.length; x++) {
                        for (let y = 0; y < terrain[x].length; y++) {
                            if (terrain[x][y] !== 0) tiles.push({ x, y });
                        }
                    }
                    this.store.markExplored(tiles);
                }
                context.addMessage('The whole floor was revealed!');
                return true;
            }
            case 'confuse-foes':
                for (const enemy of enemies) {
                    this.statusEngine?.apply(enemy, 'confusion', m => context.addMessage(m));
                    context.reportEnemyItemEffect?.(enemy.id, ['confusion']);
                }
                return true;
            case 'hold-foes':
                for (const enemy of enemies) {
                    this.statusEngine?.apply(enemy, 'petrified', m => context.addMessage(m));
                    context.reportEnemyItemEffect?.(enemy.id, ['petrified']);
                }
                return true;
            case 'warp-foes':
                // Host-authoritative enemy positions (see 'warp' above)
                if (context.isMpPuppet?.()) {
                    context.addMessage('The orb flashed... but nothing moved.');
                    return true;
                }
                for (const enemy of enemies) {
                    context.warpEntity?.(enemy);
                }
                context.addMessage('The foes were scattered across the floor!');
                return true;
            case 'team-speed': {
                // "All"-Mach: the WHOLE team — user + allies (it only sped
                // up the leader before; the partner never got the boost)
                const team = [user, ...(context.getAllAllies?.() ?? [])];
                for (const member of team) {
                    if ((member.stats.travelSpeed ?? 1) < 2) {
                        member.stats.travelSpeed = 2;
                        void member.playSpeedUpAnim?.();
                    }
                }
                context.addMessage('The team sped up!');
                return true;
            }
        }
    }

    private async teachMove(
        move: string,
        def: ItemDef,
        target: DungeonEntity,
        context: TurnEngineContext,
    ): Promise<boolean> {
        if (target.moves.includes(move)) {
            context.addMessage(`${target.speciesName} already knows ${move}!`);
            return false;
        }
        const compatible = await this.canLearn(target.speciesName, move);
        if (!compatible) {
            context.addMessage(`${target.speciesName} can't learn ${move}.`);
            return false;
        }
        if (target.moves.length >= 4) {
            // Keep-4 flow (doc 03 §5)
            const forget = (await context.promptMoveReplace?.(target, move)) ?? null;
            if (!forget || !target.moves.includes(forget)) {
                context.addMessage(`${target.speciesName} kept its current moves.`);
                return false; // TM not consumed
            }
            target.moves[target.moves.indexOf(forget)] = move;
            this.ppTracker?.replaceMove(target.id, forget, move);
            context.addMessage(
                `${target.speciesName} forgot ${forget} and learned ${move} from the ${def.name}!`,
            );
            return true;
        }
        target.moves.push(move);
        this.ppTracker?.addMove(target.id, move);
        context.addMessage(`${target.speciesName} learned ${move} from the ${def.name}!`);
        return true;
    }

    // ─── helpers ───

    /**
     * A SPENDABLE pile of this item: sticky stacks are skipped, so holding
     * one stuck Oran Berry and one loose one still lets you eat the loose
     * one, and holding only the stuck one is refused by name rather than
     * with the misleading "you don't have that item" (doc 30 §1.4).
     */
    private hasItem(itemKey: string, context: TurnEngineContext): boolean {
        const inventory = this.store.inventory();
        if (inventory.some(i => i.itemKey === itemKey && i.count > 0 && !i.sticky)) return true;
        if (inventory.some(i => i.itemKey === itemKey && i.count > 0 && i.sticky)) {
            const name = getItemDef(itemKey)?.name ?? itemKey;
            context.addMessage(`The ${name} is stuck to your bag! It won't come loose.`);
            return false;
        }
        context.addMessage("You don't have that item!");
        return false;
    }

    private async dealDamage(
        target: DungeonEntity,
        damage: number,
        attacker: DungeonEntity,
        context: TurnEngineContext,
    ): Promise<void> {
        target.stats.hp -= damage;
        context.addMessage(`${target.speciesName} took ${damage} damage!`);
        EventBus.emit(AppEvents.ENTITY_DAMAGED, {
            entityId: target.id,
            damage,
            remainingHp: Math.max(0, target.stats.hp),
        });
        if (target.stats.hp <= 0) {
            target.stats.hp = 0;
            context.addMessage(`${target.speciesName} fainted!`);
            EventBus.emit(AppEvents.ENTITY_DEFEATED, {
                entityId: target.id,
                defeatedBy: attacker.id,
            });
            // Route through the full defeat pipeline so the kill awards XP,
            // triggers recruitment/Aftermath, and — crucially — REMOVES the
            // entity, which fires the boss annihilation-victory. Without this a
            // thrown-item boss kill left a 0-HP boss on the board and hung the
            // run (music never stopped, room never cleared).
            await context.defeatEntity?.(target, attacker);
        }
    }

    private async canLearn(speciesName: string, moveName: string): Promise<boolean> {
        try {
            const gen = pmdGenerations.get(9);
            const learnset = await gen.learnsets.get(speciesName);
            if (!learnset?.learnset) return false;
            const moveId = moveName.toLowerCase().replace(/[^a-z0-9]/g, '');
            return moveId in learnset.learnset;
        } catch {
            return false;
        }
    }
}
