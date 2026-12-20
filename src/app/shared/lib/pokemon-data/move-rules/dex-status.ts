import type { StatusType } from '../../../types/status';

/**
 * Map a mainline dex status or volatile id to the dungeon's status type, or
 * `null` for one the dungeon does not lay. Moved here from the status engine
 * (which re-exports it) so the move mechanics profile can say which status a
 * dex secondary lays without importing a feature.
 */
export function mapDexStatus(id: string): StatusType | null {
    switch (id) {
        case 'slp':
            return 'sleep';
        case 'psn':
            return 'poison';
        case 'tox':
            return 'badPoison';
        case 'brn':
            return 'burn';
        case 'par':
            return 'paralysis';
        case 'frz':
            return 'freeze';
        case 'confusion':
            return 'confusion';
        case 'flinch':
            return 'cringe';
        case 'partiallytrapped':
            return 'immobilized';
        case 'yawn':
            return 'yawn';
        // The G4b utility half (doc 30 §1.1). Mapping them HERE is what
        // unhides them: `isMoveImplemented` asks this function, the resolver
        // asks it for every status move's volatile, and the AI scores
        // whatever the resolver can apply — so Leech Seed, Taunt, Encore and
        // Attract become learnable, castable and scored in one line each,
        // with no move-name branch anywhere. (Curse and Substitute are the
        // two that can't: see move-support.ts.)
        case 'leechseed':
            return 'leechSeed';
        case 'taunt':
            return 'taunt';
        case 'encore':
            return 'encore';
        case 'attract':
            return 'infatuation';
        case 'curse':
            return 'curse';
        // The G4c four (doc 30 §1.1). Three of them had a dex volatile all
        // along and nothing here to name — which is exactly why this switch
        // is a WHITELIST: `isMoveImplemented` asks it, so an unmapped
        // volatile is a blocked move rather than a move that shrugs. Perish
        // Song is the one of the four that still can't ride this path: its
        // dex entry carries no volatile at all (it is an `onHitField`), so
        // it is whitelisted by name in move-support.ts with Curse and
        // Substitute.
        case 'ingrain':
            return 'ingrain';
        case 'torment':
            return 'torment';
        case 'disable':
            return 'disable';
        // The G4d three that ride a dex volatile (doc 30 §1.1). Like G4c's
        // Ingrain and Torment before them these needed no table and no name
        // anywhere: mapping the volatile here is what makes Nightmare,
        // Foresight, Odor Sleuth and Magnet Rise learnable, castable, scored
        // by the AI and applied by the generic status path, in one line each.
        // The other five exotics have no volatile to map — their producers
        // are items and abilities, which is why this switch does not grow
        // five more cases and `move-support.ts` gains no five more names.
        case 'nightmare':
            return 'nightmare';
        case 'foresight':
            return 'exposed';
        case 'magnetrise':
            return 'magnetRise';
        // Embargo is the one of the last three with a dex volatile, and the
        // shipped description agrees with it ("can't use items") — so it
        // maps, and Muzzled stays the narrower "cannot eat" it was built as.
        // Whiffer and Sleepless have none to map: see MOVE_INFLICTED_STATUSES.
        case 'embargo':
            return 'embargo';
        // Dungeon moves 2/2: the two foe states whose dex volatile is the EoS
        // status itself. Imprison and Destiny Bond also carry a volatile, but
        // the dex lays theirs on the USER and EoS lays its status on the
        // enemy, so they ride MOVE_INFLICTED_STATUSES and stay unmapped here.
        case 'healblock':
            return 'healBlock';
        case 'gastroacid':
            return 'gastroAcid';
        // Dungeon moves 1/2: the self states whose dex volatile is the EoS
        // status itself. Laser Focus is Focus Energy here (its only PMD game,
        // Rescue Team DX, makes the next move a critical hit; EoS's Focus
        // Energy makes every one), and Rage Powder is Follow Me's Decoy, which
        // is what Gates to Infinity made of it.
        case 'endure':
            return 'enduring';
        case 'focusenergy':
        case 'laserfocus':
            return 'focusEnergy';
        case 'aquaring':
            return 'aquaRing';
        case 'followme':
        case 'ragepowder':
            return 'followMe';
        // Smack Down and Thousand Arrows (doc 83 §3.11): the volatile both
        // lay on every landed hit holds a flier on the ground. The status
        // engine refuses it on a body that already stands there.
        case 'smackdown':
            return 'grounded';
        default:
            return null;
    }
}
