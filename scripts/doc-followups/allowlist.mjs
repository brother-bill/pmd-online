/**
 * Blocks the doc-followups check (`check.mjs`, rule b) lets through although
 * they carry a marker word and no ticket id: the word is a NAME there, not
 * work left undone. The move-mechanics category `deferred`, say, is a fact
 * about the engine (moves whose effect lands on a later turn), and a sentence
 * about it says nothing about a follow-up.
 *
 * Each entry is `{ pattern, reason }`, and optionally `files` (app-relative
 * paths) to keep it to those docs. `pattern` is a string, matched anywhere in
 * the block's text case-insensitively, or a RegExp. Never an entry for work
 * that is undone: that is a bullet under the doc's `## Open items`, with its
 * ticket.
 *
 * @type {ReadonlyArray<{ pattern: string | RegExp, reason: string, files?: readonly string[] }>}
 */
export const DOC_FOLLOWUPS_ALLOWLIST = [
    {
        pattern: 'mechanic:deferred',
        reason: 'A move-mechanics category (`MOVE_MECHANIC_CATEGORIES`, `move-rules/deferred.ts`): moves whose effect lands on a later turn, not work left undone.',
    },
    {
        pattern: /\bdeferred (?:category|moves?)\b/i,
        reason: 'The same move-mechanics category named in prose.',
    },
    {
        pattern: 'deferred focus',
        reason: 'Chat focus moved after the current task (doc 23): a focus mechanism, not work left undone.',
        files: ['docs/design/23-chat.md'],
    },
    {
        pattern: /\bdeferred refusal\b|\brefusal is \*?deferred\b/i,
        reason: "A faint intent's refusal is parked host-side until the downed state clears (doc 39 §2.5): a protocol state, not work left undone.",
        files: ['docs/design/39-intent-reliability.md'],
    },
    {
        pattern: /\bPhase 2\b/,
        reason: "The finale's second phase (doc 71 §8, A4-5c; doc 13 §9, which designed it): Pecharunt's scripted room after the fight, and its `phase2.*` keys, not work left undone.",
        files: ['docs/design/71-act-4-playout.md', 'docs/design/13-story-and-narrative.md'],
    },
    {
        pattern: /\bdeferred it past\b/i,
        reason: 'A player who put a story beat off past `MAX_BEAT_DEFERRALS` (doc 35 §3): a push rule, not work left undone.',
        files: ['docs/design/35-story-campaigns-and-push.md'],
    },
];
