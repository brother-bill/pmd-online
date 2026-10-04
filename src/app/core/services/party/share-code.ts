/** Short party share codes (doc 10 §2 session lifecycle). Pure for tests. */

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I
export const SHARE_CODE_LENGTH = 6;

export function generateShareCode(rng: () => number = Math.random): string {
    let code = '';
    for (let i = 0; i < SHARE_CODE_LENGTH; i++) {
        code += CODE_ALPHABET[Math.floor(rng() * CODE_ALPHABET.length)];
    }
    return code;
}

/**
 * Repairs a code as a player types or pastes it: NFKC folds full-width
 * characters (an iOS or IME keyboard's ＱＫ７) to ASCII, case is ignored, and
 * spaces, dashes and other punctuation are dropped. Letters and digits are
 * never dropped — a 0, 1, O or I stays in and fails the alphabet check, so a
 * mistyped code is an explicit error rather than a different room.
 */
export function normalizeShareCode(input: string): string | null {
    const code = input
        .normalize('NFKC')
        .toUpperCase()
        .replace(/[^\p{L}\p{N}]/gu, '');
    if (code.length !== SHARE_CODE_LENGTH) return null;
    for (const ch of code) {
        if (!CODE_ALPHABET.includes(ch)) return null;
    }
    return code;
}
