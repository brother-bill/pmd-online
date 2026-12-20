import type {
    StoryChoice,
    StoryLine,
    StorySpeaker,
} from '../ui/dialog/story-text-dialog/story-text-dialog.component';
import type { PortraitCoat } from '../../../shared/lib/portraits/portrait-face';
import { starterHomeTheme } from '../../../shared/config/home/starter-home.config';

/** What the script needs to know about anyone who speaks. */
export interface StorySpeakerInfo {
    species: string;
    dexNo: number;
    /** Display name (species.<slug> i18n resolution already applied). */
    name: string;
    /** Roster anchor — set for cast members (doc 13 §13), absent for NPCs. */
    rosterId?: string;
    /** A cast member's coat — staged through `spriteVariantFor`. */
    shiny?: boolean;
    /**
     * An NPC's fixed coat (the purple TM Kecleon's '0001'), worn by the
     * portrait the way `npcVariant` dresses the sprite. Omit for the base coat.
     */
    variant?: PortraitCoat;
}

/**
 * A cast member as the box's speaker: a shiny one speaks with the shiny
 * portrait, the same coat `spriteVariantFor` draws their body in. Exported
 * for a line whose words are not one of our keys (a player's own story,
 * doc 90 §1.3), which `StoryScript` never builds.
 */
export function speakerOf(who: StorySpeakerInfo, emotion: string, castId?: string): StorySpeaker {
    const coat: PortraitCoat = { ...who.variant, ...(who.shiny ? { shiny: true } : {}) };
    return {
        dexNo: who.dexNo,
        name: who.name,
        emotion,
        ...(coat.shiny || coat.variantId ? { variant: coat } : {}),
        species: who.species,
        ...(castId ? { who: castId } : {}),
    };
}

/**
 * Who joins a chorus (`StoryScript.chorus`): the hero, the Partner, or
 * anyone else, with the cast id the scene knows them by (talk staging's
 * `who`, as `castLines` gives a lone speaker).
 */
export type StoryChorusMember = 'hero' | 'partner' | { who: StorySpeakerInfo; castId?: string };

/** The resolved story cast (structural twin of StoryStateService's cast). */
export interface StoryScriptCast {
    hero: StorySpeakerInfo;
    partner: StorySpeakerInfo;
}

/** The slice of TranslationService the script uses (keeps shared/ Angular-free). */
export interface StoryTranslator {
    instant(key: string, params?: object): unknown;
}

/** A species as a key segment: `Mr. Mime` → `mr-mime`. */
function speciesSlug(species: string): string {
    return species.toLowerCase().replace(/[^a-z0-9]+/g, '-');
}

/**
 * One species' variant of a line (doc 13 §13): the line's SIBLING,
 * `<key>_species_<slug>`. Never `<key>.species_<slug>`: a line's key is a
 * leaf, and a pack cannot hold a string and a child at one key (nor a key
 * segment with a dot in it, `flattenPack` in pmd-contracts).
 */
export function speciesVariantKey(key: string, species: string): string {
    return `${key}_species_${speciesSlug(species)}`;
}

/**
 * The Partner's garnish for one line, most specific first (doc 60 §2.1):
 * its own species, then the starter its line is named for
 * (`STARTER_HOME_FAMILIES`), so a Charizard partner still does the
 * Charmander bit and a Raichu or a Pichu the Pikachu one. The caller tries
 * each, then the plain line.
 */
export function partnerVariantKeys(key: string, species: string): string[] {
    const own = speciesVariantKey(key, species);
    const line = starterHomeTheme(species);
    const named = line ? speciesVariantKey(key, line) : own;
    return named === own ? [own] : [own, named];
}

/**
 * Keyed dialog pipeline (doc 14 §3): cutscene scripts pass i18n keys, this
 * resolves them with the standard params injected once ({{player}},
 * {{partner}} — doc 13 §14 rule 2). Partner lines try the species cute-
 * variant sibling first (`<key>_species_<slug>`, doc 13 §13) and fall back
 * to the base key. A missing key renders AS the key — authors see the gap
 * instead of a silent blank.
 */
export class StoryScript {
    private readonly params: Record<string, string>;

    constructor(
        private readonly trans: StoryTranslator,
        readonly cast: StoryScriptCast,
        extraParams: Record<string, string> = {},
    ) {
        this.params = {
            player: cast.hero.name,
            partner: cast.partner.name,
            ...extraParams,
        };
    }

    /**
     * The same cast with more params (doc 70 §14 item 9: `{{nib}}`, the name
     * the team gave Nib). The standard params stay; `extra` adds or overrides.
     */
    with(extra: Record<string, string>): StoryScript {
        return new StoryScript(this.trans, this.cast, { ...this.params, ...extra });
    }

    /** Resolve one key to prose (string result only; objects mean a bad key). */
    t(key: string, extra?: Record<string, string>): string {
        const value = this.trans.instant(key, { ...this.params, ...extra });
        return typeof value === 'string' ? value : key;
    }

    /**
     * An unattributed line (no portrait frame): narration, a stage
     * direction, a sound. A line somebody SAYS has a speaker, even one with
     * no face (`voice`).
     */
    narrator(key: string): StoryLine {
        return { text: this.t(key) };
    }

    /** The hero speaks (portrait + name from the live cast). */
    hero(key: string, emotion = 'Normal', extra?: Record<string, string>): StoryLine {
        return this.speak(this.cast.hero, key, emotion, extra, 'hero');
    }

    /** The Partner speaks — with the species cute-variant fallback (`partnerVariantKeys`). */
    partner(key: string, emotion = 'Normal', extra?: Record<string, string>): StoryLine {
        let text: string | null = null;
        for (const variantKey of partnerVariantKeys(key, this.cast.partner.species)) {
            const variant = this.trans.instant(variantKey, { ...this.params, ...extra });
            if (typeof variant === 'string' && variant !== variantKey) {
                text = variant;
                break;
            }
        }
        text ??= this.t(key, extra);
        return {
            text,
            speaker: speakerOf(this.cast.partner, emotion, 'partner'),
        };
    }

    /** Line builder for a fixed speaker (bosses, NPC teams, the Guildmaster). */
    as(
        who: StorySpeakerInfo,
    ): (key: string, emotion?: string, extra?: Record<string, string>) => StoryLine {
        return (key, emotion = 'Normal', extra) => this.speak(who, key, emotion, extra);
    }

    /**
     * Line builder for a voice with no single face: a crowd saying a word
     * together ("Everyone"), or a speaker the player cannot see yet who
     * still gets a name. `nameKey` is the i18n key of the name the box's tag
     * shows (and a screen reader announces); the face is the "?" portrait.
     *
     * Not for narration: a line nobody says (a stage direction, the place
     * described) stays `narrator`, with no portrait frame at all.
     */
    voice(nameKey: string): (key: string, extra?: Record<string, string>) => StoryLine {
        const name = this.t(nameKey);
        return (key, extra) => ({ text: this.t(key, extra), speaker: { name } });
    }

    /**
     * A line said by all of `members` at once, in unison (`StoryLine.chorus`,
     * doc 71 §7: the town's Lamp oath): one box, every face in a row, each in
     * its own coat, the line typed once, and the name "Everyone". Every face
     * wears `emotion`.
     */
    chorus(
        members: readonly StoryChorusMember[],
        key: string,
        emotion = 'Normal',
        extra?: Record<string, string>,
    ): StoryLine {
        return {
            text: this.t(key, extra),
            chorus: members.map(member =>
                member === 'hero' || member === 'partner'
                    ? speakerOf(this.cast[member], emotion, member)
                    : speakerOf(member.who, emotion, member.castId),
            ),
        };
    }

    /**
     * A choice attached to its prompt line (doc 14 §4). Option labels live
     * in the `<promptKey>-opt.<optionKey>` sibling subtree (a JSON key can't
     * hold both the prompt string and children). The dialog returns
     * { [id]: optionKey } for every choice made.
     */
    choice(
        id: string,
        promptKey: string,
        optionKeys: string[],
        speaker?: StorySpeakerInfo,
        emotion = 'Normal',
    ): StoryLine {
        const line = speaker ? this.speak(speaker, promptKey, emotion) : this.narrator(promptKey);
        const choice: StoryChoice = {
            id,
            options: optionKeys.map(optionKey => ({
                key: optionKey,
                label: this.t(`${promptKey}-opt.${optionKey}`),
            })),
        };
        return { ...line, choice };
    }

    private speak(
        who: StorySpeakerInfo,
        key: string,
        emotion: string,
        extra?: Record<string, string>,
        castId?: string,
    ): StoryLine {
        return {
            text: this.t(key, extra),
            speaker: speakerOf(who, emotion, castId),
        };
    }

}
