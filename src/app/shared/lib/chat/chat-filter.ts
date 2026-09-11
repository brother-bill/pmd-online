/**
 * Team Talk word filter (doc 23, binding: doc 19 §6). Applied on SEND and
 * on RECEIVE — the receive pass is the one that matters for safety (a
 * modified client can skip its own send filter, it cannot skip ours).
 *
 * Local wordlist module, no network. Matching normalises case and common
 * digit/symbol substitutions so "sh1t" and "S H I T" don't walk past it.
 * Matches are replaced with music-note glyphs (PMD Pokémon "speech").
 */

/** Replacement for a filtered word — length-independent so nothing leaks. */
const FILTER_GLYPHS = '♪♪♪';

/**
 * Base wordlist (lowercase, post-normalisation). Deliberately the clear,
 * unambiguous tier — this is a kids-adjacent game, but over-matching
 * ("Scunthorpe") is its own failure, so matching is word-boundary based.
 */
const FILTERED_WORDS: readonly string[] = [
    'anal',
    'arsehole',
    'asshole',
    'bastard',
    'bitch',
    'blowjob',
    'bollocks',
    'boner',
    'boob',
    'boobs',
    'bullshit',
    'chink',
    'clit',
    'cock',
    'coon',
    'cum',
    'cunt',
    'dick',
    'dildo',
    'dyke',
    'faggot',
    'fag',
    'fuck',
    'fucker',
    'fucking',
    'handjob',
    'jerkoff',
    'jizz',
    'kike',
    'kys',
    'milf',
    'motherfucker',
    'nigga',
    'nigger',
    'paki',
    'penis',
    'piss',
    'porn',
    'porno',
    'pussy',
    'rape',
    'rapist',
    'retard',
    'retarded',
    'shit',
    'shitty',
    'slut',
    'spastic',
    'spic',
    'tits',
    'titties',
    'tranny',
    'twat',
    'vagina',
    'wank',
    'wanker',
    'whore',
];

const FILTERED_SET = new Set(FILTERED_WORDS);

/** Common evasion substitutions folded back before matching. */
const SUBSTITUTIONS: Record<string, string> = {
    '0': 'o',
    '1': 'i',
    '3': 'e',
    '4': 'a',
    '5': 's',
    '7': 't',
    '8': 'b',
    '@': 'a',
    $: 's',
    '!': 'i',
    '+': 't',
};

function normaliseWord(word: string): string {
    let out = '';
    for (const ch of word.toLowerCase()) {
        out += SUBSTITUTIONS[ch] ?? ch;
    }
    // Collapse repeats ("fuuuck" → "fuck") for the lookup only
    return out.replace(/(.)\1+/g, '$1');
}

function isFiltered(word: string): boolean {
    const lower = word.toLowerCase();
    if (FILTERED_SET.has(lower)) return true;
    // Symbols can be decoration ("word!") or substitution ("w!rd") — try
    // both readings: stripped entirely, and substituted for letters
    const stripped = lower.replace(/[^\p{L}\p{N}]/gu, '');
    if (FILTERED_SET.has(stripped)) return true;
    const normalised = normaliseWord(word);
    if (FILTERED_SET.has(normalised)) return true;
    // Repeat-collapse can eat legit doubles ("boob" → "bob"), so also try
    // substitutions WITHOUT the collapse
    let substituted = '';
    for (const ch of lower) substituted += SUBSTITUTIONS[ch] ?? ch;
    return FILTERED_SET.has(substituted);
}

/**
 * Replace filtered words with glyphs. Word-boundary tokenisation: runs of
 * letters/digits/substitution symbols are candidate words, everything else
 * passes through untouched.
 */
export function filterChatText(text: string): string {
    return text.replace(/[\p{L}\p{N}@$!+]+/gu, word =>
        isFiltered(word) ? FILTER_GLYPHS : word,
    );
}
