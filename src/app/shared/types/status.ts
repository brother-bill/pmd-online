/**
 * The status conditions the engine models (design doc 07 §1, doc 30 §1.1).
 *
 * The first block is the AFFLICTION half — things done TO an entity. The
 * second is the DEFENSIVE half (G4a): states an entity puts on ITSELF, which
 * is why `STATUS_META[...].beneficial` exists — "is this Pokémon statused?"
 * means the afflictions only, and asking it of the whole array would make a
 * Reflect read as a debuff to the AI and the HUD. The third is the UTILITY
 * half (G4b): afflictions again, but ones that need to remember WHO did them
 * (or WHAT was locked), which is what `EntityStatus.data` carries. The fourth
 * (G4c) is the four the DEX could already describe — their volatiles were
 * mapped by nothing, so `move-support.ts` hid their moves; see `mapDexStatus`
 * for why that switch stays a whitelist now that they are in it.
 *
 * The fifth (G4d) is the EXOTIC half of doc 30 §1.1's "not in StatusType"
 * list: states with no dex volatile to whitelist, so each needed its own
 * producer as well as its own state. Three ride a dex volatile after all
 * (`nightmare`, `foresight`, `magnetrise` — they were simply unmapped), one
 * is a move the resolver branches by name (Rest → `napping`), and the rest
 * are produced by ITEMS and ABILITIES this ticket wired: a Blinker Seed, an
 * Invisify Orb, Grimy Food, Run Away and Stench. Two of doc 30's ten are
 * still absent on purpose — see `UNMODELLED_STATUSES` in the wiki for which
 * and why.
 *
 * The sixth is the three G4d's audit of the shipped move descriptions named
 * and left unbuilt: Whiffer, Sleepless and Embargo. Each has a MOVE for a
 * producer — Embargo off its dex volatile, the other two off
 * `MOVE_INFLICTED_STATUSES` in move-support.ts, because Smokescreen's dex
 * entry is a stat drop, Uproar's is an attack and Worry Seed's is an
 * ability swap, and none of those is what Explorers of Sky does.
 *
 * The seventh is the self and team states of the withheld status moves
 * (dungeon moves 1/2): each one is the Explorers of Sky status its move
 * gives (Enduring, Focus Energy, Aqua Ring, Wish, Sure Shot, Set Damage,
 * Lucky Chant, Decoy), produced off a dex volatile where the dex has one and off
 * `MOVE_INFLICTED_STATUSES` in move-support.ts where it does not.
 *
 * The eighth is the foe-facing half (dungeon moves 2/2): Paused, Heal Block,
 * Gastro Acid and Destiny Bond, the Explorers of Sky statuses Imprison, Heal
 * Block, Gastro Acid and Destiny Bond lay on an ENEMY. Every one is an
 * affliction, laid off `MOVE_INFLICTED_STATUSES` or a mapped dex volatile.
 *
 * The ninth is the team guards of doc 83 §3.14 (Wide Guard, Quick Guard,
 * Crafty Shield, Mat Block): moves Explorers of Sky never had, each laid on
 * the user and its team in the room, each turning away one kind of move
 * the way Protect turns away every kind. What each holds against is
 * `guardHolds` in `move-rules/protection.ts`.
 *
 * The tenth is the two the lookalike seeds give (doc 06 §3.12, #6643), each
 * with that seed as its only producer: Dropeye (the Dropeye Seed) and Slip
 * (the Slip Seed).
 *
 * The eleventh is Charged (#6486, part 21), the main series' Charge effect,
 * whose producers are two ABILITIES, Wind Power and Electromorphosis. The
 * move Charge still only raises a stage (its own audit's business).
 *
 * The twelfth is Shell Trap's trap (doc 83 §3.15), a reactive state beside
 * Counter's three that answers with a strike of its move instead of a share
 * of the hit.
 *
 * Wide Open (doc 83 §3.11) is the drawback Glaive Rush lays on its own user
 * when it lands, the dex's `self.volatileStatus` (`MoveMechanicFields.
 * selfStatus`): until the holder's next turn, every strike on it hits and
 * deals double damage.
 *
 * Grounded (doc 83 §3.11) is what Smack Down and Thousand Arrows lay, the
 * dex's top-level `smackdown` volatile: a Flying type, a Levitate holder or
 * a Magnet Rise floater is held on the ground, so Ground-type moves reach
 * it. Nothing that already stands on the ground can take it.
 *
 * Vital Throw and Enraged (doc 83 §3.15) are the Explorers of Sky states of
 * the moves Vital Throw and Rage: the user wears each for some turns, and
 * what hits it meanwhile sets it off.
 *
 * The last six are the guards the cure berries leave on whoever ate one
 * (doc 07 §6), one per berry: what each keeps off is `BERRY_GUARDS`
 * (`shared/lib/berry-guards`).
 */
export type StatusType =
    | 'sleep'
    | 'poison'
    | 'badPoison'
    | 'burn'
    | 'paralysis'
    | 'freeze'
    | 'confusion'
    | 'yawn'
    | 'cringe'
    | 'recharging'
    | 'petrified'
    /**
     * Held in place (Bind, Wrap, Sand Tomb, Spider Web, Arena Trap …): cannot
     * WALK. Attacks, moves, items and throws all still work (EoS).
     */
    | 'immobilized'
    /** Protect family: no damage and no move-inflicted status, 1-2 turns. */
    | 'protect'
    /** Physical damage taken is halved. */
    | 'reflect'
    /** Special damage taken is halved. */
    | 'lightScreen'
    /** No NEW major status may be applied. */
    | 'safeguard'
    /** Foes cannot lower the holder's stat stages. */
    | 'mist'
    /** Leech Seed: HP bleeds to the seeder while it stays close (`sourceId`). */
    | 'leechSeed'
    /** Ghost Curse: a timed bleed the caster paid its own HP to lay. */
    | 'curse'
    /** Taunt: damaging moves only — every status move is refused. */
    | 'taunt'
    /** Encore: forced to repeat `data.moveName` until it expires. */
    | 'encore'
    /** Infatuation: an opposite-gender foe skips half its turns (`sourceId`). */
    | 'infatuation'
    /** Ingrain: rooted to the tile — cannot walk or be warped, regains HP. */
    | 'ingrain'
    /** Perish Song: a countdown every hearer shares; at zero, it faints. */
    | 'perishSong'
    /** Torment: whatever the holder last cast is refused — never twice running. */
    | 'torment'
    /** Disable: one named move (`data.moveName`) sealed for a few turns. */
    | 'disable'
    /** Napping (Rest): asleep, and wakes whole — full HP, nothing wrong. */
    | 'napping'
    /** Nightmare: asleep and bleeding; it does not wake until the dream ends. */
    | 'nightmare'
    /** Blinker: sees one tile around itself, and no map at all. */
    | 'blinker'
    /** Terrified: too frightened to attack — status moves only. */
    | 'terrified'
    /** Muzzled: cannot eat. Belly keeps falling; the bag's food is no answer. */
    | 'muzzled'
    /** Exposed: a Ghost that has been seen — no more walking through walls. */
    | 'exposed'
    /** Invisible: enemies cannot pick this one as a target. */
    | 'invisible'
    /** Magnet Rise: levitating — Ground-type moves pass underneath. */
    | 'magnetRise'
    /** Whiffer (Smokescreen): the holder's moves and swings mostly miss. */
    | 'whiffer'
    /** Sleepless (Uproar, Worry Seed): cannot fall asleep or grow drowsy. */
    | 'sleepless'
    /** Embargo: cannot use or throw items. Held items keep working. */
    | 'embargo'
    /** Counter (EoS): a physical move's damage goes back at its user. */
    | 'counter'
    /** Mirror Coat (EoS): an adjacent foe's special move comes back at it. */
    | 'mirrorCoat'
    /** Metal Burst (EoS): half of any adjacent hit goes back at the attacker. */
    | 'metalBurst'
    /**
     * Shell Trap (doc 83 §3.15): until its next turn, a physical hit from an
     * adjacent foe sets off the holder's Shell Trap at every foe around it.
     */
    | 'shellTrap'
    /**
     * Vital Throw (EoS): an adjacent foe whose physical hit the holder
     * survives is thrown into another foe.
     */
    | 'vitalThrow'
    /** Enraged (Rage, EoS): each time the holder is hurt, its Attack rises one stage. */
    | 'enraged'
    /** Enduring (Endure): a hit that would knock it out leaves it at 1 HP. */
    | 'enduring'
    /** Focus Energy (Focus Energy, Laser Focus): every move it lands is a critical hit. */
    | 'focusEnergy'
    /** Aqua Ring: a veil of water that heals a little every few turns. */
    | 'aquaRing'
    /** Wish: natural HP recovery runs at a few percent of max HP a turn. */
    | 'wish'
    /** Sure Shot (Lock-On, Mind Reader): its moves skip the accuracy roll. */
    | 'sureShot'
    /**
     * Set Damage (Future Sight, Doom Desire): every attack it lands deals a
     * set amount, typeless, whatever else applies (EoS).
     */
    | 'setDamage'
    /** Lucky Chant: critical hits cannot land on it. */
    | 'luckyChant'
    /** Decoy (Follow Me, Rage Powder): enemies in sight go for it first. */
    | 'followMe'
    /** Paused (Imprison): incapable of any action until it wears off. */
    | 'paused'
    /** Heal Block: no HP can be restored, natural recovery included. */
    | 'healBlock'
    /** Gastro Acid: its ability does nothing while this lasts. */
    | 'gastroAcid'
    /**
     * Destiny Bond: linked to the Pokémon that laid it (`sourceId`), so any
     * damage that Pokémon takes from a move is dealt to the holder as well.
     */
    | 'destinyBond'
    /** Wide Guard: moves that reach more than one tile's worth of bodies are turned away. */
    | 'wideGuard'
    /** Quick Guard: moves used from more than one tile away are turned away. */
    | 'quickGuard'
    /** Crafty Shield: status moves from other Pokémon are turned away. */
    | 'craftyShield'
    /** Mat Block: damaging moves from other Pokémon are turned away. */
    | 'matBlock'
    /**
     * Dropeye (Dropeye Seed, EoS): poor vision. The leader sees only the
     * hallway box around itself, even in a room, and keeps its map.
     */
    | 'dropeye'
    /** Slip (Slip Seed, EoS): the holder can walk on water. Not lava, not a chasm. */
    | 'slip'
    /** Charged (Wind Power, Electromorphosis): its next Electric-type move deals double damage. */
    | 'charged'
    /** Throat Chop: it cannot use sound-based moves (Sing, Growl, Hyper Voice) while this lasts. */
    | 'throatChop'
    /**
     * Wide Open (Glaive Rush, doc 83 §3.11): until its next turn, every
     * strike on it hits and deals double damage.
     */
    | 'wideOpen'
    /**
     * Grounded (Smack Down, Thousand Arrows, doc 83 §3.11): a body that
     * flies or floats is held on the ground, so Ground-type moves reach it.
     */
    | 'grounded'
    // The live type changes (doc 98), read through `liveTypes`.
    /** Soaked (Soak): pure Water while it lasts. */
    | 'soaked'
    /** Magic Powder: pure Psychic while it lasts. */
    | 'magicPowdered'
    /** Forest's Curse: Grass is added to its types. */
    | 'forestCursed'
    /** Trick-or-Treat: Ghost is added to its types. */
    | 'trickOrTreated'
    /** Discharged (Double Shock): the user spent its Electric type for the floor. */
    | 'discharged'
    /** Roosting (Roost): no Flying type until its next turn. */
    | 'roosting'
    // The cure berries' guards (doc 07 §6): `BERRY_GUARDS` says what each keeps off.
    /** Pecha Berry: cannot be poisoned. */
    | 'poisonGuard'
    /** Cheri Berry: cannot be paralyzed. */
    | 'paralysisGuard'
    /** Chesto Berry: cannot be put to sleep or made drowsy. */
    | 'sleepGuard'
    /** Rawst Berry: cannot be burned. */
    | 'burnGuard'
    /** Aspear Berry: cannot be frozen. */
    | 'freezeGuard'
    /** Lum Berry: all five of the above, and confusion. */
    | 'lumGuard';
