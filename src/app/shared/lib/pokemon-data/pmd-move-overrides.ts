import type { MoveCategory } from '@pkmn/data';
import type { StatusType } from '../../types/status';
import type { MoveDamageRule } from './pmd-move-power';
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
 * (pmd-move-adapter.ts classifyMove). Resolution: override → canon → classifier.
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
     * burn and its cringe are two rows. Read by the turn system's
     * `secondaryChance`.
     */
    pmdEffectChance?: Partial<Record<StatusType, number>>;
}

/**
 * The subset of override fields populated by the generated EoS import
 * (pmd-move-data.generated.ts). It's the base layer beneath the hand-authored
 * PMD_MOVE_OVERRIDES — a hand override for the same move always wins.
 */
export type PMDMoveData = Pick<PMDMoveOverride, 'pmdPp' | 'pmdAccuracy'>;

/**
 * The hand-written rows of PMD_MOVE_OVERRIDES (below, where the EoS effect
 * chances are folded in). Keys are lowercased move IDs (@pkmn/data format).
 */
const HAND_OVERRIDES: Record<string, PMDMoveOverride> = {
    // Variable/fixed moves must opt into a rule. EoS values: each move's
    // Bulbapedia "Pokémon Mystery Dungeon series" table; see also docs/faq/movelist.txt.
    grassknot: { pmdPower: 1, damageRule: 'target-weight' },
    flail: { pmdPower: 2, damageRule: 'user-hp' },
    reversal: { pmdPower: 2, damageRule: 'user-hp' },
    gyroball: { pmdPower: 1, damageRule: 'half-speed' },
    crushgrip: { pmdPower: 15, damageRule: 'target-hp' },
    wringout: { pmdPower: 1, damageRule: 'target-hp' },
    trumpcard: { pmdPower: 1, damageRule: 'pp' },

    // No EoS counterpart (introduced after gen 4): keep the existing calc's
    // speed-ratio, weight-ratio and target-HP rules, explicitly, not a fallback.
    electroball: { damageRule: 'mainline' },
    heavyslam: { damageRule: 'mainline' },
    heatcrash: { damageRule: 'mainline' },
    hardpress: { damageRule: 'mainline' },
    // Fixed damage (pmd-move-power.ts `FIXED_DAMAGE`), read off the real
    // bodies rather than @smogon/calc's species-built ones: the calc's
    // Final Gambit spent an HP total the user does not have, and Dragon Rage
    // was mainline's 40 instead of EoS's 30. No variance, crit, stat or STAB
    // term; a mainline 0x match-up is still no effect.
    sonicboom: { damageRule: 'fixed' },
    finalgambit: { damageRule: 'fixed' }, // the user's HP, and the user faints
    superfang: { damageRule: 'fixed', particleKey: 'Fangs_RSE' }, // the GBA-style bite
    naturesmadness: { damageRule: 'fixed' }, // Super Fang's rule, no EoS counterpart
    ruination: { damageRule: 'fixed' }, // Super Fang's rule, no EoS counterpart
    guardianofalola: { damageRule: 'fixed' }, // three quarters of the target's HP
    endeavor: { damageRule: 'fixed', particleKey: 'Crush_Grip_Hit' }, // the HP-scaled crush family
    // One-hit KOs: the target's whole HP. Sturdy refuses them outright.
    fissure: { damageRule: 'ohko' },
    guillotine: { damageRule: 'ohko' },
    sheercold: { damageRule: 'ohko' },
    horndrill: { damageRule: 'ohko', particleKey: 'Guillotine' }, // the OHKO family's own art
    // Variable type or power, settled once per use by the turn resolver.
    present: { damageRule: 'present' }, // a 40/80/120 gift, or the target healed
    naturalgift: { damageRule: 'natural-gift' }, // the held Berry's type and power
    hiddenpower: { damageRule: 'hidden-power' }, // the dungeon's type and power

    // Turn-system effects, NOT attack powers: the combat resolver branches
    // each by name before range resolution (combat-resolver.ts), and the
    // damage entry point rejects a call into the power formula.
    // Counter / Mirror Coat / Metal Burst lay reactive statuses on the user
    // (EoS: docs/faq/movelist.txt), Bide stores the damage it takes for a
    // turn, Beat Up summons the team and Fling throws the foe in front.
    // Comeuppance has no EoS counterpart and keeps the mainline payback.
    beatup: { damageRule: 'resolver', pmdCategory: 'Status', pmdPower: 0 }, // EoS "Other"
    fling: { damageRule: 'resolver', pmdCategory: 'Status', pmdPower: 0, particleKey: 'Knock_Off', vfxAnchor: 'target' }, // EoS "Other"; something thrown at them — it lands on them, not the thrower
    metalburst: { damageRule: 'resolver' },
    comeuppance: { damageRule: 'resolver' },

    punishment: { pmdPower: 1, damageRule: 'punishment' }, // boost count, ignores boosted Defense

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
    explosion: { particleKey: 'Explosion' },
    selfdestruct: { particleKey: 'Explosion' },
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
    roar: { range: 'front-1', target: 'enemy', cutsCorners: false },

    // ─── Deliberate deviations from canon ───
    // No charge-turn mechanic exists: Solar Beam plays as the line it fires,
    // instead of canon's charge-then-front-hit.
    solarbeam: {
        range: 'front-10',
        cutsCorners: true,
        animationType: 'beam',
        particleKey: 'Solar_Beam_Particle',
        beamKey: 'Beam',
    },
    // Rock Slide isn't in the wiki tables; room-wide matches how our boss
    // fights already use it.
    rockslide: {
        range: 'room',
        target: 'enemy',
        animationType: 'special',
        particleKey: 'Stone_Edge_Rock',
    },
    // Ranged status: PMD canon has no entry for these mainline staples, and
    // the classifier would make them front-tile. Our game treats them as
    // aimed projectiles — more interesting on both sides of the HUD.
    thunderwave: {
        range: 'front-10',
        target: 'enemy',
        cutsCorners: true,
        animationType: 'projectile',
        particleKey: 'Wave_Circle_Yellow',
        // The paralysis bolt, on the target (doc 30 §3.3) — see the beam block
        beamKey: 'Lightning_RSE',
        beamShape: 'column',
    },
    willowisp: {
        // Canon is front-tile; kept ranged for parity with thunderwave/toxic
        range: 'front-10',
        target: 'enemy',
        cutsCorners: true,
        animationType: 'projectile',
        particleKey: 'Will_O_Wisp',
    },
    toxic: {
        range: 'front-10',
        target: 'enemy',
        cutsCorners: true,
        animationType: 'projectile',
        particleKey: 'Poison_Ball_Ranger',
    },
    confuseray: {
        range: 'front-10',
        target: 'enemy',
        cutsCorners: true,
        animationType: 'projectile',
    },

    // ─── EoS categories the dex disagrees with (doc 30 §1.1) ───
    // Uproar is a 90-power Special attack in the mainline and a status move
    // in Explorers of Sky: "afflicts the user and team members in the room
    // with a Sleepless status". With its canon party range, the dex version
    // hit the caster's own team for damage. See MOVE_INFLICTED_STATUSES.
    uproar: { pmdCategory: 'Status', pmdPower: 0 },

    // ─── EoS accuracy the dex disagrees with ───
    // Perish Song never misses in the mainline (`accuracy: true`), and the
    // generated import only records sure hits. Explorers of Sky rolls 15 for
    // each foe on the floor (its move data: accuracy 15, second accuracy 125,
    // which is sure). That roll is what keeps the song from ending the
    // whole floor: it reaches every foe, and about one in seven hears it.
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
    nuzzle: { beamKey: 'Lightning_RSE', beamShape: 'column' },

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
    snowscape: { particleKey: 'Hail' },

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

    // ─── Typeless moves ───
    struggle: {
        isTypeless: true,
        particleKey: 'Hit_Neutral',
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
    // Roar's and Whirlwind's EoS range (dungeon moves 2/2): the enemy in
    // front, no corners; `CombatResolver.resolveBlowAway` blows it back.
    whirlwind: { particleKey: 'Gust_Wind', range: 'front-1', target: 'enemy', cutsCorners: false }, // blown away
    smokescreen: { particleKey: 'Smoke_Black' },
    odorsleuth: { particleKey: 'Foresight_Glass' }, // the Foresight lens
    sweetscent: { particleKey: 'Puff_Pink' }, // a scent, not a hit
    tailwhip: { particleKey: 'Stat_Blue_Ring' }, // Def down — blue, per doc 30 §3.1
    tickle: { particleKey: 'Stat_Red_Ring' }, // Atk down — red
    growth: { particleKey: 'Stat_Red_Ring' }, // Atk/SpA up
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
    dreameater: { particleKey: 'Absorb' }, // a drain, psychic or not
    futuresight: { particleKey: 'Miracle_Eye_Eye' }, // an eye that sees it coming
    lusterpurge: { particleKey: 'Light_Ball_White' }, // the burst of light it is
    trickroom: { particleKey: 'Gravity' }, // the dump's one field-warp effect

    // ─── Fighting: 15 ───
    wakeupslap: { particleKey: 'Wake_Up_Slap' }, // its own art, hyphen aside
    karatechop: { particleKey: 'Cross_Chop' }, // the chop
    brickbreak: { particleKey: 'Rock_Smash' }, // something shatters
    dynamicpunch: { particleKey: 'Dizzy_Punch_Hit' }, // the punch that confuses
    focuspunch: { particleKey: 'Bullet_Punch' }, // a punch landing
    doublekick: { particleKey: 'Close_Combat' }, // the limb flurry
    triplekick: { particleKey: 'Close_Combat' },
    rollingkick: { particleKey: 'Close_Combat' },
    lowkick: { pmdPower: 7, damageRule: 'target-weight', particleKey: 'Close_Combat' },
    jumpkick: { particleKey: 'Sky_Uppercut' }, // a strike from above
    highjumpkick: { particleKey: 'Sky_Uppercut' },
    submission: { particleKey: 'Superpower' }, // the grapple
    seismictoss: { damageRule: 'fixed', particleKey: 'Superpower' }, // the throw — raw force, no element
    vitalthrow: { particleKey: 'Superpower' },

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
    pursuit: { particleKey: 'Payback_Hit' }, // the dark counter-hit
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
    rollout: { particleKey: 'Rock_Smash' }, // the collision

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
    doomdesire: { particleKey: 'Light_Ball_White' }, // the burst of light, as Luster Purge
    mudsport: { particleKey: 'Mud_Bomb_Hit' }, // mud flung everywhere — `Mud.None` is a 2-frame speck
    nightshade: { damageRule: 'fixed', particleKey: 'Spite' }, // the frightening mirage
    silverwind: { particleKey: 'Gust.None' }, // the white whirlwind, one layer
};

/**
 * Explorers of Sky's cringe chance for every flinch move it has, in percent.
 * Mainline's are not EoS's: the dex gives Fake Out 100% (its first-turn rule
 * never runs here), and a faster Fake Out user kept its target cringed every
 * turn. Read from the ROM's constants as pmdsky-debug names them
 * (`symbols/overlay10.yml`, the `*_CRINGE_CHANCE` rows; which moves share
 * one is in `symbols/overlay29/move_effects.yml`, `DoMoveDamageCringe10/20/30`).
 * Bulbapedia's move pages give only Headbutt's 25%, which agrees.
 *
 * A dex flinch move missing here is one EoS never had (Upper Hand, Zing Zap,
 * Mountain Gale, Icicle Crash …), and `secondaryChance` (turn-system's
 * `secondary-chance.ts`) holds it to
 * `BALANCE.nonEosCringeChanceCap`. `cringe-moves.spec.ts` fails when a dex
 * flinch move that IS in EoS (it has an EoS PP row) is missing a chance.
 */
const EOS_CRINGE_PERCENT: Readonly<Record<string, number>> = {
    fakeout: 35, // FAKE_OUT_CRINGE_CHANCE
    // ROCK_SLIDE_CRINGE_CHANCE (DoMoveDamageCringe30)
    rockslide: 30,
    astonish: 30,
    ironhead: 30,
    darkpulse: 30,
    airslash: 30,
    zenheadbutt: 30,
    dragonrush: 30,
    waterfall: 30, // WATERFALL_CRINGE_CHANCE
    snore: 30, // SNORE_CRINGE_CHANCE
    headbutt: 25, // HEADBUTT_CRINGE_CHANCE
    skyattack: 25, // SKY_ATTACK_CRINGE_CHANCE
    firefang: 25, // FIRE_FANG_CRINGE_CHANCE
    icefang: 25, // ICE_FANG_CRINGE_CHANCE
    thunderfang: 25, // THUNDER_FANG_CRINGE_CHANCE
    // BITE_CRINGE_CHANCE (DoMoveDamageCringe20)
    bite: 20,
    needlearm: 20,
    stomp: 20,
    rollingkick: 20,
    // EXTRASENSORY_CRINGE_CHANCE (DoMoveDamageCringe10)
    extrasensory: 10,
    hyperfang: 10,
    boneclub: 10,
    twister: 10, // TWISTER_CRINGE_CHANCE
};

/** The ids of the moves EoS has a cringe chance for (`EOS_CRINGE_PERCENT`). */
export const EOS_CRINGE_MOVES: readonly string[] = Object.keys(EOS_CRINGE_PERCENT);

/**
 * Known PMD move overrides: the hand-written rows with each EoS cringe
 * chance laid on its move's `pmdEffectChance`.
 */
export const PMD_MOVE_OVERRIDES: Record<string, PMDMoveOverride> = { ...HAND_OVERRIDES };
for (const [id, cringe] of Object.entries(EOS_CRINGE_PERCENT)) {
    const row = PMD_MOVE_OVERRIDES[id];
    PMD_MOVE_OVERRIDES[id] = { ...row, pmdEffectChance: { ...row?.pmdEffectChance, cringe } };
}

/** EoS variable-damage tables. HP and PP tiers are inclusive; weight ceilings
 * are exclusive. Keep the fixed-damage values distinct from move power.
 * Sources: https://bulbapedia.bulbagarden.net/wiki/Low_Kick_(move)#In_other_games
 * and the corresponding Flail, Crush Grip, Gyro Ball, Trump Card, Spit Up,
 * Magnitude, Return and Frustration pages (Explorers rows, not Rescue Team).
 */
export const PMD_VARIABLE_DAMAGE = {
    userHpScalars: [[0.25, 2], [0.5, 1.5], [Infinity, 1]],
    targetHpScalars: [[0.25, 25 / 256], [0.5, 51 / 256], [0.75, 0.5], [Infinity, 1]],
    weightScalars: [
        [20, 153 / 256], [30, 179 / 256], [40, 204 / 256], [50, 230 / 256],
        [60, 1], [70, 281 / 256], [80, 307 / 256], [200, 332 / 256], [Infinity, 358 / 256],
    ],
    halfSpeedScalar: 2,
    ppScalars: [[0.2, 2.5], [0.5, 2], [0.7, 1.5], [Infinity, 1]],
    maxStockpile: 3,
    punishmentMaxBoost: 10,
    neutralStatStage: 10,
    maxStatStage: 20,
    diggingScalar: 2,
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
    /** EoS: a flat 20 and a flat 30 damage (movelist.txt). */
    sonicBoomDamage: 20,
    dragonRageDamage: 30,
    /** Psywave: the user's level x (50 + 10n)% for n in 0..10, one draw per use (gen 4). */
    psywavePercents: [50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150],
    /** Super Fang / Nature's Madness / Ruination halve current HP; Guardian of Alola takes 3/4. */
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
} as const;
