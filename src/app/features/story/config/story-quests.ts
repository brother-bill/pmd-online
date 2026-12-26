import type { Mission } from '@singularity/pmd-contracts';
import { KEEPSAKE_ITEMS } from '../../../shared/config/item-registry';
import { isRecord } from '../../../shared/lib/util/is-record';
import { migrateStoryRecord } from '../lib/story-record';
import type { QuestBoardId } from '../../../core/dialogs/bulletin-board.dialog';
import type { SpriteVariant } from '../../../shared/lib/sprites/sprite-variant';
import { rankQuestFlag } from '../../../shared/lib/rank/rank-rewards';
import { TM_KECLEON_COAT } from '../../../shared/config/shops/kecleon-shop.config';
import { jirachiDayBeat } from '../lib/jirachi-week';
import { KECLEON_MESSAGES_BEAT } from '../lib/campaigns/act2-epilogue.campaign';

/**
 * Hand-authored story questlines (design doc 05 §3), themed on the boss
 * lore established in doc 02 §4's mapping notes. Launch arcs cover the
 * early bands with seeds for the later ones; grow this file with content,
 * not code — the runtime below never needs to change for a new quest.
 */

/** A quest's dialogue line, as an i18n key under story.quest (never a sentence). */
export type StoryQuestLineKey = `story.quest.${string}.${'intro' | 'outro'}.${number}`;

/** A quest's title: an i18n key, `story.quest-title.<id>`, translated where it shows. */
export type StoryQuestTitleKey = `story.quest-title.${string}`;

export interface StoryQuestDef {
    id: string;
    titleKey: StoryQuestTitleKey;
    /** Prerequisites — all must hold before the quest appears. */
    requires: {
        dungeonCleared?: string;
        rankTier?: number;
        /** The quest claimed before this one, or every one of several (`prerequisiteQuests`). */
        quest?: string | readonly string[];
        /**
         * A story beat that must have played: a service-level id WITHOUT the
         * `spine.` prefix (`act1.tutorial`), the convention `availableNotices`
         * uses (`town/config/board-notices.ts`) and `StoryStateService` takes.
         */
        beat?: string;
        /**
         * A beat that must NOT have played, the same kind of id. The quest
         * is never offered once it has: a save on which the story already
         * told what the quest would tell (A3-4b's montage, before its return
         * jobs were board jobs).
         */
        notBeat?: string;
        /** A profile flag that must be set: a rank's quest waits on the one its tier writes (`rankQuestFlag`). */
        flag?: string;
    };
    /**
     * Shown when accepting (StoryTextDialog): i18n keys, one per box, named
     * `story.quest.<id>.intro.<n>` (`i18n-keys.spec.ts` holds them to it).
     */
    intro: StoryQuestLineKey[];
    /** Shown when claiming the reward; `story.quest.<id>.outro.<n>`. */
    outro: StoryQuestLineKey[];
    /** Objective payload — same runtime as daily missions (doc 05 §1). */
    mission: Pick<Mission, 'type' | 'dungeonId' | 'targetFloor' | 'client' | 'target'>;
    reward: { money: number; rp: number; item?: string };
    /**
     * An item the team is handed when it accepts the quest: the thing a
     * `deliver-item` job carries down to its client, which the story gives
     * rather than asks for (A3-4b's keepsakes). Equal to `mission.target`.
     * `StoryQuestService.accept` grants it, one per acceptance.
     */
    handsOver?: string;
    /** Profile story flags written on claim, in the payout's commit (doc 05 §3, doc 82 §6). */
    setsFlags: string[];
    /**
     * A story beat recorded on claim (`StoryQuestService.recordClaim`), as a
     * service-level id without the `spine.` prefix. It belongs to no
     * campaign, like `square.post-intro`, and is what lets a story scene's
     * gate (`evaluateGate`'s beat kind) wait on a claimed quest.
     */
    setsBeat?: string;
    /**
     * The board the quest is posted on: absent, the square's (and the Set
     * Out gate's, which offers what the square's board does). A place's own
     * board (`lastlight`, Kirlia's, doc 71 §15 item 16) is the only place
     * the quest is offered; once accepted it lists as any accepted job does.
     */
    board?: QuestBoardId;
    /**
     * The coat the mission's client wears on its floor, when the client is
     * one particular Pokémon with a coat of its own (the purple Kecleon
     * brother, `TM_KECLEON_COAT`). Absent: the species' base coat. Read by
     * `storyQuestClientVariant`, which the dungeon's client spawn calls.
     */
    clientVariant?: SpriteVariant;
}

/** The quests a quest waits on (`requires.quest`), as a list: empty, one or several. */
export function prerequisiteQuests(requires: StoryQuestDef['requires']): readonly string[] {
    const quest = requires.quest;
    if (quest === undefined) return [];
    return typeof quest === 'string' ? [quest] : quest;
}

/** The board a quest is posted on (`StoryQuestDef.board`, absent: the square's). */
export function storyQuestBoard(quest: Pick<StoryQuestDef, 'board'>): QuestBoardId {
    return quest.board ?? 'square';
}

/** A quest's title in the player's language, or undefined with no quest. */
export function storyQuestTitle(
    quest: StoryQuestDef | undefined,
    translate: (key: string) => string,
): string | undefined {
    return quest ? translate(quest.titleKey) : undefined;
}

function quest(def: StoryQuestDef): StoryQuestDef {
    return def;
}

/**
 * A3-4b (doc 70 §7): recorded by the claim of the last return job
 * (`return-shell`). Written out, not imported from `act3.campaign.ts`, as
 * the other quests' beats are; the spec holds it to the campaign.
 */
export const RETURN_TO_SENDER_BEAT = 'act3.return-to-sender';

/** A3-4b's return jobs, in the order they are posted, the shell's last. */
export const RETURN_TO_SENDER_QUEST_IDS = ['return-ribbon', 'return-kite-string', 'return-teacup', 'return-shell'] as const;

/**
 * The Kecleon board quest opens on Jirachi's day 2, "Kecleon's wish" (doc
 * 68 §2.6), the scene where the green brother wishes his brother would come
 * for dinner and Jirachi tells him to open that door himself. It is a key
 * beat of Movement 4, so every save plays it, in the square, days before
 * Movement 5 can open, which leaves the whole of the act to carry both
 * messages before the act card (`act2.complete`) and the dinner after it.
 */
export const KECLEON_MESSAGES_OPENS = jirachiDayBeat(2);

export const STORY_QUESTS: readonly StoryQuestDef[] = [
    // ─── Band 1: the Whismur siblings arc (Tiny Woods → Mt. Blaze) ───
    quest({
        id: 'whismur-lost-sibling',
        titleKey: 'story.quest-title.whismur-lost-sibling',
        requires: {},
        intro: [
            'story.quest.whismur-lost-sibling.intro.1',
            'story.quest.whismur-lost-sibling.intro.2',
        ],
        outro: [
            'story.quest.whismur-lost-sibling.outro.1',
            'story.quest.whismur-lost-sibling.outro.2',
        ],
        mission: { type: 'rescue', dungeonId: 'tiny-woods', targetFloor: 3, client: 'Whismur', target: 'Whismur' },
        reward: { money: 300, rp: 20, item: 'oran_berry' },
        setsFlags: ['whismur_arc_started'],
    }),
    quest({
        id: 'whismur-frosty-echo',
        titleKey: 'story.quest-title.whismur-frosty-echo',
        requires: { quest: 'whismur-lost-sibling' },
        intro: [
            'story.quest.whismur-frosty-echo.intro.1',
            'story.quest.whismur-frosty-echo.intro.2',
        ],
        outro: [
            'story.quest.whismur-frosty-echo.outro.1',
            'story.quest.whismur-frosty-echo.outro.2',
        ],
        mission: { type: 'find-item', dungeonId: 'frosty-forest', targetFloor: 4, client: 'Whismur', target: 'sitrus_berry' },
        reward: { money: 500, rp: 30 },
        setsFlags: ['whismur_arc_done'],
    }),

    // ─── Band 1: the rowdy rival gang (Mt. Thunder / Mt. Blaze) ───
    quest({
        id: 'poochyena-outlaw',
        titleKey: 'story.quest-title.poochyena-outlaw',
        // Zapdos (Lv 10) keeps the floor under this job. Mt. Thunder is open
        // from Tiny Woods on, so without this the board sends a team there
        // before the guild does (`ACT1_DESK_LEADS`: Frosty Forest first).
        requires: { dungeonCleared: 'frosty-forest' },
        intro: [
            'story.quest.poochyena-outlaw.intro.1',
            'story.quest.poochyena-outlaw.intro.2',
        ],
        outro: [
            'story.quest.poochyena-outlaw.outro.1',
            'story.quest.poochyena-outlaw.outro.2',
        ],
        mission: { type: 'defeat-outlaw', dungeonId: 'mt-thunder', targetFloor: 4, client: 'Magnemite', target: 'Poochyena' },
        reward: { money: 800, rp: 40 },
        setsFlags: ['magnezone_squad_intro'],
    }),
    quest({
        id: 'torchic-blaze-walk',
        titleKey: 'story.quest-title.torchic-blaze-walk',
        // Moltres keeps the summit: Bronze alone would send a team there
        // before the guild does (owner 2026-12-23).
        requires: { rankTier: 2, dungeonCleared: 'mt-thunder' },
        intro: [
            'story.quest.torchic-blaze-walk.intro.1',
            'story.quest.torchic-blaze-walk.intro.2',
        ],
        outro: [
            'story.quest.torchic-blaze-walk.outro.1',
            'story.quest.torchic-blaze-walk.outro.2',
        ],
        mission: { type: 'escort', dungeonId: 'mt-blaze', targetFloor: 4, client: 'Torchic' },
        reward: { money: 600, rp: 50, item: 'rawst_berry' },
        setsFlags: ['torchic_escorted'],
    }),

    // ─── Band 2: the lake guardians chain (Uxie → Mesprit → Azelf) ───
    quest({
        id: 'lake-guardians-1',
        titleKey: 'story.quest-title.lake-guardians-1',
        requires: {},
        intro: [
            'story.quest.lake-guardians-1.intro.1',
            'story.quest.lake-guardians-1.intro.2',
        ],
        outro: [
            'story.quest.lake-guardians-1.outro.1',
            'story.quest.lake-guardians-1.outro.2',
        ],
        mission: { type: 'find-item', dungeonId: 'foggy-forest', targetFloor: 5, client: 'Uxie', target: 'wonder_orb' },
        reward: { money: 1200, rp: 60 },
        setsFlags: ['lake_guardian_uxie'],
    }),
    quest({
        id: 'lake-guardians-2',
        titleKey: 'story.quest-title.lake-guardians-2',
        requires: { quest: 'lake-guardians-1' },
        intro: [
            'story.quest.lake-guardians-2.intro.1',
            'story.quest.lake-guardians-2.intro.2',
        ],
        outro: [
            'story.quest.lake-guardians-2.outro.1',
        ],
        mission: { type: 'escort', dungeonId: 'quicksand-cave', targetFloor: 4, client: 'Ralts' },
        reward: { money: 1500, rp: 70 },
        setsFlags: ['lake_guardian_mesprit'],
    }),
    quest({
        id: 'lake-guardians-3',
        titleKey: 'story.quest-title.lake-guardians-3',
        requires: { quest: 'lake-guardians-2' },
        intro: [
            'story.quest.lake-guardians-3.intro.1',
            'story.quest.lake-guardians-3.intro.2',
        ],
        outro: [
            'story.quest.lake-guardians-3.outro.1',
            'story.quest.lake-guardians-3.outro.2',
        ],
        mission: { type: 'defeat-outlaw', dungeonId: 'crystal-crossing', targetFloor: 5, client: 'Azelf', target: 'Sableye' },
        reward: { money: 2500, rp: 100, item: 'reviver_seed' },
        setsFlags: ['lake_guardian_azelf', 'lake_guardians_done'],
    }),

    // ─── Band 2 seed: the Cosmog line pays off at Solar Cave/Moonlit Courtyard ───
    quest({
        id: 'cosmog-first-light',
        titleKey: 'story.quest-title.cosmog-first-light',
        requires: { dungeonCleared: 'sky-tower', rankTier: 3 },
        intro: [
            'story.quest.cosmog-first-light.intro.1',
            'story.quest.cosmog-first-light.intro.2',
            'story.quest.cosmog-first-light.intro.3',
        ],
        outro: [
            'story.quest.cosmog-first-light.outro.1',
        ],
        mission: { type: 'escort', dungeonId: 'sky-peak-summit', targetFloor: 4, client: 'Cosmog' },
        reward: { money: 2000, rp: 80 },
        setsFlags: ['cosmog_found'],
    }),

    // ─── Act 3, A3-4b: return to sender (doc 70 §7, #6490) ───
    // Team Rascal's stash goes home, one keepsake per job, each job's text
    // the label Nib wrote on it (`{{nib}}`, the name A3-4a gave it). Posted
    // from A3-4a, all four on the square's board. Each is a `deliver-item`
    // job: the keepsake is handed over on acceptance and carried down to its
    // owner, and the claim is the owner's one-line payoff. Whiscash's shell
    // is last: it waits on the other three, and its claim records
    // `act3.return-to-sender`, the beat the chatter and Act 4 read. The beat
    // is trimmable (Q), so nothing in Act 3 waits on these jobs. A save that
    // saw the old square montage has already sent the stash home (`notBeat`).
    quest({
        id: 'return-ribbon',
        titleKey: 'story.quest-title.return-ribbon',
        requires: { beat: 'act3.nib', notBeat: RETURN_TO_SENDER_BEAT },
        intro: [
            'story.quest.return-ribbon.intro.1',
            'story.quest.return-ribbon.intro.2',
        ],
        outro: [
            'story.quest.return-ribbon.outro.1',
        ],
        mission: { type: 'deliver-item', dungeonId: 'tiny-woods', targetFloor: 3, client: 'Azurill', target: KEEPSAKE_ITEMS.ribbon },
        handsOver: KEEPSAKE_ITEMS.ribbon,
        reward: { money: 600, rp: 40 },
        setsFlags: ['act3_returned_ribbon'],
    }),
    quest({
        id: 'return-kite-string',
        titleKey: 'story.quest-title.return-kite-string',
        requires: { beat: 'act3.nib', notBeat: RETURN_TO_SENDER_BEAT },
        intro: [
            'story.quest.return-kite-string.intro.1',
            'story.quest.return-kite-string.intro.2',
        ],
        outro: [
            'story.quest.return-kite-string.outro.1',
        ],
        mission: { type: 'deliver-item', dungeonId: 'sky-tower', targetFloor: 4, client: 'Wingull', target: KEEPSAKE_ITEMS.kiteString },
        handsOver: KEEPSAKE_ITEMS.kiteString,
        reward: { money: 600, rp: 40 },
        setsFlags: ['act3_returned_kite_string'],
    }),
    quest({
        id: 'return-teacup',
        titleKey: 'story.quest-title.return-teacup',
        requires: { beat: 'act3.nib', notBeat: RETURN_TO_SENDER_BEAT },
        intro: [
            'story.quest.return-teacup.intro.1',
            'story.quest.return-teacup.intro.2',
        ],
        outro: [
            'story.quest.return-teacup.outro.1',
        ],
        mission: { type: 'deliver-item', dungeonId: 'foggy-forest', targetFloor: 4, client: 'Spinda', target: KEEPSAKE_ITEMS.teacup },
        handsOver: KEEPSAKE_ITEMS.teacup,
        reward: { money: 600, rp: 40 },
        setsFlags: ['act3_returned_teacup'],
    }),
    quest({
        id: 'return-shell',
        titleKey: 'story.quest-title.return-shell',
        requires: {
            beat: 'act3.nib',
            notBeat: RETURN_TO_SENDER_BEAT,
            quest: ['return-ribbon', 'return-kite-string', 'return-teacup'],
        },
        intro: [
            'story.quest.return-shell.intro.1',
            'story.quest.return-shell.intro.2',
        ],
        // The shell's lines and the pond's afterword from the montage this
        // replaces: Whiscash's half a name, Nib's hardest label, and the
        // question Giratina answers (A3-4d).
        outro: [
            'story.quest.return-shell.outro.1',
            'story.quest.return-shell.outro.2',
            'story.quest.return-shell.outro.3',
            'story.quest.return-shell.outro.4',
            'story.quest.return-shell.outro.5',
        ],
        mission: { type: 'deliver-item', dungeonId: 'wish-cave', targetFloor: 5, client: 'Whiscash', target: KEEPSAKE_ITEMS.shell },
        handsOver: KEEPSAKE_ITEMS.shell,
        reward: { money: 1000, rp: 60 },
        setsFlags: ['act3_returned_shell'],
        setsBeat: RETURN_TO_SENDER_BEAT,
    }),

    // ─── Act 2: the Kecleon brothers (doc 68 §1, §2.7 A2-5e) ───
    // `kecleon-messages`: neither brother will speak first, so the team
    // carries a message both ways. The green brother (provisions) sends
    // first, to the purple one (TMs) on a buying trip; the reply goes back
    // to the green one, who has gone foraging so as not to be at the stall
    // when his brother came home. The second claim records
    // `KECLEON_MESSAGES_BEAT`, and the dinner after the act card waits on it.
    quest({
        id: 'kecleon-messages-out',
        titleKey: 'story.quest-title.kecleon-messages-out',
        requires: { beat: KECLEON_MESSAGES_OPENS },
        intro: [
            'story.quest.kecleon-messages-out.intro.1',
            'story.quest.kecleon-messages-out.intro.2',
        ],
        outro: [
            'story.quest.kecleon-messages-out.outro.1',
            'story.quest.kecleon-messages-out.outro.2',
        ],
        mission: { type: 'deliver-item', dungeonId: 'mt-thunder', targetFloor: 4, client: 'Kecleon', target: 'apple_red' },
        reward: { money: 600, rp: 30 },
        setsFlags: ['kecleon_message_carried'],
        // The client is the purple brother: his coat, not the green one's.
        clientVariant: TM_KECLEON_COAT,
    }),
    quest({
        id: 'kecleon-messages-back',
        titleKey: 'story.quest-title.kecleon-messages-back',
        requires: { quest: 'kecleon-messages-out' },
        intro: [
            'story.quest.kecleon-messages-back.intro.1',
            'story.quest.kecleon-messages-back.intro.2',
        ],
        outro: [
            'story.quest.kecleon-messages-back.outro.1',
            'story.quest.kecleon-messages-back.outro.2',
        ],
        mission: { type: 'deliver-item', dungeonId: 'tiny-woods', targetFloor: 2, client: 'Kecleon', target: 'oran_berry' },
        reward: { money: 800, rp: 40 },
        setsFlags: ['kecleon_reply_carried'],
        setsBeat: KECLEON_MESSAGES_BEAT,
    }),

    // ─── Act 4: the Loyal Three ambush arc (Path dungeons) ───
    // Kirlia's, on Lastlight's own board from A4-2a, when Lampent lights the
    // lamp (doc 71 §15 item 16). The ids are the shipped ones, so a save that
    // took or claimed either before the move keeps it.
    quest({
        id: 'loyal-three-rumor',
        titleKey: 'story.quest-title.loyal-three-rumor',
        board: 'lastlight',
        requires: { beat: 'act4.lastlight' },
        intro: [
            'story.quest.loyal-three-rumor.intro.1',
            'story.quest.loyal-three-rumor.intro.2',
        ],
        outro: [
            'story.quest.loyal-three-rumor.outro.1',
            'story.quest.loyal-three-rumor.outro.2',
        ],
        mission: { type: 'find-item', dungeonId: 'rock-path', targetFloor: 3, client: 'Kirlia', target: 'apple_red' },
        reward: { money: 4000, rp: 120 },
        setsFlags: ['loyal_three_rumor'],
    }),
    quest({
        id: 'loyal-three-hunt',
        titleKey: 'story.quest-title.loyal-three-hunt',
        board: 'lastlight',
        requires: { quest: 'loyal-three-rumor' },
        intro: [
            'story.quest.loyal-three-hunt.intro.1',
            'story.quest.loyal-three-hunt.intro.2',
        ],
        outro: [
            'story.quest.loyal-three-hunt.outro.1',
            'story.quest.loyal-three-hunt.outro.2',
        ],
        mission: { type: 'defeat-outlaw', dungeonId: 'forest-path', targetFloor: 4, client: 'Kirlia', target: 'Krokorok' },
        reward: { money: 6000, rp: 150, item: 'joy_seed' },
        setsFlags: ['loyal_three_hunted'],
    }),

    // ─── Band 1: the roaming beasts arc (Raikou → Entei → Suicune) ───
    quest({
        id: 'beasts-thunder-relic',
        titleKey: 'story.quest-title.beasts-thunder-relic',
        // Raikou runs the field. Bronze opens it (`the-crater-dare`), and
        // the job waits for the birds all the same (owner 2026-12-23).
        requires: { dungeonCleared: 'mt-blaze' },
        intro: [
            'story.quest.beasts-thunder-relic.intro.1',
            'story.quest.beasts-thunder-relic.intro.2',
        ],
        outro: [
            'story.quest.beasts-thunder-relic.outro.1',
        ],
        mission: { type: 'find-item', dungeonId: 'lightning-field', targetFloor: 4, client: 'Growlithe', target: 'stun_seed' },
        reward: { money: 700, rp: 35 },
        setsFlags: ['beasts_arc_started'],
    }),
    quest({
        id: 'beasts-crater-rescue',
        titleKey: 'story.quest-title.beasts-crater-rescue',
        requires: { quest: 'beasts-thunder-relic' },
        intro: [
            'story.quest.beasts-crater-rescue.intro.1',
            'story.quest.beasts-crater-rescue.intro.2',
        ],
        outro: [
            'story.quest.beasts-crater-rescue.outro.1',
            'story.quest.beasts-crater-rescue.outro.2',
        ],
        mission: { type: 'rescue', dungeonId: 'deep-dark-crater', targetFloor: 4, client: 'Growlithe', target: 'Arcanine' },
        reward: { money: 900, rp: 45, item: 'rawst_berry' },
        setsFlags: ['beasts_arc_crater'],
    }),
    quest({
        id: 'beasts-north-wind',
        titleKey: 'story.quest-title.beasts-north-wind',
        requires: { quest: 'beasts-crater-rescue' },
        intro: [
            'story.quest.beasts-north-wind.intro.1',
            'story.quest.beasts-north-wind.intro.2',
        ],
        outro: [
            'story.quest.beasts-north-wind.outro.1',
            'story.quest.beasts-north-wind.outro.2',
        ],
        mission: { type: 'deliver-item', dungeonId: 'northwind-field', targetFloor: 5, client: 'Arcanine', target: 'heal_seed' },
        reward: { money: 1200, rp: 55, item: 'max_elixir' },
        setsFlags: ['beasts_arc_done'],
    }),

    // ─── Band 2: the Aegis Cave cipher (Regirock → Regice → Registeel) ───
    quest({
        id: 'regi-cipher-rock',
        titleKey: 'story.quest-title.regi-cipher-rock',
        requires: { rankTier: 2 },
        intro: [
            'story.quest.regi-cipher-rock.intro.1',
            'story.quest.regi-cipher-rock.intro.2',
        ],
        outro: [
            'story.quest.regi-cipher-rock.outro.1',
        ],
        mission: { type: 'find-item', dungeonId: 'aegis-cave-rock', targetFloor: 3, client: 'Baltoy', target: 'iron_thorn' },
        reward: { money: 1000, rp: 50 },
        setsFlags: ['regi_cipher_rock'],
    }),
    quest({
        id: 'regi-cipher-ice',
        titleKey: 'story.quest-title.regi-cipher-ice',
        requires: { quest: 'regi-cipher-rock' },
        intro: [
            'story.quest.regi-cipher-ice.intro.1',
            'story.quest.regi-cipher-ice.intro.2',
        ],
        outro: [
            'story.quest.regi-cipher-ice.outro.1',
        ],
        mission: { type: 'escort', dungeonId: 'aegis-cave-ice', targetFloor: 4, client: 'Claydol' },
        reward: { money: 1400, rp: 60 },
        setsFlags: ['regi_cipher_ice'],
    }),
    quest({
        id: 'regi-cipher-steel',
        titleKey: 'story.quest-title.regi-cipher-steel',
        requires: { quest: 'regi-cipher-ice' },
        intro: [
            'story.quest.regi-cipher-steel.intro.1',
            'story.quest.regi-cipher-steel.intro.2',
        ],
        outro: [
            'story.quest.regi-cipher-steel.outro.1',
            'story.quest.regi-cipher-steel.outro.2',
        ],
        mission: { type: 'defeat-outlaw', dungeonId: 'aegis-cave-steel', targetFloor: 4, client: 'Baltoy', target: 'Sableye' },
        reward: { money: 2000, rp: 80, item: 'iron' },
        setsFlags: ['regi_cipher_done'],
    }),
    quest({
        id: 'wish-maker-pilgrim',
        titleKey: 'story.quest-title.wish-maker-pilgrim',
        requires: { rankTier: 3 },
        intro: [
            'story.quest.wish-maker-pilgrim.intro.1',
            'story.quest.wish-maker-pilgrim.intro.2',
        ],
        outro: [
            'story.quest.wish-maker-pilgrim.outro.1',
            'story.quest.wish-maker-pilgrim.outro.2',
        ],
        mission: { type: 'deliver-item', dungeonId: 'wish-cave', targetFloor: 5, client: 'Shroomish', target: 'apple_red' },
        reward: { money: 1800, rp: 70, item: 'joy_seed' },
        setsFlags: ['wish_delivered'],
    }),

    // ─── Band 3: time, space, and nightmares (Silver) ───
    quest({
        id: 'temporal-echo',
        titleKey: 'story.quest-title.temporal-echo',
        requires: { rankTier: 4 },
        intro: [
            'story.quest.temporal-echo.intro.1',
            'story.quest.temporal-echo.intro.2',
        ],
        outro: [
            'story.quest.temporal-echo.outro.1',
        ],
        mission: { type: 'find-item', dungeonId: 'temporal-tower', targetFloor: 5, client: 'Bronzor', target: 'warp_seed' },
        reward: { money: 2600, rp: 90 },
        setsFlags: ['temporal_echo_fixed'],
    }),
    quest({
        id: 'nightmare-patient',
        titleKey: 'story.quest-title.nightmare-patient',
        requires: { rankTier: 4 },
        intro: [
            'story.quest.nightmare-patient.intro.1',
            'story.quest.nightmare-patient.intro.2',
        ],
        outro: [
            'story.quest.nightmare-patient.outro.1',
            'story.quest.nightmare-patient.outro.2',
        ],
        mission: { type: 'rescue', dungeonId: 'the-nightmare', targetFloor: 4, client: 'Audino', target: 'Munna' },
        reward: { money: 3000, rp: 100, item: 'sleep_seed' },
        setsFlags: ['nightmare_patient_saved'],
    }),
    quest({
        id: 'canyon-post',
        titleKey: 'story.quest-title.canyon-post',
        requires: { rankTier: 4 },
        intro: [
            'story.quest.canyon-post.intro.1',
            'story.quest.canyon-post.intro.2',
        ],
        outro: [
            'story.quest.canyon-post.outro.1',
            'story.quest.canyon-post.outro.2',
        ],
        mission: { type: 'deliver-item', dungeonId: 'great-canyon', targetFloor: 5, client: 'Pelipper', target: 'chesto_berry' },
        reward: { money: 2200, rp: 85 },
        setsFlags: ['canyon_letter_delivered'],
    }),

    // ─── Gold rank: the Friend Bow (owner 2026-12-23) ───
    // Opened by the first climb to Gold (`RankTier.opensQuest`), never by
    // holding the rank: a team that reached Gold before was given the bow.
    // The bow is the pay, so no money, and the least rank points a quest
    // pays. Lightning Field is open to every Gold team, whatever it has
    // cleared.
    quest({
        id: 'skitty-first-day',
        titleKey: 'story.quest-title.skitty-first-day',
        requires: { flag: rankQuestFlag('skitty-first-day') },
        intro: [
            'story.quest.skitty-first-day.intro.1',
            'story.quest.skitty-first-day.intro.2',
        ],
        outro: [
            'story.quest.skitty-first-day.outro.1',
            'story.quest.skitty-first-day.outro.2',
            'story.quest.skitty-first-day.outro.3',
        ],
        mission: { type: 'rescue', dungeonId: 'lightning-field', targetFloor: 3, client: 'Chansey', target: 'Skitty' },
        reward: { money: 0, rp: 20, item: 'friend_bow' },
        setsFlags: ['skitty_joined_guild'],
    }),

    // ─── Band 4: the storm genies (Gold) ───
    quest({
        id: 'genie-stormfront',
        titleKey: 'story.quest-title.genie-stormfront',
        requires: { rankTier: 5 },
        intro: [
            'story.quest.genie-stormfront.intro.1',
            'story.quest.genie-stormfront.intro.2',
        ],
        outro: [
            'story.quest.genie-stormfront.outro.1',
            'story.quest.genie-stormfront.outro.2',
        ],
        mission: { type: 'defeat-outlaw', dungeonId: 'amp-plains', targetFloor: 5, client: 'Maractus', target: 'Pawniard' },
        reward: { money: 4500, rp: 110 },
        setsFlags: ['genie_storm_broken'],
    }),
    quest({
        id: 'genie-landsong',
        titleKey: 'story.quest-title.genie-landsong',
        requires: { quest: 'genie-stormfront' },
        intro: [
            'story.quest.genie-landsong.intro.1',
            'story.quest.genie-landsong.intro.2',
        ],
        outro: [
            'story.quest.genie-landsong.outro.1',
            'story.quest.genie-landsong.outro.2',
        ],
        mission: { type: 'escort', dungeonId: 'northern-desert', targetFloor: 5, client: 'Sunflora' },
        reward: { money: 5000, rp: 120, item: 'protein' },
        setsFlags: ['genie_debt_collected'],
    }),
    quest({
        id: 'tao-embers',
        titleKey: 'story.quest-title.tao-embers',
        requires: { rankTier: 5 },
        intro: [
            'story.quest.tao-embers.intro.1',
            'story.quest.tao-embers.intro.2',
        ],
        outro: [
            'story.quest.tao-embers.outro.1',
            'story.quest.tao-embers.outro.2',
        ],
        mission: { type: 'find-item', dungeonId: 'wyvern-hill', targetFloor: 4, client: 'Deino', target: 'blast_seed' },
        reward: { money: 4000, rp: 110 },
        setsFlags: ['tao_ember_found'],
    }),

    // ─── Band 5+ seeds: island guardians and the moon (Ultra) ───
    quest({
        id: 'tapu-offering',
        titleKey: 'story.quest-title.tapu-offering',
        requires: { rankTier: 6 },
        intro: [
            'story.quest.tapu-offering.intro.1',
            'story.quest.tapu-offering.intro.2',
        ],
        outro: [
            'story.quest.tapu-offering.outro.1',
            'story.quest.tapu-offering.outro.2',
        ],
        mission: { type: 'deliver-item', dungeonId: 'electric-maze', targetFloor: 5, client: 'Oricorio', target: 'sitrus_berry' },
        reward: { money: 7000, rp: 130 },
        setsFlags: ['tapu_offering_made'],
    }),
    quest({
        id: 'moonlight-vigil',
        titleKey: 'story.quest-title.moonlight-vigil',
        requires: { rankTier: 6 },
        intro: [
            'story.quest.moonlight-vigil.intro.1',
            'story.quest.moonlight-vigil.intro.2',
        ],
        outro: [
            'story.quest.moonlight-vigil.outro.1',
            'story.quest.moonlight-vigil.outro.2',
        ],
        mission: { type: 'rescue', dungeonId: 'moonlit-courtyard', targetFloor: 5, client: 'Lunatone', target: 'Elgyem' },
        reward: { money: 8000, rp: 140, item: 'luminous_orb' },
        setsFlags: ['moonlight_vigil_done'],
    }),
    quest({
        id: 'ruin-treasures-warning',
        titleKey: 'story.quest-title.ruin-treasures-warning',
        requires: { rankTier: 7 },
        intro: [
            'story.quest.ruin-treasures-warning.intro.1',
            'story.quest.ruin-treasures-warning.intro.2',
            'story.quest.ruin-treasures-warning.intro.3',
        ],
        outro: [
            'story.quest.ruin-treasures-warning.outro.1',
            'story.quest.ruin-treasures-warning.outro.2',
        ],
        mission: { type: 'find-item', dungeonId: 'deep-dusk-forest', targetFloor: 5, client: 'Absol', target: 'doom_seed' },
        reward: { money: 10000, rp: 150, item: 'zinc' },
        setsFlags: ['ruin_ledger_recovered'],
    }),
];

/**
 * Has this save finished or skipped the tutorial rescue? Both record
 * `act1.tutorial` (the square's settle, `TutorialSkipService`), and a record
 * that predates the tutorial has it stamped by `migrateStoryRecord`, which
 * is why this reads through the migration rather than the flat flag. Takes
 * a profile's `story` as stored.
 */
export function tutorialSettled(story: object | null | undefined): boolean {
    return migrateStoryRecord(story).beats['spine.act1.tutorial'] === true;
}

/**
 * The beats a profile's `story` record has played, as service-level ids
 * without the `spine.` prefix: the set `availableStoryQuests` and
 * `availableNotices` read. Takes a profile's `story` as stored.
 */
export function storyBeatIds(story: object | null | undefined): ReadonlySet<string> {
    // A record newer than this client is passed through unread, so its
    // `beats` is not guaranteed to be a map.
    const beats: unknown = migrateStoryRecord(story).beats;
    if (!isRecord(beats)) return new Set();
    return new Set(
        Object.keys(beats)
            .filter(key => beats[key] === true)
            .map(key => (key.startsWith('spine.') ? key.slice('spine.'.length) : key)),
    );
}

/**
 * Quest availability (pure — spec'd): posted on this board, unlocked target,
 * prereqs met, untaken. `quests` is the catalog to filter, `STORY_QUESTS`
 * outside specs.
 */
export function availableStoryQuests(input: {
    /**
     * `tutorialSettled(profile.story)`. Until the tutorial rescue is finished
     * or skipped no story quest is offered: the first (the Whismur arc) is a
     * Tiny Woods rescue, and a save that owes the plea is only in town at
     * all with a party, or after a plea that could not be asked.
     */
    tutorialSettled: boolean;
    clearedIds: readonly string[];
    /** Dungeons the player may enter; unlike `clearedIds`, this includes new doors. */
    unlockedIds?: readonly string[];
    rankTier: number;
    storyFlags: Record<string, boolean>;
    /**
     * The beats played, as service-level ids without the `spine.` prefix
     * (`storyBeatIds(profile.story)`), for `requires.beat`.
     */
    beats: ReadonlySet<string>;
    claimedQuestIds: readonly string[];
    acceptedQuestIds: readonly string[];
    /**
     * The board asking (`StoryQuestDef.board`): a quest is offered on its own
     * board only. Absent: the square's, which the Set Out gate offers too.
     */
    board?: QuestBoardId;
}, quests: readonly StoryQuestDef[] = STORY_QUESTS): StoryQuestDef[] {
    const claimed = new Set(input.claimedQuestIds);
    const accepted = new Set(input.acceptedQuestIds);
    // Keep the pure helper friendly to pre-unlock callers while every runtime
    // surface passes the real unlock set. `clearedIds` is only a safe fallback
    // for old save/test adapters; it is never the story gate in production.
    const unlocked = new Set(input.unlockedIds ?? input.clearedIds);
    if (!input.tutorialSettled) return [];
    const board = input.board ?? 'square';
    const flagFor = (questId: string) =>
        quests.find(q => q.id === questId)?.setsFlags[0] ?? '';

    return quests.filter(questDef => {
        if (claimed.has(questDef.id) || accepted.has(questDef.id)) return false;
        if (storyQuestBoard(questDef) !== board) return false;
        if (!unlocked.has(questDef.mission.dungeonId)) return false;
        const r = questDef.requires;
        if (r.dungeonCleared && !input.clearedIds.includes(r.dungeonCleared)) return false;
        if (r.rankTier && input.rankTier < r.rankTier) return false;
        if (r.beat && !input.beats.has(r.beat)) return false;
        if (r.notBeat && input.beats.has(r.notBeat)) return false;
        if (r.flag && input.storyFlags[r.flag] !== true) return false;
        // A prerequisite quest counts once claimed (its first flag is set)
        return prerequisiteQuests(r).every(prior => {
            const flag = flagFor(prior);
            return claimed.has(prior) || (flag !== '' && input.storyFlags[flag] === true);
        });
    });
}

/** The story quest's mission payload as a runtime Mission (doc 05 §1). */
export function storyQuestToMission(questDef: StoryQuestDef): Mission {
    return {
        id: `story-${questDef.id}`,
        kind: 'story',
        type: questDef.mission.type,
        dungeonId: questDef.mission.dungeonId,
        targetFloor: questDef.mission.targetFloor,
        client: questDef.mission.client,
        target: questDef.mission.target,
        difficulty: Math.min(5, Math.max(1, Math.ceil(questDef.reward.rp / 40))) as 1 | 2 | 3 | 4 | 5,
        reward: questDef.reward,
    };
}

export function getStoryQuest(id: string): StoryQuestDef | undefined {
    return STORY_QUESTS.find(q => q.id === id);
}

/**
 * The coat a mission's client wears on its floor: the story quest's
 * `clientVariant` for a story mission (`story-<quest id>`), else none.
 */
export function storyQuestClientVariant(
    mission: Pick<Mission, 'id' | 'kind'>,
    quests: readonly StoryQuestDef[] = STORY_QUESTS,
): SpriteVariant | undefined {
    if (mission.kind !== 'story' || !mission.id.startsWith('story-')) return undefined;
    const id = mission.id.slice('story-'.length);
    return quests.find(q => q.id === id)?.clientVariant;
}
