/**
 * Quick Chat vocabulary (doc 23): a CLOSED, i18n-keyed phrase set — the
 * chat everyone has, with nothing typeable. Content is data-only: adding a
 * phrase means a row here plus `story.quickchat.<group>.<id>` in the three
 * language packs. Rank tiers unlock extra rows via `unlocksPhrases` on
 * RankTier (rank.config.ts) — those list full phrase ids ('social.cheer') —
 * and the Play Yard prize wall sells three more (`YARD_PRIZES.phraseId`).
 */
export interface QuickChatPhrase {
    /** Id inside the group; the i18n key is story.quickchat.<group>.<id>. */
    id: string;
    /** In the base set unlocked with chat itself (false = rank-unlocked). */
    base: boolean;
}

export interface QuickChatGroup {
    id: 'context' | 'navigation' | 'combat' | 'items' | 'social';
    /** Group glyph — muted peers' Quick Chat renders as this glyph only. */
    glyph: string;
    phrases: readonly QuickChatPhrase[];
}

const p = (id: string, base = true): QuickChatPhrase => ({ id, base });

export const QUICK_CHAT_GROUPS: readonly QuickChatGroup[] = [
    {
        // Dungeon context row (doc 23 §5) — surfaced as the top row in-run
        id: 'context',
        glyph: '📍',
        phrases: [
            p('stairs-here'),
            p('wait'),
            p('follow-me'),
            p('ready'),
            p('not-yet'),
            p('rest-here'),
        ],
    },
    {
        id: 'navigation',
        glyph: '🧭',
        phrases: [
            p('over-here'),
            p('this-way'),
            p('wait-up'),
            p('go-ahead'),
            p('coming'),
            p('on-my-way'),
            p('im-lost'),
            p('hold-position'),
            p('lets-move-on'),
            p('explore-more'),
            p('back-to-town'),
            p('lets-split-up', false),
        ],
    },
    {
        id: 'combat',
        glyph: '⚔️',
        phrases: [
            p('attack'),
            p('help-me'),
            p('in-trouble'),
            p('watch-out'),
            p('focus-this-one'),
            p('low-hp'),
            p('healing-up'),
            p('boss-ahead'),
            p('monster-house'),
            p('retreat'),
            p('nice-hit', false),
            p('got-it', false),
        ],
    },
    {
        id: 'items',
        glyph: '🎒',
        phrases: [
            p('need-oran'),
            p('need-apple'),
            p('take-this'),
            p('item-here'),
            p('bag-full'),
            p('save-your-items'),
            p('found-something'),
            p('trap-here'),
            p('shop-visit'),
            p('sharing-loot', false),
        ],
    },
    {
        id: 'social',
        glyph: '💬',
        phrases: [
            p('hello'),
            p('goodbye'),
            p('thanks'),
            p('sorry'),
            p('yes'),
            p('no'),
            p('good-job'),
            p('no-problem'),
            p('one-moment'),
            p('im-back'),
            p('gotta-go'),
            p('welcome'),
            p('nice-to-meet-you'),
            p('lets-play-again', false),
            p('cheer', false),
            p('haha', false),
            // The Play Yard prize wall's phrases (doc 26 §5): bought with
            // play tickets, never rank-granted (`YARD_PRIZES.phraseId`).
            p('good-game', false),
            p('your-move', false),
            p('rematch', false),
        ],
    },
];

/** Full phrase id ('social.cheer') → its group; null when unknown. */
export function findQuickChatGroup(phraseId: string): QuickChatGroup | null {
    const groupId = phraseId.split('.')[0];
    const group = QUICK_CHAT_GROUPS.find(g => g.id === groupId);
    if (!group) return null;
    const inner = phraseId.slice(groupId.length + 1);
    return group.phrases.some(ph => ph.id === inner) ? group : null;
}

/** i18n key for a full phrase id — story.quickchat.<group>.<id>. */
export function quickChatKey(phraseId: string): string {
    return `story.quickchat.${phraseId}`;
}

/** All full ids in the base (chat-unlock) set. */
export function baseQuickChatIds(): string[] {
    return QUICK_CHAT_GROUPS.flatMap(g =>
        g.phrases.filter(ph => ph.base).map(ph => `${g.id}.${ph.id}`),
    );
}
