import {
    GUILD_EMBLEM_COLORS,
    GUILD_EMBLEM_SHAPES,
    GUILD_EMBLEM_SYMBOLS,
    GUILD_ERROR_CODES,
    GUILD_LIMITS,
    GuildTagSchema,
    PLAYER_REPORT_ERROR_CODES,
    isGuildNameAllowed,
    type FoundGuildRequest,
    type GuildEmblem,
    type GuildEmblemColor,
    type GuildEmblemShape,
    type GuildEmblemSymbol,
    type GuildErrorCode,
    type GuildRole,
    type GuildSummary,
    type UpdateGuildSettingsRequest,
} from '@singularity/pmd-contracts';
import { BALANCE } from '../../../../shared/config/balance.config';
import { accountHoldIn, type AccountHold } from '../../../../shared/lib/http/account-hold';
import type { PmdRequestRefused } from '../../../../shared/lib/http/pmd-request';

/**
 * The Guild Roll's rules on this side of the wire (doc 87 §6), Angular-free
 * so a spec reads them straight off: what a refusal says, who may found,
 * which name and tag the form sends, and what each role may do to another.
 * The rules themselves are the contract's (`guilds.ts` in
 * `@singularity/pmd-contracts`); nothing here is a second copy of a bound.
 *
 * Words: on screen a player guild is a "Guild"; the story guild is always
 * "the Lampkeepers' Guild", in full.
 */

// ─── Outcomes ───

/** Guild night's refusals (doc 102 §4, idea 7), which only its own routes give and this game does not call yet. */
export const GUILD_NIGHT_CODES = ['night-out-of-range', 'night-change-wait', 'night-changed'] as const;
export type GuildRollErrorCode = Exclude<GuildErrorCode, (typeof GUILD_NIGHT_CODES)[number]>;

/**
 * How a guild call ended, each a `story.guild_roll.outcome.*` line:
 *
 *  - `ok`: done.
 *  - a `GuildRollErrorCode`: api-time's own refusal (`guild-full`, `rejoin-wait` …).
 *  - `account-banned`, `account-frozen`: the account may not write to the
 *    roll now (`accountHoldIn`). Reading stays open.
 *  - `signed-out`: no account session, or one api-time refused (401).
 *  - `offline`: no answer at all.
 *  - `rate-limited`: a 429 that is not the guild routes' own code.
 *  - `invalid-response`: a 2xx this build cannot read.
 *  - `unavailable`: a 5xx, a timeout, a refusal this build does not know, or
 *    an api-time older than the routes.
 */
export type GuildOutcome =
    | 'ok'
    | GuildRollErrorCode
    | `account-${AccountHold}`
    | 'signed-out'
    | 'offline'
    | 'invalid-response'
    | 'unavailable';

const NIGHT_CODES: readonly string[] = GUILD_NIGHT_CODES;
const GUILD_CODES = new Set<string>(Object.values(GUILD_ERROR_CODES).filter(code => !NIGHT_CODES.includes(code)));

/** What a refused guild call means, read off api-time's answer. */
export function guildOutcomeOf(answer: PmdRequestRefused): GuildOutcome {
    if (answer.status === null) return answer.refusal === 'timeout' ? 'unavailable' : 'offline';
    if (answer.refusal === 'signed-out') return 'signed-out';
    if (answer.refusal === 'malformed') return 'invalid-response';
    const hold = accountHoldIn(answer.body);
    if (hold) return `account-${hold}`;
    const code = errorCode(answer.body);
    if (typeof code === 'string' && GUILD_CODES.has(code)) return code as GuildRollErrorCode;
    if (answer.status === 429) return GUILD_ERROR_CODES.rateLimited;
    return 'unavailable';
}

/** Every outcome's line. Literal keys, so `i18n-keys.spec.ts` holds each to a row. */
export const GUILD_OUTCOME_KEYS: Readonly<Record<GuildOutcome, string>> = {
    ok: 'story.guild_roll.outcome.ok',
    'guild-gone': 'story.guild_roll.outcome.guild-gone',
    'player-gone': 'story.guild_roll.outcome.player-gone',
    'request-gone': 'story.guild_roll.outcome.request-gone',
    'not-in-guild': 'story.guild_roll.outcome.not-in-guild',
    'name-not-allowed': 'story.guild_roll.outcome.name-not-allowed',
    'tag-not-allowed': 'story.guild_roll.outcome.tag-not-allowed',
    'self-target': 'story.guild_roll.outcome.self-target',
    'account-too-young': 'story.guild_roll.outcome.account-too-young',
    'not-permitted': 'story.guild_roll.outcome.not-permitted',
    'not-friends': 'story.guild_roll.outcome.not-friends',
    'not-request-recipient': 'story.guild_roll.outcome.not-request-recipient',
    'already-in-guild': 'story.guild_roll.outcome.already-in-guild',
    'name-taken': 'story.guild_roll.outcome.name-taken',
    'guild-full': 'story.guild_roll.outcome.guild-full',
    'officer-limit': 'story.guild_roll.outcome.officer-limit',
    'request-pending': 'story.guild_roll.outcome.request-pending',
    'request-limit': 'story.guild_roll.outcome.request-limit',
    'declined-for-good': 'story.guild_roll.outcome.declined-for-good',
    'rejoin-wait': 'story.guild_roll.outcome.rejoin-wait',
    'rename-cooldown': 'story.guild_roll.outcome.rename-cooldown',
    'night-out-of-range': 'story.guild_roll.outcome.night-out-of-range',
    'night-change-wait': 'story.guild_roll.outcome.night-change-wait',
    'night-changed': 'story.guild_roll.outcome.night-changed',
    'leader-must-hand-over': 'story.guild_roll.outcome.leader-must-hand-over',
    'role-unchanged': 'story.guild_roll.outcome.role-unchanged',
    'rate-limited': 'story.guild_roll.outcome.rate-limited',
    'account-banned': 'story.guild_roll.outcome.account-banned',
    'account-frozen': 'story.guild_roll.outcome.account-frozen',
    'signed-out': 'story.guild_roll.outcome.signed-out',
    offline: 'story.guild_roll.outcome.offline',
    'invalid-response': 'story.guild_roll.outcome.invalid-response',
    unavailable: 'story.guild_roll.outcome.unavailable',
};

/**
 * How a guild's Report went (`POST /pmd/players/report`, reason `guild`,
 * naming the guild's leader), each a `story.guild_roll.report.outcome.*`
 * line. The player report's own refusals, read the way the player card reads
 * them (`PlayerReportService`).
 */
export type GuildReportOutcome =
    | 'sent'
    | 'already-reported'
    | 'report-limit'
    | 'rate-limited'
    | 'player-gone'
    | 'signed-out'
    | 'offline'
    | 'unavailable';

export function guildReportOutcomeOf(answer: PmdRequestRefused): GuildReportOutcome {
    if (answer.status === null) return answer.refusal === 'timeout' ? 'unavailable' : 'offline';
    if (answer.refusal === 'signed-out') return 'signed-out';
    const code = errorCode(answer.body);
    if (answer.status === 429) return code === PLAYER_REPORT_ERROR_CODES.reportLimit ? 'report-limit' : 'rate-limited';
    if (code === PLAYER_REPORT_ERROR_CODES.alreadyReported) return 'already-reported';
    if (code === PLAYER_REPORT_ERROR_CODES.playerGone) return 'player-gone';
    return 'unavailable';
}

export const GUILD_REPORT_OUTCOME_KEYS: Readonly<Record<GuildReportOutcome, string>> = {
    sent: 'story.guild_roll.report.outcome.sent',
    'already-reported': 'story.guild_roll.report.outcome.already-reported',
    'report-limit': 'story.guild_roll.report.outcome.report-limit',
    'rate-limited': 'story.guild_roll.report.outcome.rate-limited',
    'player-gone': 'story.guild_roll.report.outcome.player-gone',
    'signed-out': 'story.guild_roll.report.outcome.signed-out',
    offline: 'story.guild_roll.report.outcome.offline',
    unavailable: 'story.guild_roll.report.outcome.unavailable',
};

/** api-time's refusal code: its body's `message` (or `code`). */
function errorCode(body: unknown): unknown {
    if (!body || typeof body !== 'object') return null;
    if ('message' in body) return body.message;
    return 'code' in body ? body.code : null;
}

// ─── Founding ───

/**
 * Whether the founding form is offered, and if not, why (each a
 * `story.guild_roll.found.blocked.*` line):
 *
 *  - `charter`: the Lampkeepers' Guild's Charter (`square.charter`) is not
 *    recovered yet.
 *  - `rank`: the team is below `BALANCE.guildRoll.foundMinRankTier`.
 *  - `in-guild`: the player already belongs to one.
 *  - `rejoin-wait`: they left or were removed less than a day ago.
 *
 * The server's own bar (an account at least a week old) is not knowable
 * here, so it is its refusal (`account-too-young`) that says it.
 */
export type FoundBlock = 'charter' | 'rank' | 'in-guild' | 'rejoin-wait';

export interface FoundFacts {
    charter: boolean;
    rankTier: number;
    inGuild: boolean;
    /** `MyGuildResponse.rejoinAvailableAt`. */
    rejoinAvailableAt: string | null;
    now: number;
}

/** Null when the player may found a guild now; otherwise the first thing in the way. */
export function foundBlock(facts: FoundFacts): FoundBlock | null {
    if (!facts.charter) return 'charter';
    if (facts.rankTier < BALANCE.guildRoll.foundMinRankTier) return 'rank';
    if (facts.inGuild) return 'in-guild';
    const rejoin = facts.rejoinAvailableAt === null ? Number.NaN : Date.parse(facts.rejoinAvailableAt);
    if (Number.isFinite(rejoin) && rejoin > facts.now) return 'rejoin-wait';
    return null;
}

export const FOUND_BLOCK_KEYS: Readonly<Record<FoundBlock, string>> = {
    charter: 'story.guild_roll.found.blocked.charter',
    rank: 'story.guild_roll.found.blocked.rank',
    'in-guild': 'story.guild_roll.found.blocked.in-guild',
    'rejoin-wait': 'story.guild_roll.found.blocked.rejoin-wait',
};

/** Why a name or tag the player typed is not sent, each a `story.guild_roll.found.refusal.*` line. */
export type GuildFieldRefusal = 'name-short' | 'name-long' | 'name-not-allowed' | 'tag-not-allowed';

export type GuildFieldCheck = { ok: true; value: string } | { ok: false; reason: GuildFieldRefusal };

/**
 * The name as it is sent: trimmed, then held to `isGuildNameAllowed` (its
 * length, its characters and the chat filter). The server checks the same
 * rule again and owns uniqueness (`name-taken`).
 */
export function checkGuildName(draft: string): GuildFieldCheck {
    const value = draft.trim();
    if (value.length < GUILD_LIMITS.nameMinChars) return { ok: false, reason: 'name-short' };
    if (value.length > GUILD_LIMITS.nameMaxChars) return { ok: false, reason: 'name-long' };
    return isGuildNameAllowed(value) ? { ok: true, value } : { ok: false, reason: 'name-not-allowed' };
}

/** The tag as it is sent: trimmed, 2–4 letters or digits, past the chat filter (`GuildTagSchema`). */
export function checkGuildTag(draft: string): GuildFieldCheck {
    const value = draft.trim();
    return GuildTagSchema.safeParse(value).success ? { ok: true, value } : { ok: false, reason: 'tag-not-allowed' };
}

export const GUILD_FIELD_REFUSAL_KEYS: Readonly<Record<GuildFieldRefusal, string>> = {
    'name-short': 'story.guild_roll.found.refusal.name-short',
    'name-long': 'story.guild_roll.found.refusal.name-long',
    'name-not-allowed': 'story.guild_roll.found.refusal.name-not-allowed',
    'tag-not-allowed': 'story.guild_roll.found.refusal.tag-not-allowed',
};

/**
 * api-time's refusal of what the form sent, as the form shows it: under the
 * field it is about (a taken or refused name, a refused tag), or beside the
 * submit button when it is about the player (`account-too-young`,
 * `rename-cooldown`, …) or the link.
 */
export interface GuildFormRefusal {
    readonly field: 'name' | 'tag' | null;
    readonly text: string;
}

/** Which field a refused form is about; null when it is about neither. */
export function guildFormRefusalField(outcome: GuildOutcome): GuildFormRefusal['field'] {
    switch (outcome) {
        case GUILD_ERROR_CODES.nameNotAllowed:
        case GUILD_ERROR_CODES.nameTaken:
            return 'name';
        case GUILD_ERROR_CODES.tagNotAllowed:
            return 'tag';
        default:
            return null;
    }
}

// ─── Editing ───

/** What the Edit page may change. The name has its own page and its own wait. */
export interface GuildEdit extends Pick<GuildSummary, 'tag' | 'emblem' | 'openToNewPlayers'> {
    /** Absent when api-time does not know the setting, and then never sent. */
    joinWithoutAsking?: boolean;
}

/** What the form hands back: a found's request, and the one setting founding does not ask about. */
export type GuildFormRequest = FoundGuildRequest & Pick<GuildEdit, 'joinWithoutAsking'>;

/**
 * What saving `edit` sends: the settings that differ from the guild's, so a
 * tag kept from before is not checked again; null when nothing does.
 */
export function guildSettingsChange(guild: GuildEdit, edit: GuildEdit): UpdateGuildSettingsRequest | null {
    const { shape, symbol, primary, secondary } = guild.emblem;
    const redrawn = edit.emblem.shape !== shape || edit.emblem.symbol !== symbol
        || edit.emblem.primary !== primary || edit.emblem.secondary !== secondary;
    const change: UpdateGuildSettingsRequest = {
        ...(edit.tag === guild.tag ? {} : { tag: edit.tag }),
        ...(redrawn ? { emblem: edit.emblem } : {}),
        ...(edit.openToNewPlayers === guild.openToNewPlayers ? {} : { openToNewPlayers: edit.openToNewPlayers }),
        ...(edit.joinWithoutAsking === undefined || edit.joinWithoutAsking === guild.joinWithoutAsking
            ? {}
            : { joinWithoutAsking: edit.joinWithoutAsking }),
    };
    return Object.keys(change).length === 0 ? null : change;
}

// ─── Roles ───

export const GUILD_ROLE_KEYS: Readonly<Record<GuildRole, string>> = {
    leader: 'story.guild_roll.role.leader',
    officer: 'story.guild_roll.role.officer',
    member: 'story.guild_roll.role.member',
};

/** A leader or an officer invites friends and answers applications. */
export function canManage(role: GuildRole | null): boolean {
    return role === 'leader' || role === 'officer';
}

/** The leader only: the name, the tag, the emblem and who is welcome. */
export function canEdit(role: GuildRole | null): boolean {
    return role === 'leader';
}

/** The leader removes anyone else; an officer removes members only. */
export function canRemove(mine: GuildRole | null, theirs: GuildRole, self: boolean): boolean {
    if (self) return false;
    if (mine === 'leader') return true;
    return mine === 'officer' && theirs === 'member';
}

/**
 * The leader only: a member becomes an officer, an officer becomes the leader
 * (and the leader an officer in their place).
 */
export function canPromote(mine: GuildRole | null, theirs: GuildRole, self: boolean): boolean {
    return !self && mine === 'leader' && theirs !== 'leader';
}

/** The leader only: an officer goes back to member. */
export function canDemote(mine: GuildRole | null, theirs: GuildRole, self: boolean): boolean {
    return !self && mine === 'leader' && theirs === 'officer';
}

// ─── The emblem's parts ───

/**
 * The form's first emblem: the hall's own lamp, gold on navy, on a SHIELD,
 * so nobody gets the Lampkeepers' mark (below) without choosing it.
 */
export const DEFAULT_GUILD_EMBLEM: GuildEmblem = { shape: 'shield', symbol: 'beacon', primary: 'navy', secondary: 'gold' };

/**
 * The Lampkeepers' Guild's own mark, the kit's first emblem: a lit lantern
 * in a ring (`docs/art/orders/2026-12-14-guild-emblem-parts.md`). Data, not
 * art: it is drawn from the same two parts as any guild's. A player guild
 * may pick the same four parts (no emblem is reserved); the story guild is
 * always named in full beside it.
 */
export const LAMPKEEPERS_EMBLEM: GuildEmblem = { shape: 'circle', symbol: 'beacon', primary: 'navy', secondary: 'gold' };

/** The Lampkeepers' mark's accessible name: the guild, not its parts. */
export const LAMPKEEPERS_EMBLEM_LABEL_KEY = 'story.guild_roll.lampkeepers-emblem';

export const EMBLEM_SHAPE_KEYS: Readonly<Record<GuildEmblemShape, string>> = {
    shield: 'story.guild_roll.emblem.shape.shield',
    circle: 'story.guild_roll.emblem.shape.circle',
    diamond: 'story.guild_roll.emblem.shape.diamond',
    hexagon: 'story.guild_roll.emblem.shape.hexagon',
    star: 'story.guild_roll.emblem.shape.star',
    pennant: 'story.guild_roll.emblem.shape.pennant',
    crest: 'story.guild_roll.emblem.shape.crest',
    lantern: 'story.guild_roll.emblem.shape.lantern',
};

export const EMBLEM_SYMBOL_KEYS: Readonly<Record<GuildEmblemSymbol, string>> = {
    beacon: 'story.guild_roll.emblem.symbol.beacon',
    flame: 'story.guild_roll.emblem.symbol.flame',
    leaf: 'story.guild_roll.emblem.symbol.leaf',
    drop: 'story.guild_roll.emblem.symbol.drop',
    bolt: 'story.guild_roll.emblem.symbol.bolt',
    star: 'story.guild_roll.emblem.symbol.star',
    moon: 'story.guild_roll.emblem.symbol.moon',
    sun: 'story.guild_roll.emblem.symbol.sun',
    wing: 'story.guild_roll.emblem.symbol.wing',
    paw: 'story.guild_roll.emblem.symbol.paw',
    gem: 'story.guild_roll.emblem.symbol.gem',
    compass: 'story.guild_roll.emblem.symbol.compass',
};

export const EMBLEM_COLOR_KEYS: Readonly<Record<GuildEmblemColor, string>> = {
    gold: 'story.guild_roll.emblem.color.gold',
    amber: 'story.guild_roll.emblem.color.amber',
    ember: 'story.guild_roll.emblem.color.ember',
    crimson: 'story.guild_roll.emblem.color.crimson',
    rose: 'story.guild_roll.emblem.color.rose',
    violet: 'story.guild_roll.emblem.color.violet',
    navy: 'story.guild_roll.emblem.color.navy',
    sky: 'story.guild_roll.emblem.color.sky',
    teal: 'story.guild_roll.emblem.color.teal',
    meadow: 'story.guild_roll.emblem.color.meadow',
    slate: 'story.guild_roll.emblem.color.slate',
    ivory: 'story.guild_roll.emblem.color.ivory',
};

/** The parts, in the contract's order: what the builder's pickers list. */
export const EMBLEM_PARTS = {
    shapes: GUILD_EMBLEM_SHAPES,
    symbols: GUILD_EMBLEM_SYMBOLS,
    colors: GUILD_EMBLEM_COLORS,
} as const;
