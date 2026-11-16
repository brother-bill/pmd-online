import { MAX_NAME_LENGTH } from '../../../features/home/lib/home-snapshot';
import {
    DEFAULT_TEAM_NAME,
    TEAM_NAMED_FLAG,
    TEAM_NAME_MAX_LENGTH,
    checkTeamName,
    needsTeamNamePrompt,
} from './team-name';

/** Built from code points so no invisible character has to live in this file. */
const ch = (...codes: number[]) => String.fromCodePoint(...codes);

describe('checkTeamName', () => {
    it('trims, folds inner whitespace, and keeps the rest as typed', () => {
        expect(checkTeamName('  Team   Charm ')).toEqual({ ok: true, name: 'Team Charm' });
        expect(checkTeamName('Équipe Étoile')).toEqual({ ok: true, name: 'Équipe Étoile' });
        expect(checkTeamName('きゅうじょたい')).toEqual({ ok: true, name: 'きゅうじょたい' });
    });

    it('refuses an empty or whitespace-only name', () => {
        expect(checkTeamName('')).toEqual({ ok: false, reason: 'empty' });
        expect(checkTeamName('    ')).toEqual({ ok: false, reason: 'empty' });
    });

    it('caps at MAX_NAME_LENGTH after trimming — the home snapshot cap is the same number', () => {
        expect(TEAM_NAME_MAX_LENGTH).toBe(MAX_NAME_LENGTH);
        const longest = 'A'.repeat(TEAM_NAME_MAX_LENGTH);
        expect(checkTeamName(`  ${longest}  `)).toEqual({ ok: true, name: longest });
        expect(checkTeamName(`${longest}B`)).toEqual({ ok: false, reason: 'long' });
    });

    it('counts UTF-16 units, so an accepted name is never cut through an emoji on the wire', () => {
        const star = ch(0x1f31f);
        // 15 emoji = 30 units fits; 17 = 34 does not, though it is 17 "characters".
        const fits = star.repeat(15);
        const over = star.repeat(17);
        expect(checkTeamName(fits)).toEqual({ ok: true, name: fits });
        expect(checkTeamName(over)).toEqual({ ok: false, reason: 'long' });
        // The snapshot's cap is `slice(0, MAX_NAME_LENGTH)`: an accepted name
        // passes through it whole, whatever mix of letters and emoji it is.
        for (const name of [fits, `Team ${star.repeat(13)}`]) {
            expect(checkTeamName(name).ok).toBe(true);
            expect(name.slice(0, MAX_NAME_LENGTH)).toBe(name);
        }
        expect(checkTeamName(`A${fits}${star}`)).toEqual({ ok: false, reason: 'long' });
    });

    it('refuses control and bidi-override characters, and keeps a zero-width joiner', () => {
        expect(checkTeamName(`Team${ch(0)}`)).toEqual({ ok: false, reason: 'control' });
        // A pasted tab is a control character too, not whitespace to fold.
        expect(checkTeamName(`Team${ch(9)}Go`)).toEqual({ ok: false, reason: 'control' });
        expect(checkTeamName(`Team ${ch(0x202e)}maeT`)).toEqual({ ok: false, reason: 'control' });
        expect(checkTeamName(`${ch(0x2066)}Team`)).toEqual({ ok: false, reason: 'control' });
        // A family emoji is three people and two joiners.
        const family = ch(0x1f468, 0x200d, 0x1f469, 0x200d, 0x1f467);
        expect(checkTeamName(`Team ${family}`)).toEqual({ ok: true, name: `Team ${family}` });
    });

    it("refuses what Team Talk's word filter would bleep, and leaves an innocent word alone", () => {
        expect(checkTeamName('Team Fuck')).toEqual({ ok: false, reason: 'filtered' });
        expect(checkTeamName('Team Fuuuck')).toEqual({ ok: false, reason: 'filtered' });
        // Word-boundary matching: the filter's own Scunthorpe guard.
        expect(checkTeamName('Scunthorpe Rescue')).toEqual({ ok: true, name: 'Scunthorpe Rescue' });
    });
});

describe('needsTeamNamePrompt', () => {
    it('asks a save that still answers to the default, or to nothing', () => {
        expect(needsTeamNamePrompt({ teamName: DEFAULT_TEAM_NAME, storyFlags: {} })).toBe(true);
        expect(needsTeamNamePrompt({ teamName: '', storyFlags: {} })).toBe(true);
        expect(needsTeamNamePrompt({ teamName: '  ', storyFlags: undefined })).toBe(true);
    });

    it('never asks twice — keeping the default is an answer', () => {
        const asked = { [TEAM_NAMED_FLAG]: true };
        expect(needsTeamNamePrompt({ teamName: DEFAULT_TEAM_NAME, storyFlags: asked })).toBe(false);
    });

    it('never asks a team that already has a name of its own', () => {
        expect(needsTeamNamePrompt({ teamName: 'Team Charm', storyFlags: {} })).toBe(false);
    });
});
