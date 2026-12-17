import { Injectable, inject } from '@angular/core';
import { TranslateLoader } from '@ngx-translate/core';
import {
    OwnStorySuggestionPageSchema,
    STORY_SUGGESTION_ERRORS,
    STORY_SUGGESTION_LOCALES,
    SubmitStorySuggestionSchema,
    flattenPack,
    pmdStory,
    type FlatPack,
    type OwnStorySuggestion,
    type StorySuggestionLocale,
} from '@singularity/pmd-contracts';
import { firstValueFrom } from 'rxjs';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { ONLINE_FEATURES } from '../../../shared/lib/http/online-features';
import { pmdApiFetch } from '../../../shared/lib/http/pmd-api';
import { timeoutSignal } from '../../../shared/lib/util/timeout-signal';
import { sceneSuggestLines, type SuggestLine } from '../lib/scene-suggest-lines';
import { SCENE_LEDGER_SCRIPTS } from './scene-ledger.service';

/** A line's text in each locale, verbatim from the pack; null where the locale has no string. */
export type StorySuggestionTexts = Readonly<Record<StorySuggestionLocale, string | null>>;

/** What a player sends: one line, in one locale, and the new wording. */
export interface StorySuggestionDraft {
    key: string;
    locale: StorySuggestionLocale;
    /** The line as `texts(key)` gave it for `locale` (null for a missing translation). */
    current: string | null;
    text: string;
    /** An optional word to the reviewer. */
    note?: string;
}

/**
 * How a send ended. The dialog keys each one; none is English here.
 *
 * - `sent`: api-time has it, waiting for review (a second one for the same
 *   line replaces the first).
 * - `empty` / `unchanged` / `markup` / `invalid`: refused before sending
 *   (`SubmitStorySuggestionSchema`), or by api-time's 400 for the same reason.
 * - `signed-out`: no account (nothing sent; the caller keeps the text), or a
 *   401 the session could not be renewed for.
 * - `cap-reached` (403): the account's waiting suggestions are at the cap.
 * - `line-gone` (404): the key is not a line of `main`'s English.
 * - `line-changed` (409): this build's text is older or newer than `main`'s.
 * - `throttled` (429), `unavailable` (503: api-time cannot read the text).
 * - `failed`: no answer (network, timeout) or one nobody planned for.
 * - `unavailable-build`: a build with no server; nothing sent.
 */
export type StorySuggestionOutcome =
    | 'sent'
    | 'empty'
    | 'unchanged'
    | 'markup'
    | 'invalid'
    | 'signed-out'
    | 'cap-reached'
    | 'line-gone'
    | 'line-changed'
    | 'throttled'
    | 'unavailable'
    | 'failed'
    | 'unavailable-build';

/**
 * What `mine()` read.
 *
 * - `mine`: the player's own suggestions, every status, newest first.
 * - `guest`: nobody is signed in; nothing was asked.
 * - `failed`: no answer, an answer nobody planned for, or one the contract's
 *   schema refuses.
 * - `unavailable-build`: a build with no server; nothing was asked.
 */
export type OwnStorySuggestions =
    | { readonly kind: 'mine'; readonly items: readonly OwnStorySuggestion[] }
    | { readonly kind: 'guest' | 'failed' | 'unavailable-build' };

/**
 * How a withdraw ended. The dialog keys each one.
 *
 * - `withdrawn` (204): deleted; it no longer waits.
 * - `not-found` (404): no such suggestion of the player's (already gone).
 * - `reviewed` (409): approved or rejected meanwhile, so it stays.
 * - `signed-out`, `throttled` (429), `failed`, `unavailable-build`: as for a send.
 */
export type StorySuggestionWithdrawOutcome = 'withdrawn' | 'not-found' | 'reviewed' | 'signed-out' | 'throttled' | 'failed' | 'unavailable-build';

/** The routes, from their contract. */
const SUGGEST_PATH = pmdStory.pmdSubmitStorySuggestion.path;
const MINE_PATH = pmdStory.pmdListMyStorySuggestions.path;
const WITHDRAW_PATH = pmdStory.pmdWithdrawStorySuggestion.path;

const WITHDRAW_BY_STATUS: Readonly<Record<number, StorySuggestionWithdrawOutcome>> = {
    401: 'signed-out',
    404: 'not-found',
    409: 'reviewed',
    429: 'throttled',
};

/** The schema's refusals the dialog tells apart; any other issue is `invalid`. */
const REFUSALS: readonly (readonly [string, StorySuggestionOutcome])[] = [
    [STORY_SUGGESTION_ERRORS.empty, 'empty'],
    [STORY_SUGGESTION_ERRORS.unchanged, 'unchanged'],
    [STORY_SUGGESTION_ERRORS.markup, 'markup'],
];

const BY_STATUS: Readonly<Record<number, StorySuggestionOutcome>> = {
    401: 'signed-out',
    403: 'cap-reached',
    404: 'line-gone',
    409: 'line-changed',
    429: 'throttled',
    503: 'unavailable',
};

/**
 * Scene ledger suggestions (#6273): a player proposes a better wording for a
 * line of a scene they have seen, through api-time's
 * `POST /pmd/story/suggestions`. This is the one place a line is suggested:
 * the wiki's Story script pages took suggestions until #6273 part 3 and are
 * read-only now, pointing here.
 *
 * - `linesFor(beatId)`: the scene's lines, flattened (`sceneSuggestLines`).
 * - `texts(key)`: the line in each locale exactly as the language file holds
 *   it, `{{holes}}` and marks kept. That string is what api-time compares
 *   `current` with, so it is never the resolved text a player reads in the
 *   story box. The packs come through the app's `TranslateLoader` (the build
 *   stamp applies) once each per session.
 * - `submit(draft)`: checked first, sent with the session cookie, answered
 *   with a {@link StorySuggestionOutcome}.
 * - `mine()`: the signed-in player's own suggestions
 *   (`GET /pmd/story/suggestions/mine`, doc 90 §13.5's author view, PS-13),
 *   whichever page sent them, the wiki's included: the same store. Never
 *   another player's: the route answers only the caller's. Each call asks
 *   again; the Lines dialog keeps the answer for its life and asks again
 *   after a send or a withdraw.
 * - `withdraw(id)`: takes back one of them while it waits.
 */
@Injectable({ providedIn: 'root' })
export class StorySuggestionService {
    private readonly scripts = inject(SCENE_LEDGER_SCRIPTS);
    private readonly loader = inject(TranslateLoader);
    private readonly auth = inject(PmdAuthService);
    private readonly online = inject(ONLINE_FEATURES);

    /** Each locale's flattened pack, loaded once; a failed load is dropped so the next ask tries again. */
    private readonly packs = new Map<StorySuggestionLocale, Promise<FlatPack>>();

    /** The lines of `beatId`'s scene a player can suggest on; empty for a beat with no script. */
    async linesFor(beatId: string): Promise<SuggestLine[]> {
        const scripts = await this.scripts();
        return sceneSuggestLines(scripts.get(beatId) ?? []);
    }

    /**
     * `key` in every locale, verbatim from the packs; null where a locale has
     * no string. Rejects when a pack cannot be loaded: a guess at `current`
     * would only come back 409.
     */
    async texts(key: string): Promise<StorySuggestionTexts> {
        const packs = await Promise.all(STORY_SUGGESTION_LOCALES.map(locale => this.pack(locale)));
        const texts = {} as Record<StorySuggestionLocale, string | null>;
        STORY_SUGGESTION_LOCALES.forEach((locale, index) => {
            texts[locale] = Object.hasOwn(packs[index], key) ? packs[index][key] : null;
        });
        return texts;
    }

    /** Send `draft`, or say why it was not sent. Never throws. */
    async submit(draft: StorySuggestionDraft): Promise<StorySuggestionOutcome> {
        // The schema refuses an empty string by length, under zod's own message; it is still `empty`.
        if (draft.text.trim() === '') return 'empty';
        const parsed = SubmitStorySuggestionSchema.safeParse({
            key: draft.key,
            locale: draft.locale,
            current: draft.current,
            text: draft.text,
            ...(draft.note?.trim() ? { note: draft.note } : {}),
        });
        if (!parsed.success) return refusalOf(parsed.error.issues.map(issue => issue.message));
        if (!this.online) return 'unavailable-build';
        if (!this.auth.isSignedIn()) return 'signed-out';
        try {
            const response = await pmdApiFetch(
                SUGGEST_PATH,
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                    body: JSON.stringify(parsed.data),
                    signal: timeoutSignal(BALANCE.bugReport.sendTimeoutMs),
                },
                this.auth,
            );
            return await outcomeOf(response);
        } catch {
            return 'failed';
        }
    }

    /**
     * The player's own suggestions, every status, newest first, read page by
     * page (`BALANCE.storySuggestionsMine`). Signed in only: a guest, or a
     * build with no server, asks nothing. Never throws.
     */
    async mine(): Promise<OwnStorySuggestions> {
        if (!this.online) return { kind: 'unavailable-build' };
        if (!this.auth.isSignedIn()) return { kind: 'guest' };
        const { pageSize, maxPages } = BALANCE.storySuggestionsMine;
        const items: OwnStorySuggestion[] = [];
        let cursor: string | null = null;
        try {
            for (let page = 0; page < maxPages; page++) {
                const query = new URLSearchParams({ limit: String(pageSize) });
                if (cursor !== null) query.set('cursor', cursor);
                const response = await pmdApiFetch(
                    `${MINE_PATH}?${query}`,
                    { headers: { Accept: 'application/json' }, signal: timeoutSignal(BALANCE.bugReport.sendTimeoutMs) },
                    this.auth,
                );
                if (response.status === 401) return { kind: 'guest' };
                if (!response.ok) return { kind: 'failed' };
                const parsed = OwnStorySuggestionPageSchema.safeParse(await response.json());
                if (!parsed.success) return { kind: 'failed' };
                items.push(...parsed.data.items);
                if (!parsed.data.hasMore || parsed.data.nextCursor === null) break;
                cursor = parsed.data.nextCursor;
            }
        } catch {
            return { kind: 'failed' };
        }
        return { kind: 'mine', items };
    }

    /** Withdraw the player's suggestion `id` while it waits, or say why not. Never throws. */
    async withdraw(id: string): Promise<StorySuggestionWithdrawOutcome> {
        if (!this.online) return 'unavailable-build';
        if (!this.auth.isSignedIn()) return 'signed-out';
        try {
            const response = await pmdApiFetch(
                WITHDRAW_PATH.replace('{id}', encodeURIComponent(id)),
                { method: 'DELETE', headers: { Accept: 'application/json' }, signal: timeoutSignal(BALANCE.bugReport.sendTimeoutMs) },
                this.auth,
            );
            if (response.ok) return 'withdrawn';
            return WITHDRAW_BY_STATUS[response.status] ?? 'failed';
        } catch {
            return 'failed';
        }
    }

    private pack(locale: StorySuggestionLocale): Promise<FlatPack> {
        const known = this.packs.get(locale);
        if (known) return known;
        const loading = firstValueFrom(this.loader.getTranslation(locale)).then(pack => flattenPack(pack));
        this.packs.set(locale, loading);
        loading.catch(() => this.packs.delete(locale));
        return loading;
    }
}

/** The first refusal the dialog tells apart among `messages`, else `invalid`. */
function refusalOf(messages: readonly string[]): StorySuggestionOutcome {
    return REFUSALS.find(([code]) => messages.includes(code))?.[1] ?? 'invalid';
}

async function outcomeOf(response: Response): Promise<StorySuggestionOutcome> {
    if (response.ok) return 'sent';
    if (response.status === 400) {
        // The refusal's code sits in an issue message or in `message`; read the body whole, as the wiki does.
        const said = JSON.stringify(await response.json().catch(() => null));
        return REFUSALS.find(([code]) => said.includes(code))?.[1] ?? 'invalid';
    }
    return BY_STATUS[response.status] ?? 'failed';
}
