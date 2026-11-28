/**
 * The guardian template in a boss's own voice (#5072 R55).
 *
 * The owner likes the template joke ("You have come here to destroy me!" …
 * "PREPARE TO PERISH", then the life-savings chest), and asked for a subtle
 * twist on it for the bosses on the story's path that have no scene of their
 * own: Heatran, Cobalion and Victini by name, and the rest of the nine with
 * them. So the joke keeps its shape and its beats. A row here only swaps
 * some of its lines for that boss's own, and may add a plot note after the
 * savings line (`note.1`, `note.2`), and every line a row does not list is
 * the template's (`story.guardian.<slot>`).
 *
 * A voiced line is `story.guardian.voice.<dungeonId>.<slot>`, in all three
 * packs. Who says it does not change: a boss slot is the boss's, a hero slot
 * (`intro.3`, `intro.4`, `snap.2`, `snap.3`, `outro.1`, `outro.3`,
 * `chest.4`) the hero's, and the template stays party-agnostic (doc 13 §13
 * rule 4): no voiced line names the Partner.
 *
 * Each dungeon listed here gets a row in `BOSS_ENCOUNTERS` (`voicedRow`), on
 * both visits and with the template's one box of dots. A raid or the pit
 * still plays the plain short template: they borrow the dungeon's id, but
 * they are not its guardian.
 */

/** Every line of the template, in play order (`playBossIntro`, `playBossOutro`). */
export const GUARDIAN_TEMPLATE_SLOTS = [
    'intro.1',
    'intro.2',
    'intro.3',
    'intro.4',
    'snap.1',
    'snap.2',
    'snap.3',
    'snap.4',
    'snap.5',
    'snap.6',
    'snap.7',
    'outro.1',
    'outro.2',
    'outro.3',
    'outro.4',
    'chest.1',
    'chest.2',
    'chest.3',
    'chest.4',
] as const;

export type GuardianTemplateSlot = (typeof GUARDIAN_TEMPLATE_SLOTS)[number];

/**
 * The boss's plot notes: said after `outro.4`, before it turns into the
 * chest. The template has none, so a voice without them says nothing there.
 */
export const GUARDIAN_NOTE_SLOTS = ['note.1', 'note.2'] as const;

export type GuardianNoteSlot = (typeof GUARDIAN_NOTE_SLOTS)[number];

export type GuardianLineSlot = GuardianTemplateSlot | GuardianNoteSlot;

/** One boss's voice: the lines it says its own way. */
export interface GuardianVoice {
    /** The registry boss, for the dev reader and the spec that checks it. */
    readonly species: string;
    /** The slots this boss says its own way, in play order. */
    readonly lines: readonly GuardianLineSlot[];
}

/**
 * The voiced bosses, keyed by registry dungeon id. The nine on the story's
 * path (dungeons 28 to 45) whose first visit was the plain template.
 */
export const GUARDIAN_VOICES = {
    // The forge keeper, deaf from the magma: it mishears the hero into the
    // fight. Note: a graypatch stops at its fire (doc 13 §6, dungeon 28).
    'magma-cavern-pit': {
        species: 'Heatran',
        lines: ['intro.1', 'intro.2', 'snap.1', 'snap.4', 'snap.6', 'outro.2', 'outro.4', 'note.1', 'chest.4'],
    },
    // A harried parent who just got the little one to sleep. Note: the
    // little one is the Phione on the Miracle Sea (doc 13 §6, dungeon 33).
    'waterfall-pond': {
        species: 'Manaphy',
        lines: ['intro.1', 'intro.2', 'snap.1', 'snap.4', 'snap.6', 'outro.2', 'note.1'],
    },
    // The one who hands out wins, beaten by a team nobody picked (the act's
    // title). Note: Team Alakazam went north, and Charizard asked for a win.
    'final-maze': {
        species: 'Victini',
        lines: ['intro.1', 'intro.2', 'snap.1', 'snap.4', 'snap.7', 'outro.2', 'outro.4', 'note.1'],
    },
    // The Swords of Justice (doc 13 §6, dungeons 38 to 40), one note each.
    // Cobalion holds court. Note: three thieves asked to be judged.
    'mt-steel-depths': {
        species: 'Cobalion',
        lines: ['intro.1', 'intro.2', 'snap.1', 'snap.4', 'snap.5', 'snap.7', 'outro.2', 'outro.4', 'note.1'],
    },
    // Terrakion charges first. Note: it charged a graypatch, which never noticed.
    'great-canyon': {
        species: 'Terrakion',
        lines: ['intro.1', 'intro.2', 'snap.1', 'snap.4', 'outro.2', 'note.1'],
    },
    // Virizion is in a hurry. Note: it runs the prairie's quiet edges.
    'lush-prairie': {
        species: 'Virizion',
        lines: ['intro.1', 'intro.2', 'snap.1', 'snap.4', 'snap.7', 'outro.2', 'note.1'],
    },
    // The storm genies (doc 13 §6, dungeons 41, 42 and 45): two brothers who
    // each claim the win, and Landorus, who keeps the score.
    'sky-peak-pass': {
        species: 'Tornadus',
        lines: ['intro.1', 'intro.2', 'snap.1', 'snap.6', 'outro.2', 'note.1'],
    },
    'amp-plains': {
        species: 'Thundurus',
        lines: ['intro.1', 'intro.2', 'snap.1', 'snap.6', 'outro.2', 'note.1'],
    },
    // Note: the 96-year-old farmer of `genie-landsong` remembers the favor.
    'northern-desert': {
        species: 'Landorus',
        lines: ['intro.1', 'intro.2', 'snap.1', 'snap.4', 'outro.2', 'note.1', 'note.2'],
    },
} as const satisfies Readonly<Record<string, GuardianVoice>>;

export type GuardianVoiceId = keyof typeof GUARDIAN_VOICES;

/** The dungeon's voice, if it has one. */
export function guardianVoice(dungeonId: string): GuardianVoice | null {
    return (GUARDIAN_VOICES as Readonly<Record<string, GuardianVoice>>)[dungeonId] ?? null;
}

/**
 * A voiced line's key. Built from one `line` so the key has a single hole
 * (`i18n-keys.spec.ts` lists the family as every `<dungeonId>.<slot>` here,
 * `guardianVoiceLines()`).
 */
export function guardianVoiceKey(dungeonId: string, slot: GuardianLineSlot): string {
    const line = `${dungeonId}.${slot}`;
    return `story.guardian.voice.${line}`;
}

/** Every `<dungeonId>.<slot>` a voice says, in table order. */
export function guardianVoiceLines(): string[] {
    return Object.entries(GUARDIAN_VOICES as Readonly<Record<string, GuardianVoice>>).flatMap(([id, voice]) =>
        voice.lines.map(slot => `${id}.${slot}`),
    );
}

/** A voice bound to its dungeon, as the template cutscene reads it. */
export interface BoundGuardianVoice {
    readonly dungeonId: string;
    readonly voice: GuardianVoice;
}

/**
 * The key a template line plays: the boss's own when its voice lists the
 * slot, the template's otherwise. A note the voice does not list is null
 * (the template has no notes).
 */
export function guardianLineKey(slot: GuardianTemplateSlot, voice?: BoundGuardianVoice | null): string;
export function guardianLineKey(slot: GuardianLineSlot, voice?: BoundGuardianVoice | null): string | null;
export function guardianLineKey(slot: GuardianLineSlot, voice?: BoundGuardianVoice | null): string | null {
    if (voice?.voice.lines.includes(slot)) return guardianVoiceKey(voice.dungeonId, slot);
    return (GUARDIAN_NOTE_SLOTS as readonly string[]).includes(slot) ? null : `story.guardian.${slot}`;
}
