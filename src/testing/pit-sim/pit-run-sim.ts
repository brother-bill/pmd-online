/**
 * The Pit of 104 Trials on the opening sim's fight loop (`OpeningRunSim`: the
 * shipped combat parts, no `TurnEngine`; its header says what is modeled).
 * What a Pit run changes is replaced floor by floor: the segment's dungeon,
 * its spawn bands (`pitFloorInBand`), the level ramp (`pitEnemyLevel`), the
 * EXP (`BALANCE.pitExp`, catch-up included) and a trial every
 * `PIT_BOSS_INTERVAL` floors, with the guardian kit a trial's boss has.
 *
 * It answers one question: how deep does the same team get on the same seed
 * with rest floors (doc 97) and without them. Every floor starts its own dice
 * off the run seed and the floor number, so the two runs of a pair meet the
 * same foes on every floor they both fight on.
 *
 * The player picks moves: the best four at the gate (the Pit's move picker)
 * and a better attack whenever a level-up offers one. `careless` turns both
 * off, for the player a relearner has the most to offer.
 *
 * With `miniBoss` it answers the same question for the mini bosses (doc 103):
 * the same run, with and without one on every tenth floor. In its arena (the
 * shipped floor) nothing else is met and nothing lies on the ground, and the
 * team rests before the stairs, as long as the floor's clock lets it: the most
 * an arena gives. `floor: 'ordinary'` is the floor it was first designed on.
 *
 * With `bagLimits` and `restockEvery` it answers it for the bag limits and the
 * restock (doc 104): a bag slot holds each item's limit, a find opens another
 * slot while one of the last rank's is free, and on a restock floor the bag is
 * filled back up to what the team set out with, from a storage that never runs
 * out. The sim's bag holds only what its fights use, so its slots hardly fill.
 *
 * A Max Elixir in the bag is drunk on arrival by whoever has under a fifth of
 * their PP, which the opening sim's short dungeons never needed.
 *
 * Belly is not modeled, as in the opening sim, and neither is the 500 Poké a
 * relearned move costs. Both would hold a team back at a rest floor, so the
 * rest-floor rows are the most those floors can give.
 */
import { mulberry32 } from '@singularity/pmd-contracts';
import { bagLimitFor } from '../../app/shared/config/bag-limits.config';
import { BALANCE, getEnemyBpCap, getMonsterHouseChance } from '../../app/shared/config/balance.config';
import { bossAttackKit, type SpawnEntry } from '../../app/shared/config/dungeon-registry';
import {
    PIT_ENTRY_LEVEL,
    PIT_SEGMENT_FLOORS,
    isPitBossFloor,
    isPitMiniBossFloor,
    isPitRestFloor,
    isPitRestockFloor,
    pitBossLevel,
    pitDungeonLevel,
    pitEnemyLevel,
    pitFloorInBand,
    pitFoeScale,
    pitMiniBossLevel,
    pitSegmentFloor,
    pitSegmentSlot,
    type PitMiniBossRule,
    type PitRestRule,
    type PitSegmentSlot,
} from '../../app/shared/config/pit-config';
import { RANK_TIERS } from '../../app/shared/config/rank.config';
import { DUNGEON_SPAWN_TABLES } from '../../app/features/dungeon/config/dungeon-spawn-tables.generated';
import { relearnableMoves } from '../../app/features/dungeon/lib/progression/move-learn';
import { tutorMovePower } from '../../app/features/dungeon/lib/progression/pit-tutor';
import { pitMiniBossItems, pitMiniBossSpecies } from '../../app/features/dungeon/lib/pit-mini-boss';
import { abilityFloorEntryStages, abilityFormeAt, resolveFloorWeatherSetter, type FormeAbilityMoment } from '../../app/features/dungeon/lib/turn-system/ability-engine';
import { heldBonuses } from '../../app/features/dungeon/lib/turn-system/held-item-gate';
import { applyFoeStrength, createEntityStats, getBossMoveset, getDefaultMoveset, reformStats } from '../../app/features/dungeon/lib/turn-system/entity-stats-factory';
import type { DungeonEntity, FoeStrength } from '../../app/features/dungeon/lib/turn-system/entity-types';
import { bossHpMultiplier } from '../../app/features/multiplayer/lib/run-entrants';
import { getPMDMove, megaFormeByName, megaOffer } from '../../app/shared/lib/pokemon-data';
import { floorSeedFrom, mixSeed } from '../../app/shared/lib/util/rng';
import { experienceCatchUp } from '../../app/shared/lib/xp-engine/xp-engine';
import { NATURAL_REGEN, naturalRegenPerTurn, type NaturalRegenRule } from '../../app/features/dungeon/lib/turn-system/natural-regen';
import { makeBody, OpeningRunSim, type SimPlayer, type Team } from '../opening-sim/opening-run-sim';
import { TODAY, bossFit, wildFit, type PitOrder, type PitOrderOptions } from './pit-order';

/** What a team does on a rest floor. */
export type RestFloorUse =
    /** Crosses the room to the stairs. */
    | 'cross'
    /** Waits until everyone standing is at full HP. */
    | 'heal'
    /** Waits, then the leader buys the one best move on sale. */
    | 'heal-and-one-move'
    /** Waits, then every member buys every better attack on sale. */
    | 'heal-and-relearn';

/** What the keeper will sell one player's team, for the rows that try a limit out. */
export interface PitSimSales {
    /** Moves at one rest floor. */
    perFloor: number;
    /** Moves in the whole run. */
    perRun: number;
    /** The strongest attack on sale (`tutorMovePower`: every strike of a use). */
    maxPower: number;
    /** The first rest floor the counter is open on: 1 is the run's first. */
    fromRest: number;
}

/** The mini bosses of doc 103, as shipped or a what-if. */
export interface PitSimMiniBoss {
    rule: PitMiniBossRule;
    hpMultiplier: number;
    hpPerExtraMember: number;
    /** Draws from its item pool for each one beaten (`pitMiniBossItems`). */
    items: number;
    /** `arena`: a floor of its own, where the team rests after the fight; `arena-crossed`: it does not; `ordinary`: a floor like any other, with it by the stairs. */
    floor: 'arena' | 'arena-crossed' | 'ordinary';
}

export interface PitSimOptions {
    seed: number;
    players: readonly Omit<SimPlayer, 'level'>[];
    /** Null: the Pit without rest floors. */
    rest: { rule: PitRestRule; use: RestFloorUse; sales?: PitSimSales } | null;
    /** Null or absent: the Pit without mini bosses. */
    miniBoss?: PitSimMiniBoss | null;
    /** A bag slot holds `bagLimitFor` copies, whatever `BALANCE.bagLimits.enabled` says. Absent: the bag takes every find. */
    bagLimits?: boolean;
    /** A restock on the first rest floor after every this many floors (`isPitRestockFloor`). Absent: none. */
    restockEvery?: number;
    /** What a restock fills each item up to, in place of what the team set out with. */
    restockTo?: Readonly<Record<string, number>>;
    /** Never picks a move: enters with the default kit and turns down every move past the fourth. */
    careless?: boolean;
    /** The run stops, unbeaten, past this floor. */
    lastFloor: number;
    /** Another order of the dungeons, and how its foes are brought to the floor (doc 106). Absent: today's Pit. */
    order?: PitOrderOptions;
    /**
     * What a dungeon brings besides its Pokémon: its weather (rolled as the
     * scene rolls it, its chip while the team walks, its part in every strike)
     * and the floor's Monster House, always walked into, once. Absent: neither.
     */
    surroundings?: boolean;
    /**
     * What the first leader holds and is while it leads (doc 109 §6): the forme
     * its numbers are the dex's of, its Mega or Primal suffix, and its held
     * item, whose flat bonus and forme bonus both count. Every fight of the
     * run then stands under the sky the abilities on the floor bring, so a
     * plain Groudon has its sun too, and the leader's ability raises the stat
     * it raises on arriving (Intrepid Sword, Dauntless Shield). Absent: the
     * leader as it is, and no sky.
     */
    leaderForm?: { readonly species?: string; readonly mega?: string; readonly heldItem?: string };
    /**
     * The first leader's ability changes its forme as the engine has it
     * (`abilityFormeAt`, `reformStats`): read at the end of each turn of a
     * fight and as a floor begins (doc 114: Power Construct, with its switch
     * on). Absent: it stays in its own forme.
     */
    abilityForme?: boolean;
    /** The first leader takes its Mega on the first turn of a fight the menu offers it (`megaOffer`), and the turn is spent. */
    megaWhenOffered?: boolean;
    /**
     * What a level adds to a leader that is Mega from the start is its own
     * species' growth, as the game has it today for every Mega but Zygarde's
     * (`applyLevelUpsWithSummary`). Absent: the Mega's numbers at every level.
     */
    growsAsOwn?: boolean;
    /** The player weighs a move by the stat behind it too, when it picks one and when it learns one. Absent: by its power alone. */
    weighsStats?: boolean;
    /** As `SimOptions.sleepPercent`: a what-if for the sleeping wild Pokémon. */
    sleepPercent?: (dungeonLevel: number) => number;
    /** A what-if for how the team heals as it walks. Absent is the Pit's own flat rate. */
    regen?: NaturalRegenRule;
}

export interface PitSimRun {
    /** The floor the run ended on (`lastFloor` + 1 when nothing ended it). */
    reached: number;
    restFloors: number;
    /** Turns waited on rest floors: at `BALANCE.bellyDrainPerTurnThousandths`, the belly they cost. */
    turnsRested: number;
    /** Moves bought on rest floors. */
    bought: number;
    restocks: number;
    /** The leader's level when the run ended. */
    level: number;
    /** Mini bosses met, and whether the run ended on one. */
    miniBosses: number;
    fellToMiniBoss: boolean;
    /** Monster Houses walked into (`surroundings`), and whether the run ended in one. */
    houses: number;
    fellToHouse: boolean;
    /** Leader faints, wild Pokémon met and how many of them were asleep (`SimRun`). */
    faints: number;
    met: number;
    metAsleep: number;
    /** Floors the leader's ability changed its forme on (`abilityForme`). */
    changedOn: number;
    /** The floor the leader took its Mega on (`megaWhenOffered`), or 0 when it never did. */
    megaOn: number;
}

/** The share of its PP a member drinks a Max Elixir under. */
const DRINK_AT = 0.2;
/** No mini bosses at all, whatever `BALANCE.pitMiniBoss.enabled` says. */
const NO_MINI_BOSSES: PitMiniBossRule = { ...BALANCE.pitMiniBoss, enabled: false };
/** The slots of the biggest bag, which the strong teams have. */
const BAG_SLOTS = Math.max(...RANK_TIERS.map(tier => tier.bagSlots));
/** Steps from a rest floor's entrance to its stairs. */
const CROSSING = BALANCE.pitRest.roomWidth - 3;
/** Turns a team can wait in an arena before the wind: the Pit's clock, less a fight and the walk to the stairs. */
const ARENA_REST = BALANCE.pitFloorTurnLimit - 50;
/** A stream of its own for the Monster House `surroundings` adds. */
const HOUSE_SALT = 0x40a5e;
/** Turns the team walks on after a Monster House. */
const WALK_AFTER_HOUSE = 30;

export class PitRunSim extends OpeningRunSim {
    private restFloors = 0;
    private turnsRested = 0;
    private bought = 0;
    private restocks = 0;
    private miniBosses = 0;
    private fellToMiniBoss = false;
    private houses = 0;
    private fellToHouse = false;
    private measuring = false;
    private changedOn = 0;
    private megaOn = 0;
    private readonly expFit = new WeakMap<DungeonEntity, number>();

    constructor(private readonly pit: PitSimOptions) {
        super({
            dungeonId: (pit.order?.order ?? TODAY)(1).id,
            seed: pit.seed,
            players: pit.players.map(player => ({ ...player, level: PIT_ENTRY_LEVEL })),
            sleepPercent: pit.sleepPercent,
            regen: pit.regen ?? NATURAL_REGEN,
        });
    }

    async descend(): Promise<PitSimRun> {
        await this.buildTeams();
        this.dress();
        if (!this.pit.careless) for (const member of this.teamBodies()) await this.relearn(member);
        let reached = this.pit.lastFloor + 1;
        for (let floor = 1; floor <= this.pit.lastFloor; floor++) {
            this.enter(floor);
            this.arriveOnFloor();
            this.changeForme('floorEntry');
            this.raiseOnArrival();
            this.drinkElixirs();
            if (this.pit.rest && isPitRestFloor(this.pit.seed, floor, this.pit.rest.rule, this.mini)) {
                await this.restFloor(this.pit.rest.use);
                const every = this.pit.restockEvery;
                if (every && isPitRestockFloor(this.pit.seed, floor, every, this.pit.rest.rule, this.mini)) this.restock();
                continue;
            }
            const arena = this.inArena(floor);
            // Nothing lies in the arena
            if (!arena) this.rollLoot();
            const survived = isPitBossFloor(floor)
                ? this.encounter(await this.bossGroup())
                : (arena || (await this.fightFloor(floor))) && (await this.pastMiniBoss(floor));
            if (!survived) {
                reached = floor;
                break;
            }
        }
        const { endLevels, leaderFaints, met, metAsleep } = this.finish();
        return {
            reached, restFloors: this.restFloors, turnsRested: this.turnsRested, bought: this.bought, restocks: this.restocks,
            level: endLevels[0] ?? 0, miniBosses: this.miniBosses, fellToMiniBoss: this.fellToMiniBoss, houses: this.houses, fellToHouse: this.fellToHouse, faints: leaderFaints, met, metAsleep, changedOn: this.changedOn, megaOn: this.megaOn,
        };
    }

    private get order(): PitOrder {
        return this.pit.order?.order ?? TODAY;
    }

    private enter(floor: number): void {
        this.floor = floor;
        this.def = this.order(floor);
        this.dl = pitDungeonLevel(floor);
        this.stream = mulberry32(floorSeedFrom(this.pit.seed, floor));
        this.rollWeather(this.pit.seed, floor, this.pit.surroundings === true && !isPitBossFloor(floor));
    }

    protected override weather(): string | null {
        if (this.pit.leaderForm) {
            const setter = resolveFloorWeatherSetter(this.living());
            if (setter) return setter === 'clear' ? null : setter === 'sun' ? 'sunny' : setter;
        }
        return this.sky;
    }

    /** The leader's own ability changing its forme, through the engine's rules. */
    private changeForme(moment: FormeAbilityMoment): void {
        const leader = this.teams[0]?.leader;
        const change = this.pit.abilityForme && leader ? abilityFormeAt(leader, moment) : null;
        if (!leader || !change) return;
        leader.stats = reformStats(leader.stats, leader.formeSpecies ?? leader.speciesName, change.forme);
        leader.formeSpecies = change.forme === leader.speciesName ? undefined : change.forme;
        if (leader.formeSpecies) this.changedOn++;
    }

    /** Intrepid Sword and Dauntless Shield, as `applyFloorEntryAbilities` has them. */
    private raiseOnArrival(): void {
        const leader = this.teams[0]?.leader;
        if (!this.pit.leaderForm || !leader) return;
        for (const { stages } of abilityFloorEntryStages(leader)) {
            for (const [stat, change] of Object.entries(stages) as ['atk' | 'def', number][]) {
                leader.stats.statStages[stat] += change * BALANCE.pmdStagesPerMainlineStage;
            }
        }
    }

    protected override turnEnded(): void {
        this.changeForme('turnEnd');
    }

    /** The Mega Evolve action, as the scene makes it (`megaEvolveLeader`). */
    protected override changesItself(leader: DungeonEntity): boolean {
        if (!this.pit.megaWhenOffered || leader !== this.teams[0]?.leader) return false;
        const forme = megaOffer(leader);
        if (!forme) return false;
        leader.stats = reformStats(leader.stats, leader.formeSpecies ?? leader.speciesName, forme.megaSpecies);
        leader.megaForme = forme.forme;
        leader.formeSpecies = undefined;
        this.megaOn = this.floor;
        return true;
    }

    protected override statBehind(entity: DungeonEntity, category: string): number {
        return this.pit.weighsStats ? (category === 'Physical' ? entity.stats.atk : entity.stats.spAtk) : 1;
    }

    /** How good an attack is in this body's hands, before a target's types. */
    private worth(member: DungeonEntity, move: string): number {
        return attackValue(member, move) * this.statBehind(member, categoryOf(move));
    }

    /** Put the leader in `leaderForm`: its item in its hands, its stats at its level in the forme. */
    private dress(): void {
        const form = this.pit.leaderForm;
        const leader = this.teams[0]?.leader;
        if (!form || !leader) return;
        // Desolate Land and Primordial Sea read everyone on the floor
        Object.assign(this.context, { getFloorBodies: () => this.living() });
        leader.heldItem = form.heldItem ?? null;
        if (form.mega) leader.megaForme = form.mega;
        else if (form.species) leader.formeSpecies = form.species;
        leader.stats = { ...this.statsAt(leader, leader.stats.level), xp: leader.stats.xp };
    }

    protected override statsAt(member: DungeonEntity, level: number): DungeonEntity['stats'] {
        const form = this.pit.leaderForm;
        if (!form || member !== this.teams[0]?.leader) return super.statsAt(member, level);
        const mega = member.megaForme ? megaFormeByName(member.speciesName, member.megaForme)?.megaSpecies : undefined;
        const stats = createEntityStats(form.species ?? mega ?? member.formeSpecies ?? member.speciesName, level);
        if (this.pit.growsAsOwn && form.species) {
            const own = (at: number) => createEntityStats(member.speciesName, at);
            const [atStart, ownAtStart, ownNow] = [createEntityStats(form.species, PIT_ENTRY_LEVEL), own(PIT_ENTRY_LEVEL), own(level)];
            for (const key of ['maxHp', 'atk', 'def', 'spAtk', 'spDef', 'speed'] as const) stats[key] = atStart[key] + ownNow[key] - ownAtStart[key];
            stats.hp = stats.maxHp;
        }
        const held = heldBonuses({ heldItem: member.heldItem, stats });
        for (const key of ['atk', 'def', 'spAtk', 'spDef'] as const) stats[key] += held?.[key] ?? 0;
        return stats;
    }

    /** The floor, and its Monster House when it has one. */
    protected override async fightFloor(floor: number): Promise<boolean> {
        if (!(await super.fightFloor(floor))) return false;
        if (!this.pit.surroundings) return true;
        const draw = mulberry32(mixSeed(floorSeedFrom(this.pit.seed, floor), HOUSE_SALT));
        if (draw() * 100 >= getMonsterHouseChance(this.dl)) return true;
        this.houses++;
        const wave = (await this.floorGroups(floor, BALANCE.monsterHouseWaveSize)).flat();
        this.fellToHouse = !this.encounter(wave);
        this.walk(WALK_AFTER_HOUSE);
        return !this.fellToHouse;
    }

    /** How a floor's wild Pokémon are brought to the floor's strength. */
    private fitOn(floor: number): FoeStrength {
        const { order } = this.pit;
        return order ? wildFit(order, floor, this.poolOn(floor)) : { stats: 1, exp: 1 };
    }

    protected override fitWild(enemy: DungeonEntity, floor: number): void {
        const fit = this.fitOn(floor);
        applyFoeStrength(enemy.stats, fit);
        this.expFit.set(enemy, fit.exp);
    }

    /**
     * How hard one fight of `floor` is on this team at `level`: the share of
     * its HP the team loses in it from full, over `fights` of them, and 1 more
     * for each Reviver Seed it uses; and how often the leader falls for good. The fight is with one wild Pokémon, a
     * Monster House of them or the guardian.
     */
    async toll(floor: number, level: number, fights: number, on: 'wild' | 'house' | 'boss' = 'wild'): Promise<{ lost: number; fell: number }> {
        let lost = 0;
        let fell = 0;
        // No level-up in a measured fight: it would read as HP won back
        this.measuring = true;
        for (let i = 0; i < fights; i++) {
            this.teams.length = 0;
            for (const player of this.options.players) (player as { level: number }).level = level;
            await this.buildTeams();
            this.enter(floor);
            this.stream = mulberry32(mixSeed(floorSeedFrom(this.pit.seed, floor), i));
            const bodies = this.teamBodies();
            const full = bodies.reduce((sum, e) => sum + e.stats.maxHp, 0);
            const wild = on === 'boss' ? await this.bossGroup() : (await this.floorGroups(floor, on === 'house' ? BALANCE.monsterHouseWaveSize : 1)).flat();
            if (!this.encounter(wild)) fell++;
            lost += 1 - bodies.reduce((sum, e) => sum + Math.max(0, e.stats.hp), 0) / full + this.result.seedsUsed;
            this.result.seedsUsed = 0;
        }
        this.measuring = false;
        return { lost: lost / fights, fell: fell / fights };
    }

    private get mini(): PitMiniBossRule {
        return this.pit.miniBoss?.rule ?? NO_MINI_BOSSES;
    }

    private inArena(floor: number): boolean {
        const what = this.pit.miniBoss;
        return !!what && what.floor !== 'ordinary' && isPitMiniBossFloor(floor, what.rule);
    }

    /**
     * The mini boss, on its own floor or by the stairs of an ordinary one after
     * its foes and the walk and rest `fightFloor` ends on: nobody leaves
     * without beating it. Its items go in the bag, where the ones the sim uses
     * (berries, elixirs) are used.
     */
    private async pastMiniBoss(floor: number): Promise<boolean> {
        const what = this.pit.miniBoss;
        if (!what || !isPitMiniBossFloor(floor, what.rule)) return true;
        const species = pitMiniBossSpecies(this.pit.seed, floor, this.poolOn(floor).map(entry => entry.species));
        if (!species) return true;
        const level = pitMiniBossLevel(floor);
        const boss = await makeBody(`boss-pit-mini-${floor}`, species, level, 'wild', false);
        boss.moves = await getDefaultMoveset(species, level);
        boss.isBoss = true;
        // It is one of the floor's wild Pokémon, so it is brought to the floor as they are
        this.fitWild(boss, floor);
        const extraMembers = this.teamBodies().length - 1;
        boss.stats.maxHp = Math.round(boss.stats.maxHp * (what.hpMultiplier + what.hpPerExtraMember * extraMembers));
        boss.stats.hp = boss.stats.maxHp;
        this.miniBosses++;
        if (!this.encounter([boss])) {
            this.fellToMiniBoss = true;
            return false;
        }
        for (const { itemId, qty } of pitMiniBossItems({ runSeed: this.pit.seed, coatSalt: 0 }, floor, this.dl, what.items)) {
            this.pickUp(this.teams[0]!, itemId, qty);
        }
        if (what.floor === 'arena') this.walk(Math.min(ARENA_REST, this.turnsToFull()));
        return true;
    }

    protected override pickUp(team: Team, item: string, qty: number): void {
        const depth = (id: string) => bagLimitFor(id) ?? 1;
        const slots = Object.entries(team.bag).reduce((sum, [id, count]) => sum + Math.ceil(count / depth(id)), 0);
        const held = team.bag[item] ?? 0;
        const room = Math.max(0, BAG_SLOTS - slots) * depth(item) + Math.ceil(held / depth(item)) * depth(item) - held;
        super.pickUp(team, item, this.pit.bagLimits ? Math.min(qty, room) : qty);
    }

    /** Every item the team set out with, back up to as many as it set out with, or to `restockTo`. */
    private restock(): void {
        this.restocks++;
        for (const [i, { bag }] of this.teams.entries()) {
            for (const [item, packed] of Object.entries({ ...this.pit.players[i]!.bag, ...this.pit.restockTo })) bag[item] = Math.max(bag[item] ?? 0, packed);
        }
    }

    private drinkElixirs(): void {
        const bag = this.teams[0]!.bag;
        for (const member of this.teamBodies()) {
            const slots = this.pp.getMoveSlotsForEntity(member.id) ?? [];
            const left = slots.reduce((sum, slot) => sum + slot.currentPp, 0);
            const full = slots.reduce((sum, slot) => sum + slot.maxPp, 0);
            if (left >= full * DRINK_AT || !(bag['max_elixir']! > 0)) continue;
            bag['max_elixir']!--;
            this.pp.restoreAllPP(member.id);
        }
    }

    /** Turns until everyone standing is at full HP. */
    private turnsToFull(): number {
        return Math.max(0, ...this.teamBodies().map(({ stats: { hp, maxHp } }) => Math.ceil((maxHp - hp) / naturalRegenPerTurn(this.regenRule(), { maxHp }) - 1e-9)));
    }

    private async restFloor(use: RestFloorUse): Promise<void> {
        this.restFloors++;
        this.walk(CROSSING);
        if (use === 'cross') return;
        const turns = this.turnsToFull();
        this.walk(turns);
        this.turnsRested += turns;
        if (use === 'heal') return;
        const sales = this.pit.rest?.sales;
        if (sales && this.restFloors < sales.fromRest) return;
        const leader = this.teams[0]!.leader;
        let left = Math.min(use === 'heal-and-one-move' ? 1 : Infinity, sales?.perFloor ?? Infinity, (sales?.perRun ?? Infinity) - this.bought);
        // The leader first: with a limit, theirs is the move that matters most
        for (const member of use === 'heal-and-one-move' ? [leader] : [leader, ...this.teamBodies().filter(e => e !== leader)]) {
            if (left <= 0 || member.stats.hp <= 0) continue;
            const got = await this.relearn(member, left, sales?.maxPower);
            this.bought += got;
            left -= got;
        }
    }

    /** The best attacks this member could know at its level, each in place of a weaker one, `limit` at most. How many it took. */
    private async relearn(member: DungeonEntity, limit = Infinity, maxPower = Infinity): Promise<number> {
        const stock = (await relearnableMoves(member.speciesName, member.stats.level))
            .filter(move => !member.moves.includes(move) && tutorMovePower(move) <= maxPower)
            .sort((a, b) => this.worth(member, b) - this.worth(member, a));
        let bought = 0;
        for (const move of stock) if (bought >= limit || !this.take(member, move)) return bought; else bought++;
        return bought;
    }

    /** Learn `move` if it beats an attack this member has, or fills a free slot. */
    private take(member: DungeonEntity, move: string): boolean {
        const value = this.worth(member, move);
        if (value <= 0 || member.moves.includes(move)) return false;
        if (member.moves.length < 4) {
            member.moves.push(move);
            this.pp.addMove(member.id, move);
            return true;
        }
        const weakest = member.moves.reduce((a, b) => (this.worth(member, b) < this.worth(member, a) ? b : a));
        if (value <= this.worth(member, weakest)) return false;
        member.moves[member.moves.indexOf(weakest)] = move;
        this.pp.replaceMove(member.id, weakest, move);
        return true;
    }

    protected override learnMoves(member: DungeonEntity, level: number): void {
        if (this.pit.careless) return super.learnMoves(member, level);
        // The newest moves of the level's own kit are what the level-up offers
        void getDefaultMoveset(member.speciesName, level).then(moves => {
            for (const move of moves) this.take(member, move);
        });
    }

    protected override levelOn(floor: number): number {
        return pitEnemyLevel(floor);
    }

    /** A floor stocked twice over is met twice over. */
    protected override metOn(floor: number): number {
        const scale = this.pit.rest ? pitFoeScale(this.pit.seed, floor, this.pit.rest.rule, this.mini) : 1;
        return Math.round(super.metOn(floor) * scale);
    }

    protected override poolOn(floor: number): SpawnEntry[] {
        const slot = this.pit.rest ? this.slotOn(floor, this.pit.rest.rule) : undefined;
        return (DUNGEON_SPAWN_TABLES[this.def.id] ?? []).filter(e => pitFloorInBand(floor, e.floors, this.def.floors, slot));
    }

    private slotOn(floor: number, rest: PitRestRule): PitSegmentSlot {
        if (this.pit.miniBoss?.floor !== 'ordinary') return pitSegmentSlot(this.pit.seed, floor, rest, this.mini);
        // On an ordinary floor a mini boss's has its own share of the bands
        const at = pitSegmentFloor(floor);
        const floors = Array.from({ length: PIT_SEGMENT_FLOORS }, (_, i) => floor - at + 1 + i);
        const fighting = floors.filter(f => !isPitRestFloor(this.pit.seed, f, rest, this.mini) && !isPitBossFloor(f));
        return { at: Math.max(1, fighting.filter(f => f <= floor).length), of: fighting.length };
    }

    protected override entryLevel(_entry: SpawnEntry, _floor: number, floorLevel: number): number {
        return floorLevel;
    }

    protected override expShare(defeated: DungeonEntity, member: DungeonEntity): number {
        if (this.measuring) return 0;
        const { scale, catchUp } = BALANCE.pitExp;
        return scale * (this.expFit.get(defeated) ?? 1) * experienceCatchUp(defeated.stats.level, member.stats.level, catchUp);
    }

    /** A trial's bosses, as `boss-floor.ts` builds them in the Pit. */
    protected override async bossGroup(): Promise<DungeonEntity[]> {
        const { species, count = 1 } = this.def.boss;
        const level = pitBossLevel(this.floor);
        const isSwarm = count > 1;
        const scale = bossHpMultiplier({ extraMembers: this.teamBodies().length - 1, isSwarm, isRaid: false });
        const moves = bossAttackKit(this.def.boss, species, { pit: true }) ?? (isSwarm
            ? await getDefaultMoveset(species, level)
            : await getBossMoveset(species, level, 9, Math.max(BALANCE.bossMoveBpCap, getEnemyBpCap(this.dl))));
        const out: DungeonEntity[] = [];
        for (let i = 0; i < count; i++) {
            const boss = await makeBody(`boss-${this.floor}-${i}`, species, level, 'wild', false);
            boss.moves = [...moves];
            boss.isBoss = true;
            if (this.pit.order) applyFoeStrength(boss.stats, bossFit(this.pit.order, this.def, this.floor));
            boss.stats.maxHp = Math.round(boss.stats.maxHp * scale);
            boss.stats.hp = boss.stats.maxHp;
            out.push(boss);
        }
        return out;
    }
}

function categoryOf(name: string): string {
    try {
        return getPMDMove(name).category;
    } catch {
        return 'Status';
    }
}

/** How good an attack is in this body's hands, before a target's types. A move that deals no damage is worth nothing here. */
function attackValue(member: DungeonEntity, name: string): number {
    try {
        const move = getPMDMove(name);
        if (move.category === 'Status' || !(move.basePower > 0)) return 0;
        const stab = member.stats.types.includes(move.type) ? 1.5 : 1;
        return move.basePower * stab * (move.accuracy > 0 ? move.accuracy / 100 : 1);
    } catch {
        return 0;
    }
}
