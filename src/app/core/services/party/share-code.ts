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

export function normalizeShareCode(input: string): string | null {
    const code = input.trim().toUpperCase().replace(/[^A-Z2-9]/g, '');
    if (code.length !== SHARE_CODE_LENGTH) return null;
    for (const ch of code) {
        if (!CODE_ALPHABET.includes(ch)) return null;
    }
    return code;
}
