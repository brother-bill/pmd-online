import type { MoveCategory } from '@pkmn/data';
import type { StatusType } from '../../types/status';
import type { MoveDamageRule } from './pmd-move-power';
import type { MoveMechanicsOverride } from './move-rules/mechanics-types';
import type {
    PMDMoveRange,
    PMDMoveTarget,
    PMDAnimationType,
    PMDBeamShape,
    PMDVfxAnchor,
} from './pmd-types';

/**
 * PMD-specific move override data — THIS GAME'S tuning knob, applied on top
 * of the canonical wiki ranges (pmd-canon-ranges.ts) and the classifier
 * (pmd-move-adapter.ts classifyMove). Resolution: override → the owner's
 * chosen ranges (pmd-chosen-ranges.ts) → canon → classifier.
 *
 * Keep entries minimal: particleKey and balance numbers mostly. Only set
 * range/target/cutsCorners here when we DELIBERATELY deviate from mainline
 * PMD canon — every such deviation gets a comment saying why.
 */
export interface PMDMoveOverride {
    range?: PMDMoveRange;
    target?: PMDMoveTarget;
    cutsCorners?: boolean;
    isTypeless?: boolean;
    animationType?: PMDAnimationType;
    particleKey?: string;
    /** `beam/manifest.json` key drawn under the particle (doc 30 §3.3). */
    beamKey?: string;
    /** Beam drawn in place of the type BURST when `particleKey` has no sheet. */
    beamFallbackKey?: string;
    /** `column` = a strike from above rather than a cast along the line. */
    beamShape?: PMDBeamShape;
    /** Where the particle plays, where `inferVfxAnchor`'s rule is wrong for this move. */
    vfxAnchor?: PMDVfxAnchor;
    damageRule?: MoveDamageRule;
    pmdPower?: number; // override basePower for PMD balance
    /** The EoS category, where the dex's mainline one is a different move. */
    pmdCategory?: MoveCategory;
    pmdAccuracy?: number; // override accuracy for PMD (0 = sure hit)
    pmdPp?: number; // override PP for PMD
    /** This game's description, over the table in pmd-move-descriptions.ts and @pkmn's shortDesc. */
    pmdDescription?: string;
    /**
     * The dungeon's chance, in percent, for a dex secondary that lays this
     * status, in place of the dex's mainline `chance`. Keyed by the status
     * the secondary lays (`mapDexStatus` of its `status` or
     * `volatileStatus`), so one move's effects can differ: Fire Fang's
     * burn and its cringe are two rows. The override layer of every effect
     * chance in the move mechanics profile (`move-rules/move-rule.ts`,
     * `resolveEffectChance`), above the EoS table of the effect's rule file.
     */
    pmdEffectChance?: Partial<Record<StatusType, number>>;
    /**
     * This game's pins on the move mechanics profile's other fields (hit
     * count, recoil, drain, stages, self-KO, charge, recharge), the override
     * layer of `getMoveMechanics` (doc 83 §4.7). Growth's +1 Attack and
     * Sp. Atk is one.
     */
    mechanics?: MoveMechanicsOverride;
}

/**
 * The subset of override fields populated by the generated EoS import
 * (pmd-move-data.generated.ts). It's the base layer beneath the hand-authored
 * PMD_MOVE_OVERRIDES — a hand override for the same move always wins.
 */
export type PMDMoveData = Pick<PMDMoveOverride, 'pmdPp' | 'pmdAccuracy'>;

/**
 * Known PMD move overrides: the hand-written rows. Keys are lowercased move
 * IDs (@pkmn/data format). Explorers of Sky's cringe chances are not rows
 * here: an EoS fact is the layer UNDER an override (doc 83 §2), so they are
 * the EoS table of `move-rules/flinch.ts`.
 */
export const PMD_MOVE_OVERRIDES: Record<string, PMDMoveOverride> = {
    // Variable/fixed moves must opt into a rule. EoS values: each move's
    // Bulbapedia "Pokémon Mystery Dungeon series" table; see also docs/faq/movelist.txt.
    // The multiplier tiers are EoS's (`PMD_VARIABLE_DAMAGE`), but the POWER
    // they multiply is on @smogon/calc's scale (doc 83 §6(a)): EoS's power
    // bars (Flail 2, Wring Out 1, Low Kick 7) are added to Attack in EoS's
    // own formula, and fed to this one as base power they dealt 1 to 3
    // damage where Tackle dealt 11 to 15. Each power is the main series' own
    // at the point where EoS's multiplier is ×1.
    grassknot: { pmdPower: 80, damageRule: 'target-weight' }, // main series 50-99.9 kg; EoS ×1 is 50-60 kg
    flail: { pmdPower: 40, damageRule: 'user-hp' }, // main series at half HP, where EoS starts raising it
    reversal: { pmdPower: 40, damageRule: 'user-hp' }, // as Flail
    gyroball: { pmdPower: 26, damageRule: 'half-speed' }, // main series at equal Speed: ⌊25 × 1⌋ + 1
    crushgrip: { pmdPower: 120, damageRule: 'target-hp' }, // main series at full HP
    wringout: { pmdPower: 120, damageRule: 'target-hp' }, // main series at full HP
    trumpcard: { pmdPower: 40, damageRule: 'pp' }, // main series with five or more PP left
    // Eruption and Water Spout keep the dex's 150 and take EoS's falloff on
    // the user's HP, in place of the calc's 150 × HP ÷ max HP.
    eruption: { damageRule: 'user-hp-falloff' },
    waterspout: { damageRule: 'user-hp-falloff' },
    // The dex leaves these two at 0 and works them out from friendship, which
    // a dungeon does not have: 102 is theirs at full friendship.
    pikapapow: { pmdPower: 102 },
    veeveevolley: { pmdPower: 102 },
    // Assurance doubles on a target at half HP or less (EoS), on the dex's
    // 60. The main series' "hit already this turn" has no dungeon meaning.
    assurance: { damageRule: 'target-half-hp' },
    // The conditions Explorers of Sky checks (doc 83 §3.18; what each fails
    // on or takes off its target is `move-rules/conditional.ts`). Each keeps
    // the dex's power at EoS's ×1. The calc has a doubling of its own for
    // three of them, off a status it is never told, so it never fired. (Last
    // Resort has no row: its condition is a cast's, its power the dex's.)
    facade: { damageRule: 'statused-user' }, // ×2 while the user is burned, poisoned or paralyzed
    wakeupslap: { damageRule: 'sleeping-target', particleKey: 'Wake_Up_Slap' }, // ×2 on a sleeper; its own art, hyphen aside
    smellingsalts: { damageRule: 'paralyzed-target' }, // ×2 on a paralyzed target
    dreameater: { damageRule: 'sleepers-only', particleKey: 'Absorb' }, // full power on a sleeper, nothing on any other; a drain, psychic or not

    // No EoS counterpart (introduced after gen 4): doc 83 §3.2's rule, the
    // nearest EoS sibling's rule shape, with each move's own main-series
    // power at the sibling's ×1 point, and the later Mystery Dungeon games'
    // reading where they have the move (Bulbapedia).
    electroball: { pmdPower: 60, damageRule: 'faster-user' }, // Gyro Ball turned round: ×1.5 when faster (GtI, SMD); 60 at equal Speed
    // Ruled here, not by @smogon/calc's own Acrobatics case: the rule renames
    // the move for the calc, so no dungeon item name reaches its item checks.
    acrobatics: { damageRule: 'empty-hand' }, // ×2 only when the user holds no item (SMD); the dex's 55 with one
    heavyslam: { pmdPower: 40, damageRule: 'weight-ratio' }, // Low Kick's weight classes over both weights (GtI, SMD)
    heatcrash: { pmdPower: 40, damageRule: 'weight-ratio' }, // as Heavy Slam
    venoshock: { damageRule: 'poisoned-target' }, // the dex's 65, ×2 on a poisoned or badly poisoned target (GtI, SMD)
    hardpress: { pmdPower: 100, damageRule: 'target-hp' }, // Wring Out's EoS tiers; 100 at full HP
    stompingtantrum: { damageRule: 'last-move-failed' }, // ×BALANCE.stompingTantrumFailedScalar after the user's last move failed (RTDX); its own power otherwise
    temperflare: { damageRule: 'last-move-failed' }, // Stomping Tantrum's rule (no Mystery Dungeon row; the main series doubles it the same way)
    lashout: { damageRule: 'lowered-user' }, // Gyro Ball's ×2, on a lowered stage; 75 when none is
    // The move audit's unchecked moves (doc 83a; #6320). Each row's reading is
    // in scripts/audit-move-mechanics.reference.ts with the page it cites.
    // Dragon Energy is Eruption's main-series formula, so it takes
    // Eruption's EoS falloff on the user's HP, on the dex's 150.
    dragonenergy: { damageRule: 'user-hp-falloff' },
    // "Power doubles if the user moves before the target": Electro Ball's
    // dungeon reading of moving first (the user's travel speed is above the
    // target's), with the main series' ×2. No Mystery Dungeon game has them.
    boltbeak: { damageRule: 'moves-first' },
    fishiousrend: { damageRule: 'moves-first' },
    // +20 power for each raised stage (Gates to Infinity and Super Mystery
    // Dungeon: "the more you have powered up with stat changes, the more
    // powerful it will be"); Power Trip is the same move in Dark.
    storedpower: { damageRule: 'raised-user' },
    powertrip: { damageRule: 'raised-user' },
    // +50 power for each hit its user has taken, at most 350 after six (the
    // main series'). "During the battle" is the floor (doc 83 §3.2, by §4.2's
    // conversion of a battle rule into a floor rule). No Mystery Dungeon game
    // has it.
    ragefist: { damageRule: 'hits-taken' },
    // The user's primary type (main series; no Mystery Dungeon game has it).
    revelationdance: { damageRule: 'user-type' },
    // Fixed damage (pmd-move-power.ts `FIXED_DAMAGE`), read off the real
    // bodies rather than @smogon/calc's species-built ones: the calc's
    // Final Gambit spent an HP total the user does not have, and Dragon Rage
    // was mainline's 40 instead of EoS's 30. No variance, crit, stat or STAB
    // term; a mainline 0x match-up is still no effect. Psywave alone takes
    // type matchup and STAB, as in EoS.
    sonicboom: { damageRule: 'fixed' },
    // The user's real HP (the main series' rule). What it costs the user is
    // the self-KO rule's (§3.16, §4.5): 1 HP left, as Memento leaves it.
    finalgambit: {
        damageRule: 'fixed',
        pmdDescription: "Deals damage equal to the user's HP. If it lands, the user is left with 1 HP.",
    },
    superfang: { damageRule: 'fixed', particleKey: 'Fangs_RSE' }, // the GBA-style bite; fails on 1 HP (EoS)
    naturesmadness: { damageRule: 'fixed' }, // Super Fang's rule, no EoS counterpart
    ruination: { damageRule: 'fixed' }, // Super Fang's rule, no EoS counterpart
    guardianofalola: { damageRule: 'fixed' }, // three quarters of the target's HP, by Super Fang's rule
    endeavor: { damageRule: 'fixed', particleKey: 'Crush_Grip_Hit' }, // the HP-scaled crush family
    // One-hit KOs: the target's whole HP. Sturdy at full HP survives on 1.
    // EoS's 20% accuracy, then doc 83 §4.5's limits (`move-rules/ohko.ts`):
    // no effect on a boss or a higher level, +1% a level above, 50% at most.
    fissure: { damageRule: 'ohko', pmdAccuracy: 20 },
    guillotine: { damageRule: 'ohko', pmdAccuracy: 20 },
    sheercold: { damageRule: 'ohko', pmdAccuracy: 20 },
    horndrill: { damageRule: 'ohko', pmdAccuracy: 20, particleKey: 'Guillotine' }, // the OHKO family's own art
    // Variable type or power, settled once per use by the turn resolver.
    present: { damageRule: 'present' }, // a 40/80/120 gift, or the target healed
    naturalgift: { damageRule: 'natural-gift' }, // the held Berry's type and power
    hiddenpower: { damageRule: 'hidden-power' }, // the dungeon's type and power
    weatherball: { damageRule: 'weather-ball' }, // the floor weather's type, ×2 in most skies (EoS)

    // Turn-system effects, NOT attack powers: the combat resolver branches
    // each before range resolution (combat-resolver.ts), and the damage
    // entry point rejects a call into the power formula. What each counter
    // move does, with its numbers, is `move-rules/counter.ts`: Counter,
    // Payback, Mirror Coat and Metal Burst lay reactive states on the user,
    // and Bide, Revenge and Avalanche store the damage the user takes and
    // pay it back doubled (EoS gives Payback the Counter status and the
    // other two the Bide status). Comeuppance has no EoS counterpart and
    // keeps the mainline payback. Beat Up summons the team and Fling throws
    // the foe in front. Each keeps its dex category: the one a reactive
    // state answers, and what marks the move as one that fights.
    beatup: { damageRule: 'resolver', pmdCategory: 'Status', pmdPower: 0 }, // EoS "Other"
    fling: { damageRule: 'resolver', pmdCategory: 'Status', pmdPower: 0, particleKey: 'Knock_Off', vfxAnchor: 'target' }, // EoS "Other"; something thrown at them — it lands on them, not the thrower
    metalburst: { damageRule: 'resolver' },
    comeuppance: { damageRule: 'resolver' },
    payback: { damageRule: 'resolver' }, // the Counter status (EoS)
    pursuit: { damageRule: 'resolver', particleKey: 'Payback_Hit' }, // the Counter status (EoS); the dark counter-hit
    vitalthrow: { damageRule: 'resolver', particleKey: 'Superpower' }, // the Vital Throw status (EoS)
    rage: { damageRule: 'resolver' }, // the Enraged status (EoS)
    revenge: { damageRule: 'resolver' }, // the Bide status (EoS)
    avalanche: { damageRule: 'resolver' }, // the Bide status (EoS)

    punishment: { pmdPower: 60, damageRule: 'punishment' }, // main series with no boosts; EoS adds them to Attack and ignores boosted Defense

    // Fury Cutter strikes twice, as in every Mystery Dungeon game from Rescue
    // Team to Explorers (`EOS_HITS` in move-rules/multi-hit.ts), not once
    // with the main series' doubling on a consecutive use. The dex's 40 is
    // that single strike's power, so each of the two strikes takes 20: one
    // use deals what one strike did before it struck twice. Explorers' own
    // power bars put it there too, below Double Kick's and Twineedle's
    // strikes (Fury Cutter 2 a strike, Double Kick and Twineedle 6).
    furycutter: { pmdPower: 20 },

    // Rollout and Ice Ball strike up to five times in one use, harder each
    // time (`EOS_HITS`), at 20 power a strike and not the dex's 30 (owner
    // 2026-12-25, docs/audit/multi-hit-moves.md): a use averages about 1.3
    // times a plain hit of the same PP, where 30 made it 1.9.
    rollout: { pmdPower: 20, particleKey: 'Rock_Smash' }, // the collision
    iceball: { pmdPower: 20 },

    // ─── Particles for common melee (ranges come from canon/classifier) ───
    tackle: { particleKey: 'Hit_Neutral' },
    scratch: { particleKey: 'Scratch' },
    pound: { particleKey: 'Arm_Thrust' },
    bite: { particleKey: 'Bite' },
    slash: { particleKey: 'Slash' },
    cut: { particleKey: 'Cut' }, // canon: around-1 burst (classic Cut hits all sides)
    bodyslam: { particleKey: 'Superpower' },
    takedown: { particleKey: 'Hit_Super_Effective' },
    headbutt: { particleKey: 'Zen_Headbutt' },
    crunch: { particleKey: 'Crunch' },
    ironhead: { particleKey: 'Iron_Head' },
    closecombat: { particleKey: 'Arm_Thrust' },
    drainpunch: { particleKey: 'Bullet_Punch' },
    machpunch: { particleKey: 'Bullet_Punch' },
    megapunch: { particleKey: 'Bullet_Punch' },

    // ─── Particles for dashes (canon: front-2, no corner cutting) ───
    extremespeed: { particleKey: 'Swift_Star' },
    quickattack: { particleKey: 'Swift_Star' },
    suckerpunch: { particleKey: 'Sucker_Punch_Hit' },
    vacuumwave: { particleKey: 'Vacuum_Wave' },

    // ─── Particles for spits/shots/lines (ranges from canon) ───
    razorleaf: { particleKey: 'Razor_Leaf' },
    magicalleaf: { particleKey: 'Razor_Leaf' },
    aircutter: { particleKey: 'Air_Slash_Particle' },
    rockblast: { particleKey: 'Stone_Edge_Rock' },
    bubble: { particleKey: 'Bubbles_Blue' },
    watergun: { particleKey: 'Bubbles_Blue' },
    // No Bubble_Beam sheet on the CDN — reuse the bubble family
    bubblebeam: { particleKey: 'Bubbles_Blue' },
    // RSE's own Hydro Pump jet, one row pointing down that the loader turns
    // onto the line it flies (`.Dir1`, particle-orientation.ts). It was
    // `Water_Spout_Up`: Water Spout's 160px upright geyser, which slid
    // across the floor standing up whichever way the user faced (owner
    // playtest 2026-11-29: it did not come "from the pokemon its coming
    // from"). The full key plays exactly that sheet.
    hydropump: { particleKey: 'Hydro_Pump_RSE.Dir1', animationType: 'projectile' }, // gitleaks:allow (a sheet name)
    flamethrower: { particleKey: 'Flamethrower' },
    fireblast: { particleKey: 'Fire_Blast' },
    // Electric's `beamFallbackKey` is the Lightning beam (see the beam block
    // below) — inert while the authored `Spark` key still resolves.
    thunderbolt: { particleKey: 'Spark', beamFallbackKey: 'Lightning' }, // canon: around-1 burst, not a line!
    // Thunder is a strike from ABOVE: `Lightning`'s Body is a 128-tall
    // vertical bolt, and laying that along the hit line would draw lightning
    // flat on the floor. `column` drops it onto the target instead.
    thunder: { particleKey: 'Spark', beamKey: 'Lightning', beamShape: 'column' },
    // An ice shard flying down the line (`Ice_Shard.Dir8`, one row per
    // facing). It was Aurora Beam's rainbow rings over the gold-rimmed
    // `Beam` shaft, which read as Aurora Beam crossed with Hyper Beam, not
    // ice (R13). The full key keeps `Ice_Shard_Hit` and its pieces out.
    icebeam: { particleKey: 'Ice_Shard.Dir8', animationType: 'projectile' }, // gitleaks:allow (a sheet name)
    blizzard: { particleKey: 'Ice_Pieces' },
    hyperbeam: {
        particleKey: 'Charge_Beam_Shot',
        animationType: 'beam',
        beamKey: 'Beam_2', // the one move every starter treats as a finisher
    },
    shadowball: { particleKey: 'Shadow_Ball' },
    energyball: { particleKey: 'Energy_Ball' },
    aurasphere: { particleKey: 'Aura_Sphere_Shot' },
    focusblast: { particleKey: 'Focus_Blast_Ball' },
    psychic: { particleKey: 'Wave_Circle_Pink' },
    // Canon: an around-1 burst, so its own dark ring plays once on the user
    // (the inferred `special`). It used to lay the gold `Beam` shaft out to
    // a neighboring tile as well: light, for a Dark move (R13).
    darkpulse: { particleKey: 'Dark_Pulse_Ranger' },
    seedbomb: { particleKey: 'Bullet_Seed_Seed' },
    sludgebomb: { particleKey: 'Poison_Ball_Ranger' },
    airslash: { particleKey: 'Air_Slash_Particle' },

    // ─── Particles for AoE (ranges from canon) ───
    // The explosions' bite is EoS's flat one (doc 83 §3.16, `move-rules/self-ko.ts`).
    // The blast is centered on its user, so it is drawn once there and not
    // on each body it catches, which read as a move aimed at its target
    // (playtest 2026-12-09).
    explosion: { particleKey: 'Explosion', damageRule: 'fixed', vfxAnchor: 'user' },
    selfdestruct: { particleKey: 'Explosion', damageRule: 'fixed', vfxAnchor: 'user' },
    // Self-Destruct's blast: doc 83 §4.5's rule for a non-EoS explosion.
    mistyexplosion: {
        damageRule: 'fixed',
        vfxAnchor: 'user',
        pmdDescription:
            'The user explodes as Self-Destruct does, even with nobody near: every Pokémon next to it, the user too, is caught. A teammate loses half its HP, any other Pokémon a set 40 HP. Items on the ground there are destroyed and breakable walls break. Damp anywhere on the floor, or rain, stops it.',
    },
    surf: { particleKey: 'Water_Column_Ranger' },
    heatwave: { particleKey: 'Blast_Burn' },
    discharge: { particleKey: 'Discharge', beamFallbackKey: 'Lightning' }, // canon: room-wide, not around-1
    lavaplume: { particleKey: 'Blast_Burn' },
    earthquake: { particleKey: 'Earthquake_Ranger' },
    growl: { particleKey: 'Growl' },

    // ─── Team heals in no Mystery Dungeon game (dungeon moves 1/2) ───
    // The classifier would aim each at the foe in front. Jungle Healing and
    // Lunar Blessing reach the user and its team (mainline `allies`), which
    // is the room-party range Heal Bell has; Floral Healing heals the one
    // teammate in front.
    junglehealing: { range: 'room', target: 'party', cutsCorners: true },
    lunarblessing: { range: 'room', target: 'party', cutsCorners: true },
    floralhealing: { range: 'front-1', target: 'ally', cutsCorners: true },
    // Roar has no range row: its Explorers range (Front, Enemy, no corners)
    // is the canon table's EoS default now (pmd-canon-ranges.ts).

    // ─── Range rows checked against Explorers of Sky (doc 83 §4.7) ───
    // Each was read off its Bulbapedia page's Mystery Dungeon table on
    // 2026-12-05. None of these keeps a range override, so each plays its
    // EoS row from pmd-canon-ranges.ts; the visual fields stay.
    //
    // Solar Beam: Explorers is Front, Enemy, cuts corners (charge, then the
    // hit in front). The old front-10 line stood in for a charge turn the
    // engine did not have; it has one now (`deferred.ts`, the dex `charge`
    // flag), so the reason is gone and the canon row plays.
    solarbeam: {
        animationType: 'beam',
        particleKey: 'Solar_Beam_Particle',
        beamKey: 'Beam',
    },
    // Rock Slide: Explorers is Front, Enemy, no corners. It is an EoS move,
    // only missing from the wiki's range LIST (which leaves the default
    // out), and room-wide with a 30% cringe on every foe it could stop a
    // whole room's turns at once (doc 83 §5.1). The rocks still fall on the
    // target (`special`).
    rockslide: {
        animationType: 'special',
        particleKey: 'Stone_Edge_Rock',
    },
    // Thunder Wave, Will-O-Wisp, Toxic and Confuse Ray: Explorers is the
    // enemy in front for all four (Will-O-Wisp cuts corners, the others do
    // not). The front-10 rows said canon had no entry; it does, the wiki's
    // range list just leaves the default out. A ten-tile Thunder Wave or
    // Confuse Ray is also a sure turn-cost from out of reach (doc 83 §5.1),
    // and Toxic and Will-O-Wisp were ranged only to match those two. They
    // still fly as projectiles.
    thunderwave: {
        animationType: 'projectile',
        particleKey: 'Wave_Circle_Yellow',
        // The paralysis bolt, on the target (doc 30 §3.3) — see the beam block
        beamKey: 'Lightning_RSE',
        beamShape: 'column',
    },
    willowisp: {
        animationType: 'projectile',
        particleKey: 'Will_O_Wisp',
    },
    toxic: {
        animationType: 'projectile',
        particleKey: 'Poison_Ball_Ranger',
    },
    confuseray: {
        animationType: 'projectile',
    },

    // ─── EoS categories the dex disagrees with (doc 30 §1.1) ───
    // Uproar is a 90-power Special attack in the mainline and a status move
    // in Explorers of Sky: "afflicts the user and team members in the room
    // with a Sleepless status". With its canon party range, the dex version
    // hit the caster's own team for damage. See MOVE_INFLICTED_STATUSES.
    uproar: { pmdCategory: 'Status', pmdPower: 0 },
    // Future Sight and Doom Desire are Special attacks that land two turns
    // later in the mainline, and status moves in Explorers of Sky: each
    // "gives the user the Set Damage status condition for 3-4 turns", under
    // which every attack it lands deals 30 HP (doc 83 §3.17). The delayed
    // hit is Gates to Infinity's. See MOVE_INFLICTED_STATUSES.
    futuresight: { pmdCategory: 'Status', pmdPower: 0, particleKey: 'Miracle_Eye_Eye' }, // an eye that sees it coming
    doomdesire: { pmdCategory: 'Status', pmdPower: 0, particleKey: 'Light_Ball_White' }, // the burst of light, as Luster Purge

    // ─── EoS accuracy the dex disagrees with ───
    // Perish Song never misses in the mainline (`accuracy: true`), and the
    // generated import only records sure hits. Explorers of Sky rolls 15 for
    // each foe on the floor (its move data: accuracy 15, second accuracy 125,
    // which is sure). That roll is what keeps the song from ending the
    // whole floor: it reaches every foe, and about one in seven hears it.
    // Its range stays EoS's (Entire floor, Enemy; Bulbapedia read
    // 2026-12-05), not doc 83 §5.2's room: the Perish Song ticket (#2229)
    // chose the EoS reach with this roll as its balance. `RangeResolver`
    // reads the floor's foes and drops any inside a wall the singer could
    // not stand in.
    perishsong: { pmdAccuracy: 15 },

    // ─── Beams (doc 30 §3.3, A5) ───
    // `Beam` / `Beam_Pink` / `Beam_2` are the head-body-tail sheets from
    // `beam/manifest.json`, drawn from the attacker to the FURTHEST tile the
    // move reached. They sit UNDER whatever the particle resolves to rather
    // than replacing it — Signal Beam ships both, and the sheet is the
    // impact while the beam is the shot that carried it there. Hyper Beam
    // and Solar Beam above are the same rule, kept next to their particle
    // lines.
    //
    // `Beam` is gold-rimmed light, so it goes only under moves that ARE
    // light or untyped energy: Solar Beam, Signal Beam, Flash Cannon,
    // Charge Beam and Aurora Beam's rainbow. Ice Beam, Dark Pulse, Dragon
    // Pulse and Water Pulse lost it in R13; pmd-move-effects.spec.ts pins
    // every row's effect by name.
    aurorabeam: { animationType: 'beam', beamKey: 'Beam' },
    signalbeam: { particleKey: 'Signal_Beam', animationType: 'beam', beamKey: 'Beam' },
    // Pink is the psychic/fairy variant of the same sheet; the small pink
    // ring is the impact it carries (it had none, so the type wave played).
    psybeam: { particleKey: 'Circle_Small_Pink_Out', animationType: 'beam', beamKey: 'Beam_Pink' },
    flashcannon: { particleKey: 'Flash_Cannon', animationType: 'beam', beamKey: 'Beam' },
    // Its own ball, thrown at the foe in front (canon front-1). The gold
    // `Beam` shaft it had read as light, not dragon (R13).
    dragonpulse: { particleKey: 'Dragon_Pulse_Ball' },
    // A blue ring of water traveling to the target: the same ring family
    // Thunder Wave throws in yellow, with a row per facing. Bubble, Bubble
    // Beam and Hydro Pump, the other water lines, are projectiles with no
    // shaft too. It used to be `Beam`: the small twin of Hyper Beam's
    // `Beam_2` shaft, in the gold of Hyper Beam's `Charge_Beam_Shot`, which
    // the owner saw as "some hyperbeam yellow giant effect" (R13). Neither
    // alternative fit. `Column_Blue`'s 14-frame rise shows only its first
    // four frames in `BEAM_HOLD_MS` at 12fps, and a blue column means the
    // Escape Orb (column-vfx.config.ts). A tint multiplies, so the gold rim
    // would go muddy, not blue.
    waterpulse: { particleKey: 'Wave_Circle_Blue.Dir5', animationType: 'projectile' },
    // Kyogre's signature — boss-scale, so the 64px sheet (doc 30 §3.3).
    originpulse: { animationType: 'beam', beamKey: 'Beam_2' },

    // ─── Electric: `Lightning` instead of a burst (doc 30 §3.3, A5) ───
    // These seven have NO sheet of their own in the 665-sheet particle dump
    // (`Thunderbolt`, `Thunder`, `Thunder_Shock`, `Volt_Tackle`, `Zap_Cannon`
    // are all absent), so without this they lived on the `Spark.None` type
    // burst — "something electric happened, somewhere". `beamFallbackKey`
    // fires only when the move's own key resolves to nothing, which is why
    // Thunderbolt (authored to `Spark` above) keeps its puff and Discharge
    // keeps `Discharge.None`: the beam is the floor, not an override.
    thundershock: { beamFallbackKey: 'Lightning' },
    // Volt Tackle is a 2-tile TACKLE, not a cast — a bolt laid along one
    // tile of floor read as nothing. `Discharge_Hit` is the crackle
    // collapsing onto the body it hit; the bolt stays as its fallback.
    volttackle: { particleKey: 'Discharge_Hit', beamFallbackKey: 'Lightning' },
    // A ball of electricity fired down the line: `Shock_Wave`'s sparking
    // orb on impact, and the same `Lightning` shot it always had, now as
    // `beamKey` so authoring the sheet does not switch the bolt off.
    zapcannon: { particleKey: 'Shock_Wave', beamKey: 'Lightning' },
    // A punch that may paralyse: the fist flurry every punch here uses,
    // with the GBA paralysis zap (below) on the victim, as Spark has.
    thunderpunch: { particleKey: 'Bullet_Punch', beamKey: 'Lightning_RSE', beamShape: 'column' },
    chargebeam: {
        particleKey: 'Charge_Beam_Shot',
        animationType: 'beam',
        beamKey: 'Beam',
        beamFallbackKey: 'Lightning',
    },

    // The GBA-style bolt is the paralysis look (doc 30 §3.3) — it has no
    // Head and no Tail, just a 32² Body, so it reads as a zap ON the target
    // rather than as a cast. Played under the move's own particle, and by
    // the status engine wherever paralysis is actually applied.
    spark: { particleKey: 'Spark', beamKey: 'Lightning_RSE', beamShape: 'column' },
    charge: { particleKey: 'Charge_Up', beamKey: 'Lightning_RSE', beamShape: 'column' },
    nuzzle: {
        beamKey: 'Lightning_RSE',
        beamShape: 'column',
        // The mainline "100% chance to paralyze" is held to doc 83 §4.1's
        // cap for a move EoS never had (`statusRuleChance`).
        pmdDescription: 'Hits the target. It may also paralyze it.',
    },

    // ─── Self-status particles (canon: self) ───
    swordsdance: { particleKey: 'Swords_Dance' },
    agility: { particleKey: 'Swift_Star' }, // canon: room-wide party buff
    bulkup: { particleKey: 'Superpower' },
    irondefense: { particleKey: 'Protect' },
    protect: { particleKey: 'Protect' },
    detect: { particleKey: 'Protect_Blue' },
    rest: { particleKey: 'Wish' },
    recover: { particleKey: 'Synthesis_Sparkle' },
    synthesis: { particleKey: 'Synthesis_Sparkle' },

    // ─── Weather particles (canon: floor) ───
    sunnyday: { particleKey: 'Sun' },
    raindance: { particleKey: 'Rain' },
    sandstorm: { particleKey: 'Sand_Tomb_Sand' },
    hail: { particleKey: 'Hail' },
    snowscape: {
        particleKey: 'Hail',
        // Snowscape plays as Hail (`WEATHER_SETTING_MOVES`): the same
        // ten-turn sky as every weather move, and no Defense for Ice types
        // (`pmd-damage.ts` never hands the calc mainline Snow).
        pmdDescription: "Turns the floor's weather to hail, just as Hail does.",
    },

    // ─── Descriptions where this engine leaves the Explorers rule ───
    // In Explorers of Sky, Disable paralyzes its target, and
    // pmd-move-descriptions.ts says so. Implementing THAT would have given
    // Thunder Wave a second name and added no state, so Disable here is the
    // mainline lock the dex volatile already describes (doc 30 §1.1, G4c)
    // and the description says what it does.
    disable: {
        particleKey: 'X_RSE', // an X over the sealed move
        pmdDescription:
            'Seals the last move the target used. That one move cannot be chosen again until the seal wears off; everything else, and the regular attack, still work.',
    },

    // Pollen Puff (no PMD game; the main series since generation 7): the
    // line stops at the first Pokémon on either side, a foe is hit and a
    // teammate healed (Discord 2026-12-09, owner 2026-12-10;
    // `move-rules/ally-heal.ts`).
    pollenpuff: {
        pmdDescription:
            'Hits the first Pokémon in a line from range. A teammate it reaches is healed by half its max HP instead of hurt.',
    },

    // The drains EoS never had heal half the damage dealt, not the mainline
    // three quarters (doc 83 §4.8, `drainRuleShare`), so the shortDesc's
    // "75%" promised a heal combat never pays (heal-lines.spec.ts).
    drainingkiss: {
        pmdDescription: 'Hits the target and heals the user by half the damage dealt.',
    },
    oblivionwing: {
        pmdDescription: 'Fires down a straight line, through every foe in its path, and heals the user by half the damage dealt.',
    },

    // Raging Fury (no PMD game; Outrage's rule in the main series): Outrage's
    // Explorers rampage, 2 to 5 strikes in one use and then the user is
    // confused (doc 83 §3.1, `move-rules/multi-hit.ts`), each strike a share
    // of its power (`rampageStrikePower`), where the mainline shortDesc
    // promises a 2 or 3 turn lock no dungeon turn has.
    ragingfury: {
        pmdDescription: 'Strikes the target two to five times in one turn with weaker blows, then leaves the user confused.',
    },

    // ─── The numbers a mainline line states that the dungeon pays otherwise ───
    // Every move below has no Explorers of Sky row, so its line fell back to
    // the @pkmn shortDesc, which states the main series' number. These say
    // what combat pays (stage-recoil-lines.spec.ts holds the stages, recoil,
    // crash and turn counts to the engine).
    //
    // Recoil is a share of the user's MAX HP, an eighth, or a quarter where
    // the dex's share of the damage is half or more (doc 83 §4.8,
    // `recoilRuleMaxHpShare`), not "33% recoil" of the damage dealt.
    headcharge: { pmdDescription: 'Hits the target. The user loses an eighth of its max HP to recoil.' },
    wildcharge: { pmdDescription: 'Hits the target. The user loses an eighth of its max HP to recoil.' },
    wavecrash: { pmdDescription: 'Hits the target. The user loses an eighth of its max HP to recoil.' },
    lightofruin: { pmdDescription: 'Hits a target from range. The user loses a quarter of its max HP to recoil.' },
    // A missed crash costs half the damage the strike would have dealt, as
    // Jump Kick's does (`resolveCrash`), not half the user's max HP.
    axekick: {
        pmdDescription: 'Hits the target and may confuse it. If it misses, the user is hurt by half the damage it would have dealt.',
    },
    supercellslam: {
        pmdDescription: 'Hits the target. If it misses, the user is hurt by half the damage it would have dealt.',
    },
    // Stages: one step per mainline stage, a lone raise held to two and each
    // of several to one (doc 83 §4.9, `nonEosStageSteps`). Speed is a
    // travel level, one level a use whatever the number.
    cottonguard: { pmdDescription: "Raises the user's Defense by two stages." },
    decorate: { pmdDescription: "Raises the target's Attack and Special Attack by one stage." },
    geomancy: {
        pmdDescription:
            'The user charges for a turn, then raises the Special Attack, Special Defense and speed of the user and every teammate in the room by one stage.',
    },
    shiftgear: { pmdDescription: "Raises the user's speed and Attack by one stage." },
    // The dungeon keeps no weight that a move can lighten.
    autotomize: { pmdDescription: "Raises the user's speed by one stage." },
    shellsmash: {
        pmdDescription:
            "Lowers the user's Defense and Special Defense by one stage, and raises its Attack and Special Attack by two stages and its speed by one stage.",
    },
    spinout: { pmdDescription: "Hits the target, but lowers the user's speed by one stage." },
    // `MOVE_BOOSTS`: Super Mystery Dungeon's "sharply", two steps each.
    magneticflux: {
        pmdDescription:
            'Raises the Defense and Special Defense of the user and every teammate in the room by two stages, if they have Plus or Minus.',
    },
    // `STAGE_RIDER_MOVES`: Super Mystery Dungeon's knockout rise.
    fellstinger: { pmdDescription: "Hits the target. If it knocks the target out, the user's Attack rises by two stages." },
    // Its rise needs a Tatsugiri riding a Dondozo, which no dungeon has.
    orderup: { pmdDescription: 'Hits the target.' },
    // Chances held to doc 83 §4.1's caps for a move EoS never had
    // (`statusRuleChance`, `BALANCE.nonEosCringeChanceCap`). Upper Hand
    // also never fails: a dungeon turn has no priority to wait for.
    alluringvoice: { pmdDescription: 'Hits every foe next to the user. It may confuse a foe whose stats rose this turn.' },
    direclaw: { pmdDescription: 'Hits the target. It may also put it to sleep, poison it or paralyze it.' },
    upperhand: { pmdDescription: 'Hits a target as far as two tiles away. It may also make it cringe.' },
    // Turn counts: each state's own clock in the engine.
    auroraveil: {
        pmdDescription:
            'In hail or snow, puts up Reflect and Light Screen on the user and every teammate in the room for eight turns, halving the damage they take. Fails in any other weather.',
    },
    electricterrain: {
        pmdDescription:
            "Covers the floor in Electric Terrain for ten turns. A grounded Pokémon's Electric-type moves are half again as strong, and grounded Pokémon cannot fall asleep.",
    },
    grassyterrain: {
        pmdDescription:
            "Covers the floor in Grassy Terrain for ten turns. A grounded Pokémon's Grass-type moves are half again as strong, grounded teammates recover HP three times as fast, and Earthquake, Bulldoze and Magnitude deal half damage to grounded targets.",
    },
    mistyterrain: {
        pmdDescription:
            'Covers the floor in Misty Terrain for ten turns. Grounded Pokémon are safe from major status problems such as poison, burns and sleep, and Dragon-type moves deal them half damage.',
    },
    psychicterrain: {
        pmdDescription: "Covers the floor in Psychic Terrain for ten turns. A grounded Pokémon's Psychic-type moves are half again as strong.",
    },
    magicroom: {
        pmdDescription: 'For twenty turns, no item on the floor can be used, eaten or thrown. Using it again while it lasts ends it.',
    },
    wonderroom: {
        pmdDescription:
            "For twenty turns, every Pokémon's Defense and Special Defense trade places. Using it again while it lasts ends it.",
    },
    psychicnoise: { pmdDescription: 'Hits every foe next to the user and stops them from healing for five to seven turns.' },
    syrupbomb: { pmdDescription: 'Hits the target and lowers its speed by one stage for ten turns.' },
    infestation: {
        pmdDescription: 'Hits the target. Sometimes traps it in a squeeze for three to five turns, so it cannot walk away.',
    },
    snaptrap: {
        pmdDescription: 'Hits the target. Sometimes traps it in a squeeze for three to five turns, so it cannot walk away.',
    },
    thundercage: {
        pmdDescription: 'Hits the target. Sometimes traps it in a squeeze for three to five turns, so it cannot walk away.',
    },
    // `cappedHitCount`: doc 83 §4.4's cap of five strikes.
    populationbomb: { pmdDescription: 'Strikes the target five times in one turn.' },

    // ─── What a move EoS never had costs its user (doc 83 §3.16, §4.5) ───
    // The live type changes (doc 98), in no Explorers game. The shortDescs
    // give a type and no length; `live-types.ts` has the rules.
    doubleshock: {
        pmdDescription:
            "Hits the target hard, but spends the user's Electric type for the rest of the floor. It fails if the user is not an Electric type.",
    },
    soak: { pmdDescription: 'Drenches the target, making it a pure Water type for a while.' },
    magicpowder: { pmdDescription: 'Dusts the target with magic, making it a pure Psychic type for a while.' },
    forestscurse: {
        pmdDescription: "Lays the forest's curse on the target, adding the Grass type to its own types for a while.",
    },
    trickortreat: {
        pmdDescription: 'Takes the target trick-or-treating, adding the Ghost type to its own types for a while.',
    },

    // The mainline shortDesc says these faint or cost the user outright;
    // the dungeon never takes a price below 1 HP (`move-rules/self-ko.ts`).
    mindblown: {
        pmdDescription:
            'Hits every Pokémon next to the user. The user pays half its max HP whether it hits or not, but never drops below 1 HP.',
    },
    steelbeam: {
        pmdDescription: 'Hits a target from range. The user pays half its max HP whether it hits or not, but never drops below 1 HP.',
    },
    chloroblast: {
        pmdDescription: 'Hits a target from range. If it deals damage, the user pays half its max HP, but never drops below 1 HP.',
    },
    clangoroussoul: {
        pmdDescription:
            'The user pays a third of its max HP to raise its Attack, Defense, Special Attack, Special Defense and speed. Fails if its HP is that low or lower.',
    },
    filletaway: {
        pmdDescription:
            'The user pays half its max HP to raise its Attack, Special Attack and speed. Fails if its HP is that low or lower.',
    },

    // ─── Typeless moves ───
    struggle: {
        isTypeless: true,
        particleKey: 'Hit_Neutral',
        // `applyStruggleDamage`: 1 HP each way (`STRUGGLE_POWER`), not the
        // mainline quarter of the user's max HP.
        pmdDescription: 'Deals 1 damage to the Pokémon in front of the user, and the user loses 1 HP.',
    },

    // ═══ Working the type-burst queue down (doc 30 §1.7) ═══
    //
    // `pnpm run audit:move-vfx --list` prints every move whose inferred
    // `Move_Name` key misses the 665-sheet manifest and therefore plays its
    // TYPE burst — "something Normal happened" for 68 different moves. The
    // rows below name a real sheet for the ones where the dump has art that
    // IS this move (`Vice_Grip` for Vise Grip, `Wake_Up_Slap` for Wake-Up
    // Slap — the inference only missed on punctuation), art from the same
    // FAMILY (fangs for fang moves, spores for powders, `Absorb` for every
    // drain), or art whose meaning is exactly the move's (`Leer` for Glare,
    // `Lock_On` for Mind Reader, a `Stat_<Colour>_Ring` for a stat move,
    // colour-coded the way the `icon/` arrows already are — doc 30 §3.1).
    //
    // What is NOT here is as deliberate: a guess that reads as the wrong
    // move is worse than an honest type burst, so moves with no candidate
    // (Camouflage, Facade, Secret Power, Flail — see the last block) keep
    // the burst, and Thunder Shock keeps the `Lightning` BEAM the type
    // table gives it (A5, §3.3). An Electric move that DOES get a sheet
    // has to carry its bolt as `beamKey`, since `beamFallbackKey` only
    // fires when the move's own key resolves to nothing (Zap Cannon,
    // Thunder Punch in the Electric block above).
    //
    // Keys with a `.Suffix` are FULL manifest keys, chosen where the bare
    // name would prefix-match extra layers (`Curse` would drag in
    // `Curse_Nail`); bare names are chosen where every layer they pull
    // belongs to the same effect (`Soft_Boiled` + its egg).

    // ─── Normal: 68 of the 176, the whole `Hit_Neutral` pile ───
    attract: { particleKey: 'Captivate_Hearts' }, // the attraction hearts
    bind: { particleKey: 'Wrap_White' }, // the wrap, both halves
    constrict: { particleKey: 'Wrap_Green' }, // the same squeeze, vine-coloured
    cometpunch: { particleKey: 'Bullet_Punch' }, // the punch flurry
    doubleslap: { particleKey: 'Arm_Thrust' }, // the open-hand smack Pound uses
    crushclaw: { particleKey: 'Fury_Swipes' }, // claw swipes
    doubleedge: { particleKey: 'Hit_Super_Effective' }, // the recoil slam, as Take Down
    megakick: { particleKey: 'Hit_Super_Effective' }, // one very heavy landing
    hornattack: { particleKey: 'Fury_Attack' }, // the jab streak, per direction
    hyperfang: { particleKey: 'Fangs_Red' }, // fangs, per direction
    hypervoice: { particleKey: 'Chatter_Waves' }, // sound, not a punch
    screech: { particleKey: 'Metal_Sound_Wave' }, // the harsh wave
    sing: { particleKey: 'Music_Notes.None' }, // the notes, not the Uproar variant too
    supersonic: { particleKey: 'Circle_Uproar_Yellow_Out' }, // a ring of sound
    howl: { particleKey: 'Circle_Uproar_Red_Out' }, // the same ring, on yourself
    glare: { particleKey: 'Leer' }, // Leer IS the glare
    lockon: { particleKey: 'Lock_On' }, // its own art, hyphen aside
    mindreader: { particleKey: 'Lock_On' }, // the same sure-hit effect
    // Imprison: EoS's range too (dungeon moves 2/2) — the enemy in front, not
    // Gates to Infinity's whole floor, because its EoS effect is a Paused on
    // that one enemy (MOVE_INFLICTED_STATUSES).
    imprison: { particleKey: 'X_RSE', range: 'front-1', target: 'enemy', cutsCorners: false }, // ditto, both ways round
    block: { particleKey: 'Mean_Look.None' }, // the no-escape stare (one of its two versions)
    // Whirlwind's EoS range (the enemy in front, no corners) is the canon
    // table's EoS default now; `CombatResolver.resolveBlowAway` blows it back.
    whirlwind: { particleKey: 'Gust_Wind' }, // blown away
    smokescreen: { particleKey: 'Smoke_Black' },
    odorsleuth: { particleKey: 'Foresight_Glass' }, // the Foresight lens
    sweetscent: { particleKey: 'Puff_Pink' }, // a scent, not a hit
    tailwhip: { particleKey: 'Stat_Blue_Ring' }, // Def down — blue, per doc 30 §3.1
    tickle: { particleKey: 'Stat_Red_Ring' }, // Atk down — red
    // Atk/SpA up. +1 Attack AND +1 Sp. Atk, the main series' Growth since
    // generation 5, over Explorers of Sky's lone +1 Sp. Atk (owner
    // 2026-12-10, Discord 2026-12-09). In sun it is +2 each, which combat
    // applies on top (move-support.ts, SUN_DOUBLED_BOOST_MOVES).
    growth: { particleKey: 'Stat_Red_Ring', mechanics: { boosts: { atk: 1, spa: 1 } } },
    minimize: { particleKey: 'Stat_White_Ring' }, // evasion — white
    doubleteam: { particleKey: 'Stat_White_Ring' }, // evasion again
    morningsun: { particleKey: 'Moonlight_Sparkles.None' }, // the heal sparkle, one layer
    slackoff: { particleKey: 'Synthesis_Sparkle' }, // as Recover
    softboiled: { particleKey: 'Soft_Boiled' }, // its own art plus the egg
    refresh: { particleKey: 'Heal_Bell' }, // the cure-status chime
    painsplit: { particleKey: 'Heart_Swap' }, // an exchange between two
    substitute: { particleKey: 'Materialize' }, // the decoy appearing
    mimic: { particleKey: 'Copycat' }, // the copy effect
    stockpile: { particleKey: 'Swallow_Blue.None' }, // the Swallow family's store
    covet: { particleKey: 'Thief_Hit' }, // the theft, all three layers
    skullbash: { particleKey: 'Head_Smash' }, // a head into a body
    strength: { particleKey: 'Superpower' }, // raw force
    thrash: { particleKey: 'Rage' }, // the rampage
    fakeout: { particleKey: 'Feint_Hit' }, // the cheap-shot family
    sleeptalk: { particleKey: 'Sleep_Z' },
    yawn: { particleKey: 'Sleep_Z' }, // drowsy, on the victim
    visegrip: { particleKey: 'Vice_Grip' }, // the dump's older spelling
    transform: { particleKey: 'Copycat' }, // becoming the other one
    teeterdance: { particleKey: 'Confuse_Ray' }, // the game's own confusion art
    endure: { particleKey: 'Protect_Yellow' }, // bracing, as Protect does

    // ─── Psychic: 22, all currently one pink wave ───
    reflect: { particleKey: 'Screen_RSE_Blue' }, // the physical screen
    lightscreen: { particleKey: 'Screen_RSE_Yellow' }, // the special one
    barrier: { particleKey: 'Harden_RSE' }, // a wall going up
    amnesia: { particleKey: 'Stat_Green_Ring' }, // SpD up — green
    calmmind: { particleKey: 'Stat_Purple_Ring' }, // SpA/SpD up — purple
    meditate: { particleKey: 'Stat_Red_Ring' }, // Atk up — red
    cosmicpower: { particleKey: 'Stat_Blue_Ring' }, // Def/SpD up — blue
    teleport: { particleKey: 'Circle_White_In' }, // collapsing in, then gone
    trick: { particleKey: 'Switcheroo' }, // Switcheroo IS Trick
    roleplay: { particleKey: 'Copycat' }, // copying the other side
    magiccoat: { particleKey: 'Safeguard_Ring' }, // the ring that bounces it back
    mirrorcoat: { damageRule: 'resolver', particleKey: 'Metal_Burst.None' }, // the counter-damage burst
    counter: { damageRule: 'resolver', particleKey: 'Metal_Burst.None' }, // same move, physical half
    hypnosis: { particleKey: 'Sleep_Z' }, // put to sleep
    lusterpurge: { particleKey: 'Light_Ball_White' }, // the burst of light it is
    trickroom: { particleKey: 'Gravity' }, // the dump's one field-warp effect

    // ─── Fighting: 15 ───
    karatechop: { particleKey: 'Cross_Chop' }, // the chop
    brickbreak: { particleKey: 'Rock_Smash' }, // something shatters
    dynamicpunch: { particleKey: 'Dizzy_Punch_Hit' }, // the punch that confuses
    focuspunch: { particleKey: 'Bullet_Punch' }, // a punch landing
    doublekick: { particleKey: 'Close_Combat' }, // the limb flurry
    triplekick: { particleKey: 'Close_Combat' },
    rollingkick: { particleKey: 'Close_Combat' },
    lowkick: { pmdPower: 80, damageRule: 'target-weight', particleKey: 'Close_Combat' }, // as Grass Knot
    jumpkick: { particleKey: 'Sky_Uppercut' }, // a strike from above
    highjumpkick: { particleKey: 'Sky_Uppercut' },
    submission: { particleKey: 'Superpower' }, // the grapple
    seismictoss: { damageRule: 'fixed', particleKey: 'Superpower' }, // the throw — raw force, no element

    // ─── Flying: 9 ───
    peck: { particleKey: 'Pluck' }, // Pluck is a peck
    drillpeck: { particleKey: 'Fury_Attack' }, // repeated jabs
    aerialace: { particleKey: 'Air_Slash_Slash' }, // the air blade
    fly: { particleKey: 'Wing_Attack' }, // the wing on the way down
    aeroblast: { particleKey: 'Razor_Wind' }, // a wind blade that travels
    defog: { particleKey: 'Gust_Wind' }, // it blows the room clear
    featherdance: { particleKey: 'Feather' },
    mirrormove: { particleKey: 'Copycat' }, // copying the last move

    // ─── Poison: 8 ───
    poisonfang: { particleKey: 'Fangs_Purple' },
    poisonsting: { particleKey: 'Pin_Missile' }, // the needle
    poisontail: { particleKey: 'Cross_Poison' }, // the poison slash
    poisongas: { particleKey: 'Smoke_Purple' },
    smog: { particleKey: 'Smoke_Purple' },
    poisonpowder: { particleKey: 'Spores_RSE_Purple' },
    toxicspikes: { particleKey: 'Spikes_Purple_RSE' }, // purple spikes, on the floor
    acidarmor: { particleKey: 'Acid_Purple' },

    // ─── Ground: 7 ───
    boneclub: { particleKey: 'Bonemarang_Hit' }, // the bone landing
    bonerush: { particleKey: 'Bonemarang_Hit' },
    bonemerang: { particleKey: 'Bonemarang.Flip' }, // the bone itself — it travels
    mudslap: { particleKey: 'Mud_Shot_Ball_Small' }, // a small lob
    sandattack: { particleKey: 'Sand_Tomb_Sand' }, // sand in the face
    magnitude: { damageRule: 'magnitude', particleKey: 'Earthquake_Ranger' }, // a smaller Earthquake

    // ─── Bug: 7 ───
    xscissor: { particleKey: 'X_Scissor' }, // its own art, hyphen aside
    uturn: { particleKey: 'U_Turn_Hit' }, // the hit half of its own family
    twineedle: { particleKey: 'Twin_Needle' }, // the dump's spelling
    spiderweb: { particleKey: 'String_Shot_Web' }, // the web
    leechlife: { particleKey: 'Absorb' }, // a drain
    tailglow: { particleKey: 'Light_Ball_Yellow' }, // the glow it is named for

    // ─── Dragon: 6 ───
    roaroftime: { particleKey: 'Roar_Of_Time' }, // its own art plus both clouds
    dragonclaw: { particleKey: 'Wide_Slash.Dir8' }, // a claw, not a purple ball
    outrage: { particleKey: 'Rage' }, // the rampage
    twister: { particleKey: 'Gust_Purple' }, // a purple whirlwind

    // ─── Water: 5 ───
    crabhammer: { particleKey: 'Crab_Hammer_PMDO' }, // its own art
    aquajet: { particleKey: 'Aqua_Tail_Splash' }, // the water impact
    waterfall: { particleKey: 'Water_Column_Ranger' }, // water going up
    whirlpool: { particleKey: 'Aqua_Tail_Wave' }, // the swirl
    muddywater: { particleKey: 'Mud_Bomb_Hit' }, // muddy, not clean

    // ─── Grass: 5 ───
    gigadrain: { particleKey: 'Absorb' },
    megadrain: { particleKey: 'Absorb' },
    sleeppowder: { particleKey: 'Spore' },
    stunspore: { particleKey: 'Spores_RSE_Yellow' },
    aromatherapy: { particleKey: 'Heal_Bell' }, // the cure-status family

    // ─── Ghost: 5 ───
    shadowpunch: { particleKey: 'Shadow_Sneak_Hit' }, // a shadow landing
    astonish: { particleKey: 'Scary_Face' }, // the startle
    ominouswind: { particleKey: 'Gust_Purple' }, // a ghostly wind
    nightmare: { particleKey: 'Curse.None' }, // the curse aura, without its nail

    // ─── Dark: 5 ───
    snatch: { particleKey: 'Switcheroo' }, // the grab
    memento: { particleKey: 'Grudge' }, // the self-sacrifice family
    faketears: { particleKey: 'Stat_Green_Ring' }, // SpD down — green

    // ─── Fire / Ice / Steel / Rock: the tail of the queue ───
    firepunch: { particleKey: 'Fire_Fang_Hit' }, // a fire impact
    blazekick: { particleKey: 'Flame_Wheel' }, // a burst of flame
    overheat: { particleKey: 'Blast_Burn' }, // as Heat Wave and Lava Plume
    icepunch: { particleKey: 'Ice_Fang_Hit' }, // an ice impact
    powdersnow: { particleKey: 'Icy_Wind' }, // the cold wind
    haze: { particleKey: 'Smoke_White' }, // the haze
    irontail: { particleKey: 'Iron_Head' }, // the steel impact
    rockthrow: { particleKey: 'Stone_Edge_Rock' }, // the rock, as Rock Blast

    // ═══ The last 33 (2026-10-04) ═══
    //
    // The audit's remaining fallback list, each one looked at against the
    // sheets themselves (F3 asset gallery). Same rules as above: the art
    // that IS the move's family first, then the art whose motion is the
    // move's. Four stay on the type burst because nothing in the dump reads
    // as them better than `Hit_Neutral` does — Camouflage (blend into the
    // terrain), Facade (a status-powered hit), Secret Power (a
    // terrain-dependent effect) and Flail (its family is Reversal, whose
    // only sheets are 8px dots) — plus Thunder Shock, whose real render is
    // already the `Lightning` beam, not a burst (Electric block above).

    // ─── Normal ───
    batonpass: { particleKey: 'Guard_Swap' }, // the swap orb — places change hands
    bide: { damageRule: 'resolver', particleKey: 'Metal_Burst_Charge' }, // the storing half of Counter's burst
    conversion: { particleKey: 'Tri_Attack.None' }, // three type colours turning, not its hit
    conversion2: { particleKey: 'Tri_Attack.None' }, // the same type shift
    frustration: { damageRule: 'iq', particleKey: 'Taunt_Veins' }, // the anger mark
    return: { damageRule: 'iq', particleKey: 'Giga_Impact_Front' }, // a full-power Normal hit, in pink
    naturepower: { particleKey: 'Natural_Gift' }, // nature's gift, both layers
    rapidspin: { particleKey: 'Gyro_Ball_Hit' }, // a spinning ring, not a punch
    recycle: { particleKey: 'Materialize' }, // the used item made whole again
    slam: { particleKey: 'Punishment_Whip' }, // a tail/vine arc, not elemental green
    spitup: { pmdPower: 20, damageRule: 'stockpile', particleKey: 'Swallow_Red' }, // Stockpile's store let loose
    splash: { particleKey: 'Water_Sport' }, // a splash, and nothing else
    stomp: { particleKey: 'Rock_Climb_Hit' }, // the dust a heavy foot throws up

    // ─── Psychic: four on the one pink wave ───
    confusion: { particleKey: 'Psycho_Shift_Hit' }, // a psychic impact, not Psychic's ring
    extrasensory: { particleKey: 'Miracle_Eye_Glow' }, // the odd sense, as rays
    psywave: { damageRule: 'fixed', particleKey: 'Wave_Circle_Purple' }, // the wave — purple, so not Psychic's

    // ─── The tail: one or two per type ───
    dragonbreath: { particleKey: 'Dragon_Pulse_Charge' }, // dragon energy, not the grey ball
    dragonrage: { damageRule: 'fixed', particleKey: 'Draco_Meteor_Explosion' }, // the dragon family's blast
    bounce: { particleKey: 'Hammer_Arm_Smoke' }, // the landing's dust
    mudsport: { particleKey: 'Mud_Bomb_Hit' }, // mud flung everywhere — `Mud.None` is a 2-frame speck
    nightshade: { damageRule: 'fixed', particleKey: 'Spite' }, // the frightening mirage
    silverwind: { particleKey: 'Gust.None' }, // the white whirlwind, one layer
};

/** EoS variable-damage tables. HP and PP tiers are inclusive; weight ceilings
 * are exclusive. Keep the fixed-damage values distinct from move power.
 * Sources: https://bulbapedia.bulbagarden.net/wiki/Low_Kick_(move)#In_other_games
 * and the corresponding Flail, Crush Grip, Gyro Ball, Trump Card, Spit Up,
 * Magnitude, Return and Frustration pages (Explorers rows, not Rescue Team).
 */
export const PMD_VARIABLE_DAMAGE = {
    userHpScalars: [[0.25, 2], [0.5, 1.5], [Infinity, 1]],
    targetHpScalars: [[0.25, 25 / 256], [0.5, 51 / 256], [0.75, 0.5], [Infinity, 1]],
    /**
     * Eruption and Water Spout (EoS): the same falloff as Crush Grip's, read
     * off the USER's HP: ×1 above three quarters, ×1/2 at 51-75%, ×51/256 at
     * 26-50% and ×25/256 at a quarter or less (Bulbapedia, both pages).
     */
    userHpFalloffScalars: [[0.25, 25 / 256], [0.5, 51 / 256], [0.75, 0.5], [Infinity, 1]],
    weightScalars: [
        [20, 153 / 256], [30, 179 / 256], [40, 204 / 256], [50, 230 / 256],
        [60, 1], [70, 281 / 256], [80, 307 / 256], [200, 332 / 256], [Infinity, 358 / 256],
    ],
    halfSpeedScalar: 2,
    /**
     * Electro Ball, which EoS never had: Gates to Infinity and Super Mystery
     * Dungeon give it 50% more damage when the user is faster, read off
     * travel speed (Bulbapedia). Gyro Ball's Half Speed rule, turned round.
     */
    fasterUserScalar: 1.5,
    /**
     * Bolt Beak and Fishious Rend, which no Mystery Dungeon game has: the
     * main series doubles them when the user moves before the target, read
     * here the way Electro Ball reads speed (the user's travel speed above
     * the target's).
     */
    movesFirstScalar: 2,
    /**
     * Acrobatics, which EoS never had: Super Mystery Dungeon doubles its
     * damage when the user holds no item, and only then (Bulbapedia; Gates
     * to Infinity gave +50%). Read off the dungeon body's `heldItem`.
     */
    emptyHandScalar: 2,
    /**
     * Venoshock, which EoS never had: Gates to Infinity and Super Mystery
     * Dungeon double its damage on a poisoned target, badly poisoned
     * included (Bulbapedia).
     */
    poisonedTargetScalar: 2,
    /**
     * Assurance (EoS): "deals double damage if the target's HP is at half or
     * below" (Bulbapedia, the Explorers row), read off the real body.
     */
    targetHalfHpScalar: 2,
    /**
     * Facade, Wake-Up Slap and Smelling Salts (EoS): twice the damage while
     * the condition holds (`FACADE_DAMAGE_MULTIPLIER`, and the 0x200 that
     * `DoMoveWakeUpSlap` and `DoMoveSmellingSalt` pass).
     */
    facadeScalar: 2,
    wakeUpSlapScalar: 2,
    smellingSaltsScalar: 2,
    /**
     * Lash Out, which no Mystery Dungeon game has: Gyro Ball's ×2 on a slowed
     * user, read off the stages instead. Any of the user's stages below
     * neutral doubles it, on the main series' 75 (×1). A dungeon has no "this
     * turn" to lower a stat in, so a lowered stage counts while it lasts.
     */
    loweredUserScalar: 2,
    /**
     * Stored Power and Power Trip: +20 power for each raised stage, on the
     * dex's 20 (the main series' rule; Gates to Infinity and Super Mystery
     * Dungeon raise Stored Power with every stat change too). A stage counts
     * up to the main series' +6, though this game's stages reach +10.
     */
    raisedUserPowerPerStep: 20,
    raisedUserMaxStepsPerStat: 6,
    /**
     * Rage Fist, which no Mystery Dungeon game has: the main series' +50
     * power for each time a damaging move hit the user, on the dex's 50, up
     * to 350 after six hits. The hits are the floor's
     * (`EntityStats.hitsTaken`), the dungeon's reading of "during the
     * battle" (doc 83 §3.2).
     */
    hitsTakenPowerPerHit: 50,
    hitsTakenMaxHits: 6,
    /**
     * Heavy Slam and Heat Crash, which EoS never had: the Mystery Dungeon
     * games that have them read both weights (Bulbapedia: "the lighter the
     * target is in comparison to the user, the greater the power"), so the
     * rule keeps the main series' weight-ratio classes. Each row is
     * [target ÷ user ceiling, inclusive; multiplier on the move's 40 power],
     * which is 40 / 60 / 80 / 100 / 120 power, as the main series.
     */
    weightRatioScalars: [[0.2, 3], [0.25, 2.5], [1 / 3, 2], [0.5, 1.5], [Infinity, 1]],
    ppScalars: [[0.2, 2.5], [0.5, 2], [0.7, 1.5], [Infinity, 1]],
    maxStockpile: 3,
    punishmentMaxBoost: 10,
    neutralStatStage: 10,
    maxStatStage: 20,
    /**
     * A move that names where a two-turn move hid its target (Earthquake on
     * Dig, Gust on Fly, Surf on Dive) hits it this many times as hard
     * (`doublesOnHiddenPlace`).
     */
    hiddenBodyScalar: 2,
    /** Hex on a target with a bad status condition: +50% (Gates to Infinity, Super Mystery Dungeon). */
    hexStatusScalar: 1.5,
    magnitude: [
        { level: 4, damage: 5, weight: 5 }, { level: 5, damage: 10, weight: 10 },
        { level: 6, damage: 15, weight: 20 }, { level: 7, damage: 25, weight: 30 },
        { level: 8, damage: 30, weight: 20 }, { level: 9, damage: 35, weight: 10 },
        { level: 10, damage: 40, weight: 5 },
    ],
    returnDamage: [[49, 5], [99, 10], [199, 15], [299, 20], [399, 25],
        [499, 30], [599, 35], [699, 40], [Infinity, 45]],
    frustrationDamage: [[49, 45], [99, 40], [199, 35], [299, 30], [399, 25],
        [499, 20], [599, 15], [699, 10], [Infinity, 5]],
    /** EoS: a flat 20 and a flat 30 damage (movelist.txt; Bulbapedia's Explorers rows agree). */
    sonicBoomDamage: 20,
    dragonRageDamage: 30,
    /**
     * Psywave (EoS): the user's level times 128/256 to 383/256, one draw per
     * use (`rollPsywave`), at least 1 and at most 199 before type matchup
     * and STAB, which (unlike the main series) both apply. Bulbapedia,
     * Psywave, "Mystery Dungeon series".
     */
    psywaveRatio256: [128, 383],
    psywaveMaxDamage: 199,
    /**
     * Super Fang (EoS) halves the target's current HP, rounded down, so a
     * target at 1 HP takes 0 and the move fails: it cannot knock out
     * (Bulbapedia: "unable to KO a target that is at 1 HP"). Nature's
     * Madness and Ruination take the same rule; Guardian of Alola takes 3/4
     * by it, which can never knock out either.
     */
    halveHpFraction: 0.5,
    guardianOfAlolaFraction: 0.75,
    /**
     * Present's gift, one weighted draw per use (gen 4, the EoS era): a 40,
     * 80 or 120 power hit, or the target healed by `presentHealFraction` of
     * its max HP. EoS's text is "could either inflict damage on the target or
     * restore its HP" and names no odds, so these are mainline's.
     */
    present: [
        { power: 40, weight: 40 }, { power: 80, weight: 30 },
        { power: 120, weight: 10 }, { power: 0, weight: 20 },
    ],
    presentHealFraction: 0.25,
    /**
     * Hidden Power: "the move's type and power change with the dungeon" —
     * derived from the dungeon id (`hiddenPowerFor`), so every peer on a floor
     * agrees without a draw. Gen 4's sixteen types (no Normal, no Fairy) and
     * its 30–70 power band.
     */
    hiddenPowerTypes: [
        'Fighting', 'Flying', 'Poison', 'Ground', 'Rock', 'Bug', 'Ghost', 'Steel',
        'Fire', 'Water', 'Grass', 'Electric', 'Psychic', 'Ice', 'Dragon', 'Dark',
    ],
    hiddenPowerPower: [30, 70],
    /**
     * Natural Gift with no Berry held. EoS: the type and power change "based
     * on the kind of Berry the user is holding, IF ANY", and the move is
     * filed Normal, so an empty paw is a plain Normal hit at gen 4's
     * lowest Berry tier rather than a failure.
     */
    naturalGiftNoBerry: { type: 'Normal', power: 60 },
    /**
     * Weather Ball (EoS `DoMoveWeatherBall`): the floor's weather picks the
     * type (`WEATHER_BALL_TYPE_TABLE`) and a damage multiplier
     * (`WEATHER_BALL_DAMAGE_MULT_TABLE`, 8.8 fixed point: 0x200 is ×2), both
     * indexed by EoS's `weather_id`. Clear, cloudy and fog are a plain Normal
     * hit; every other sky doubles it. A weather this table does not name
     * plays as clear.
     */
    weatherBall: {
        sunny: { type: 'Fire', scalar: 2 },
        sandstorm: { type: 'Rock', scalar: 2 },
        cloudy: { type: 'Normal', scalar: 1 },
        rain: { type: 'Water', scalar: 2 },
        hail: { type: 'Ice', scalar: 2 },
        fog: { type: 'Normal', scalar: 1 },
        snow: { type: 'Ice', scalar: 2 },
    },
    weatherBallClear: { type: 'Normal', scalar: 1 },
} as const;
