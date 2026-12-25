import {
    GUILD_EMBLEM_COLORS,
    GUILD_EMBLEM_SHAPES,
    GUILD_EMBLEM_SYMBOLS,
    GUILD_ERROR_CODES,
    GUILD_LIMITS,
    GUILD_ROLES,
    GuildEmblemSchema,
} from '@singularity/pmd-contracts';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { PmdRequestRefused } from '../../../../shared/lib/http/pmd-request';
import {
    DEFAULT_GUILD_EMBLEM,
    LAMPKEEPERS_EMBLEM,
    EMBLEM_COLOR_KEYS,
    EMBLEM_SHAPE_KEYS,
    EMBLEM_SYMBOL_KEYS,
    FOUND_BLOCK_KEYS,
    GUILD_NIGHT_CODES,
    GUILD_OUTCOME_KEYS,
    GUILD_ROLE_KEYS,
    canDemote,
    canEdit,
    canManage,
    canPromote,
    canRemove,
    checkGuildName,
    checkGuildTag,
    foundBlock,
    guildOutcomeOf,
    guildReportOutcomeOf,
    guildSettingsChange,
    type FoundFacts,
    type GuildRollErrorCode,
} from './guild-roll.model';

/** The Guild Roll's client-side rules (doc 87 §6), straight off the pure module. */

function refused(status: number | null, body: unknown = null, refusal: PmdRequestRefused['refusal'] = 'refused'): PmdRequestRefused {
    return { ok: false, refusal, status, body, headers: null, retryAfter: null };
}

describe('guild outcomes', () => {
    const night: readonly string[] = GUILD_NIGHT_CODES;
    const codes = Object.values(GUILD_ERROR_CODES).filter((code): code is GuildRollErrorCode => !night.includes(code));

    it('reads every guild error code as itself, from the message or a code field', () => {
        for (const code of codes) {
            expect(guildOutcomeOf(refused(409, { message: code }))).toBe(code);
            expect(guildOutcomeOf(refused(409, { code }))).toBe(code);
        }
    });

    it.each([
        ['online_banned', 'account-banned'],
        ['frozen', 'account-frozen'],
    ] as const)("reads a held account's 403 %s off its code, past the sentence in its message", (code, outcome) => {
        expect(guildOutcomeOf(refused(403, { code, message: 'a sentence for the log' }))).toBe(outcome);
    });

    it('reads the transport refusals the way the other api-time callers do', () => {
        expect(guildOutcomeOf(refused(null, null, 'offline'))).toBe('offline');
        expect(guildOutcomeOf(refused(null, null, 'timeout'))).toBe('unavailable');
        expect(guildOutcomeOf(refused(401, null, 'signed-out'))).toBe('signed-out');
        expect(guildOutcomeOf(refused(200, null, 'malformed'))).toBe('invalid-response');
        expect(guildOutcomeOf(refused(429, { message: 'ThrottlerException' }, 'rate-limited'))).toBe('rate-limited');
        expect(guildOutcomeOf(refused(503, null, 'unavailable'))).toBe('unavailable');
        // An api-time without the routes answers its own 404.
        expect(guildOutcomeOf(refused(404, { message: 'Cannot GET /api/pmd/guilds' }))).toBe('unavailable');
    });

    it('has a line for every outcome, each under story.guild_roll.outcome', () => {
        for (const code of codes) expect(GUILD_OUTCOME_KEYS[code], code).toBe(`story.guild_roll.outcome.${code}`);
        for (const [outcome, key] of Object.entries(GUILD_OUTCOME_KEYS)) expect(key).toBe(`story.guild_roll.outcome.${outcome}`);
    });

    it('reads a guild report with the player report refusals', () => {
        expect(guildReportOutcomeOf(refused(409, { message: 'already-reported' }))).toBe('already-reported');
        expect(guildReportOutcomeOf(refused(429, { message: 'report-limit' }, 'rate-limited'))).toBe('report-limit');
        expect(guildReportOutcomeOf(refused(429, null, 'rate-limited'))).toBe('rate-limited');
        expect(guildReportOutcomeOf(refused(404, { message: 'player-gone' }))).toBe('player-gone');
        expect(guildReportOutcomeOf(refused(400, { message: 'self-report' }))).toBe('unavailable');
        expect(guildReportOutcomeOf(refused(null, null, 'offline'))).toBe('offline');
        expect(guildReportOutcomeOf(refused(401, null, 'signed-out'))).toBe('signed-out');
    });
});

describe('who may found a Guild', () => {
    const NOW = Date.parse('2026-12-13T12:00:00Z');
    const ready: FoundFacts = { charter: true, rankTier: BALANCE.guildRoll.foundMinRankTier, inGuild: false, rejoinAvailableAt: null, now: NOW };

    it('needs the Charter and Silver rank first, then no guild and no rejoin wait', () => {
        expect(BALANCE.guildRoll.foundMinRankTier).toBe(3);
        expect(foundBlock(ready)).toBeNull();
        expect(foundBlock({ ...ready, charter: false })).toBe('charter');
        expect(foundBlock({ ...ready, charter: false, rankTier: 1 })).toBe('charter');
        expect(foundBlock({ ...ready, rankTier: 2 })).toBe('rank');
        expect(foundBlock({ ...ready, inGuild: true })).toBe('in-guild');
        expect(foundBlock({ ...ready, rejoinAvailableAt: '2026-12-14T00:00:00Z' })).toBe('rejoin-wait');
        // A wait that is over, or one the server sent unreadable, blocks nothing.
        expect(foundBlock({ ...ready, rejoinAvailableAt: '2026-12-13T11:00:00Z' })).toBeNull();
        expect(foundBlock({ ...ready, rejoinAvailableAt: 'soon' })).toBeNull();
        for (const [block, key] of Object.entries(FOUND_BLOCK_KEYS)) expect(key).toBe(`story.guild_roll.found.blocked.${block}`);
    });
});

describe('the name and tag the form sends', () => {
    it('trims the name and holds it to the contract rule', () => {
        expect(checkGuildName('  Lamp Bearers ')).toEqual({ ok: true, value: 'Lamp Bearers' });
        expect(checkGuildName('ab')).toEqual({ ok: false, reason: 'name-short' });
        expect(checkGuildName('x'.repeat(GUILD_LIMITS.nameMaxChars + 1))).toEqual({ ok: false, reason: 'name-long' });
        expect(checkGuildName('Lamp  Bearers')).toEqual({ ok: false, reason: 'name-not-allowed' });
        expect(checkGuildName('-Lamps')).toEqual({ ok: false, reason: 'name-not-allowed' });
        expect(checkGuildName("Rock & Roll's")).toEqual({ ok: true, value: "Rock & Roll's" });
    });

    it('takes a tag of 2 to 4 letters or digits', () => {
        expect(checkGuildTag(' LAMP ')).toEqual({ ok: true, value: 'LAMP' });
        expect(checkGuildTag('L1')).toEqual({ ok: true, value: 'L1' });
        expect(checkGuildTag('L')).toEqual({ ok: false, reason: 'tag-not-allowed' });
        expect(checkGuildTag('LAMPS')).toEqual({ ok: false, reason: 'tag-not-allowed' });
        expect(checkGuildTag('L-P')).toEqual({ ok: false, reason: 'tag-not-allowed' });
    });
});

describe('guildSettingsChange', () => {
    const now = { tag: 'LAMP', emblem: DEFAULT_GUILD_EMBLEM, openToNewPlayers: true };

    it('is null when nothing differs, an equal emblem included', () => {
        expect(guildSettingsChange(now, { ...now, emblem: { ...DEFAULT_GUILD_EMBLEM } })).toBeNull();
    });

    it('names only what differs, and the emblem whole', () => {
        expect(guildSettingsChange(now, { ...now, tag: 'LITE' })).toEqual({ tag: 'LITE' });
        expect(guildSettingsChange(now, { ...now, openToNewPlayers: false })).toEqual({ openToNewPlayers: false });
        const emblem = { ...DEFAULT_GUILD_EMBLEM, symbol: 'moon' as const };
        expect(guildSettingsChange(now, { ...now, emblem })).toEqual({ emblem });
        const asks = { ...now, joinWithoutAsking: false };
        expect(guildSettingsChange(asks, { ...asks, joinWithoutAsking: true })).toEqual({ joinWithoutAsking: true });
    });

    it('never names joining without asking when the form did not offer it', () => {
        expect(guildSettingsChange(now, now)).toBeNull();
        expect(guildSettingsChange({ ...now, joinWithoutAsking: true }, { ...now, tag: 'LITE' })).toEqual({ tag: 'LITE' });
    });
});

describe('what each role may do', () => {
    it('lets only the leader rename and edit', () => {
        expect(canEdit('leader')).toBe(true);
        for (const role of ['officer', 'member', null] as const) expect(canEdit(role)).toBe(false);
    });

    it('lets a leader or an officer manage, never a member', () => {
        expect(canManage('leader')).toBe(true);
        expect(canManage('officer')).toBe(true);
        expect(canManage('member')).toBe(false);
        expect(canManage(null)).toBe(false);
    });

    it('lets the leader remove anyone else, an officer members only, and nobody themselves', () => {
        for (const theirs of GUILD_ROLES) expect(canRemove('leader', theirs, false), theirs).toBe(true);
        expect(canRemove('officer', 'member', false)).toBe(true);
        expect(canRemove('officer', 'officer', false)).toBe(false);
        expect(canRemove('officer', 'leader', false)).toBe(false);
        expect(canRemove('member', 'member', false)).toBe(false);
        expect(canRemove('leader', 'leader', true)).toBe(false);
    });

    it('lets only the leader promote and demote', () => {
        expect(canPromote('leader', 'member', false)).toBe(true);
        expect(canPromote('leader', 'officer', false)).toBe(true);
        expect(canPromote('leader', 'leader', true)).toBe(false);
        expect(canPromote('officer', 'member', false)).toBe(false);
        expect(canDemote('leader', 'officer', false)).toBe(true);
        expect(canDemote('leader', 'member', false)).toBe(false);
        expect(canDemote('officer', 'officer', false)).toBe(false);
    });

    it('names every role', () => {
        for (const role of GUILD_ROLES) expect(GUILD_ROLE_KEYS[role]).toBe(`story.guild_roll.role.${role}`);
    });
});

describe('the emblem parts', () => {
    it('names every part the contract has, and the default is a valid emblem', () => {
        for (const shape of GUILD_EMBLEM_SHAPES) expect(EMBLEM_SHAPE_KEYS[shape]).toBe(`story.guild_roll.emblem.shape.${shape}`);
        for (const symbol of GUILD_EMBLEM_SYMBOLS) expect(EMBLEM_SYMBOL_KEYS[symbol]).toBe(`story.guild_roll.emblem.symbol.${symbol}`);
        for (const color of GUILD_EMBLEM_COLORS) expect(EMBLEM_COLOR_KEYS[color]).toBe(`story.guild_roll.emblem.color.${color}`);
        expect(GuildEmblemSchema.safeParse(DEFAULT_GUILD_EMBLEM).success).toBe(true);
    });

    it("draws the Lampkeepers' mark as a gold lantern in a navy ring, apart from the form's default", () => {
        expect(GuildEmblemSchema.safeParse(LAMPKEEPERS_EMBLEM).success).toBe(true);
        expect(LAMPKEEPERS_EMBLEM).toEqual({ shape: 'circle', symbol: 'beacon', primary: 'navy', secondary: 'gold' });
        // Nobody gets the mark without choosing it: the default is a shield.
        expect(DEFAULT_GUILD_EMBLEM.shape).not.toBe(LAMPKEEPERS_EMBLEM.shape);
    });
});
