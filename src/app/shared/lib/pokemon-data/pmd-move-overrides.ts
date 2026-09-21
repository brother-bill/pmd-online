import type {
    PMDMoveRange,
    PMDMoveTarget,
    PMDAnimationType,
    PMDBeamShape,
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
    pmdPower?: number; // override basePower for PMD balance
    pmdAccuracy?: number; // override accuracy for PMD (0 = sure hit)
    pmdPp?: number; // override PP for PMD
    pmdDescription?: string; // PMD-authentic move description (preferred over @pkmn shortDesc)
}

/**
 * The subset of override fields populated by the generated EoS import
 * (pmd-move-data.generated.ts). It's the base layer beneath the hand-authored
 * PMD_MOVE_OVERRIDES — a hand override for the same move always wins.
 */
export type PMDMoveData = Pick<PMDMoveOverride, 'pmdPp' | 'pmdAccuracy' | 'pmdDescription'>;

/**
 * Known PMD move overrides. Keys are lowercased move IDs (@pkmn/data format).
 */
export const PMD_MOVE_OVERRIDES: Record<string, PMDMoveOverride> = {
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
    hydropump: { particleKey: 'Water_Spout_Up' },
    flamethrower: { particleKey: 'Flamethrower' },
    fireblast: { particleKey: 'Fire_Blast' },
    // Electric's `beamFallbackKey` is the Lightning beam (see the beam block
    // below) — inert while the authored `Spark` key still resolves.
    thunderbolt: { particleKey: 'Spark', beamFallbackKey: 'Lightning' }, // canon: around-1 burst, not a line!
    // Thunder is a strike from ABOVE: `Lightning`'s Body is a 128-tall
    // vertical bolt, and laying that along the hit line would draw lightning
    // flat on the floor. `column` drops it onto the target instead.
    thunder: { particleKey: 'Spark', beamKey: 'Lightning', beamShape: 'column' },
    icebeam: { particleKey: 'Aurora_Beam_Custom', animationType: 'beam', beamKey: 'Beam' },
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
    darkpulse: {
        particleKey: 'Dark_Pulse_Ranger', // canon: around-1 burst
        animationType: 'beam',
        beamKey: 'Beam',
    },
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

    // ─── Beams (doc 30 §3.3, A5) ───
    // `Beam` / `Beam_Pink` / `Beam_2` are the head-body-tail sheets from
    // `beam/manifest.json`, drawn from the attacker to the FURTHEST tile the
    // move reached. They sit UNDER whatever the particle resolves to rather
    // than replacing it — Signal Beam ships both, and the sheet is the
    // impact while the beam is the shot that carried it there. The four
    // entries above (Ice Beam, Hyper Beam, Solar Beam, Dark Pulse) are the
    // same rule, kept next to their existing particle lines.
    aurorabeam: { animationType: 'beam', beamKey: 'Beam' },
    signalbeam: { particleKey: 'Signal_Beam', animationType: 'beam', beamKey: 'Beam' },
    // Pink is the psychic/fairy variant of the same sheet.
    psybeam: { animationType: 'beam', beamKey: 'Beam_Pink' },
    flashcannon: { particleKey: 'Flash_Cannon', animationType: 'beam', beamKey: 'Beam' },
    dragonpulse: { particleKey: 'Dragon_Pulse_Ball', animationType: 'beam', beamKey: 'Beam' },
    waterpulse: { particleKey: 'Bubbles_Blue', animationType: 'beam', beamKey: 'Beam' },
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
    volttackle: { beamFallbackKey: 'Lightning' },
    zapcannon: { beamFallbackKey: 'Lightning' },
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

    // ─── Descriptions the EoS import gets wrong for this engine ───
    // The shipped EoS text for Disable reads "Afflicts the target with a
    // Paralysis status" — a transcription of the Explorers entry, where
    // Disable was re-pointed at an existing condition. Implementing THAT
    // would have given Thunder Wave a second name and added no state, so
    // Disable here is the mainline lock the dex volatile already describes
    // (doc 30 §1.1, G4c) and the description says what it does. This is the
    // one place a PMD description is overridden rather than transcribed.
    disable: {
        pmdDescription:
            'Seals the last move the target used. That one move cannot be chosen again until the seal wears off; everything else, and the regular attack, still work.',
    },

    // ─── Typeless moves ───
    struggle: {
        isTypeless: true,
        particleKey: 'Hit_Neutral',
    },
};
