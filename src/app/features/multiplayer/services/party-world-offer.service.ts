import { DestroyRef, Injectable, Injector, effect, inject, untracked, type EffectRef } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import type { WorldDirectory } from '@singularity/pmd-contracts';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { SceneService } from '../../../core/services/scene/scene.service';
import { ScreenNoticeService } from '../../../core/services/screen-notice/screen-notice.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { OnlineConsentService } from '../../online-consent/services/online-consent.service';
import { worldHasRoom } from '../lib/world-has-room';
import { injectActivityBusy } from './activity-busy';
import { PartySessionService } from './party-session.service';
import { WorldDirectoryService } from './world-directory.service';

/** One question the town may ask: this party, that world. */
export interface PartyWorldCandidate {
    /** The party's share code. */
    code: string;
    /** The party's world (`partyWorld()`), which is not the one we are in. */
    worldId: string;
    /** `code` and `worldId` together: what "asked once" is counted by. */
    key: string;
}

/** A candidate settling (`timer` set) or being checked against the directory (`timer` null). */
interface PendingCheck {
    key: string;
    timer: ReturnType<typeof setTimeout> | null;
}

/** The (party, world) pair a question is remembered by. */
export function partyWorldOfferKey(code: string, worldId: string): string {
    return `${code}\n${worldId}`;
}

/**
 * A world's name: the directory's, else its id with a capital (a world's id
 * is its name in lower case, `WorldDirectoryEntrySchema`).
 */
function worldName(id: string, worlds: WorldDirectory | null): string {
    return worlds?.find(world => world.id === id)?.name ?? id.charAt(0).toUpperCase() + id.slice(1);
}

/**
 * The town's own "Your party is in Chertan" (doc 50 §7a.2, #6464). The Zosma
 * row offers the move to whoever opens Play Together or Who's here; this asks
 * the player standing in town, once, so a party split across two worlds
 * finds out without opening anything.
 *
 * It asks when every one of these holds, and checks them all again before
 * opening the prompt and again after Move is pressed:
 * - we are in a world (`worldState()` is `in`) and in a party;
 * - the party's world (`partyWorld()`) is another one, and it has been for
 *   `BALANCE.partyWorldOfferSettleMs`, so a party just joined has heard
 *   more than its first mate's presence;
 * - no move is under way;
 * - we stand in one of the world's public rooms (`inTownRoom()`: not away in
 *   a dungeon, not on a plot);
 * - we are not busy (`injectActivityBusy` with cutscenes, the party
 *   invite's test: a run, a spar, a table, a kitchen shift, a cutscene);
 * - the online-play gate lets us through without asking
 *   (`allowedWithoutAsking`): the prompt starts by itself;
 * - a fresh `GET /worlds` (not a stale one kept through a failure) lists the
 *   party's world with room (`worldHasRoom`).
 *
 * It asks at most once per (party, world) per session, whatever the answer:
 * Stay, ESC, B, a scene handoff or the question no longer standing all read
 * as Stay, and a new party or another world can ask again. A check that
 * found no room is not counted; the same pair is checked again the next
 * time the conditions come back (the player walks back into town, a run
 * ends).
 *
 * Move is `moveWorld(id)`, which keeps the seat here until the new world
 * welcomes us. A refused move says so in a screen notice, in the Zosma row's
 * own words (`story.zosma.row.move-full` / `move-failed`).
 *
 * Built by `PhaserGameComponent` at boot, like `PartyInviteService`.
 */
@Injectable({ providedIn: 'root' })
export class PartyWorldOfferService {
    private readonly session = inject(PartySessionService);
    private readonly directory = inject(WorldDirectoryService);
    private readonly consent = inject(OnlineConsentService);
    private readonly dialogs = inject(DialogService);
    private readonly notices = inject(ScreenNoticeService);
    private readonly trans = inject(TranslationService);
    private readonly scenes = inject(SceneService);
    private readonly crashReports = inject(CrashReportService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly injector = inject(Injector);
    /** The shared test (`activity-busy.ts`), cutscenes included, as the party invite reads it. */
    private readonly isBusy = injectActivityBusy();

    /** Every (party, world) pair asked this session. */
    private readonly asked = new Set<string>();
    /** The candidate settling or being checked, if any. */
    private pending: PendingCheck | null = null;
    /** The candidate last checked and found without room (or the gate shut): not checked again until it lapses. */
    private checked: string | null = null;
    /** The open prompt, and how to answer it Stay for the player. */
    private prompt: { key: string; stay: () => void } | null = null;
    /** A pressed Move's wait for its outcome. */
    private moveWatch: EffectRef | null = null;
    private started = false;

    /** Start watching. Idempotent; building this service arms nothing. */
    start(): void {
        if (this.started) return;
        this.started = true;
        effect(
            () => {
                const candidate = this.candidate();
                untracked(() => this.consider(candidate));
            },
            { injector: this.injector },
        );
        // A scene handoff takes the question away: Stay.
        const stopListening = this.scenes.onVisitStart(() => this.prompt?.stay());
        this.destroyRef.onDestroy(() => {
            stopListening();
            this.stopPending();
            this.moveWatch?.destroy();
        });
    }

    /**
     * The question that stands right now, or null. Signals only, so the
     * effect hears each change; `asked` is applied by the caller.
     */
    candidate(): PartyWorldCandidate | null {
        // Read for its changes: `inTownRoom()` is a snapshot of where it says we are.
        this.session.localPresence();
        if (!this.session.inWorld() || this.session.worldState().state !== 'in') return null;
        const here = this.session.worldId();
        const party = this.session.partyWorld();
        const code = this.session.shareCode();
        if (here === null || party === null || code === null || party.worldId === here) return null;
        if (this.session.worldMove()?.state === 'moving') return null;
        if (!this.session.inTownRoom() || this.isBusy({ cutscene: true })) return null;
        return { code, worldId: party.worldId, key: partyWorldOfferKey(code, party.worldId) };
    }

    private consider(candidate: PartyWorldCandidate | null): void {
        // An open prompt whose question no longer stands is taken away.
        if (this.prompt && this.prompt.key !== candidate?.key) this.prompt.stay();
        if (this.pending && this.pending.key !== candidate?.key) this.stopPending();
        if (candidate === null) {
            this.checked = null;
            return;
        }
        if (this.asked.has(candidate.key) || this.checked === candidate.key) return;
        if (this.prompt || this.pending) return;
        const pending: PendingCheck = { key: candidate.key, timer: null };
        pending.timer = setTimeout(() => {
            pending.timer = null;
            this.check(candidate, pending).catch(this.crashReports.reportRejection('PartyWorldOfferService.check'));
        }, BALANCE.partyWorldOfferSettleMs);
        this.pending = pending;
    }

    private stopPending(): void {
        if (this.pending?.timer != null) clearTimeout(this.pending.timer);
        this.pending = null;
    }

    /** The settled candidate against the gate and a fresh directory; asks if both say yes. */
    private async check(candidate: PartyWorldCandidate, pending: PendingCheck): Promise<void> {
        const allowed = await this.consent.allowedWithoutAsking();
        if (this.pending !== pending) return;
        if (!allowed) {
            this.pending = null;
            this.checked = candidate.key;
            return;
        }
        const worlds = await this.directory.load();
        if (this.pending !== pending) return;
        this.pending = null;
        if (!this.stands(candidate)) return;
        const target = worlds?.find(world => world.id === candidate.worldId);
        if (this.directory.stale() || !target || !worldHasRoom(target)) {
            this.checked = candidate.key;
            return;
        }
        await this.ask(candidate, target.name, worldName(this.session.worldId() ?? '', worlds));
    }

    /** The candidate is still the question, and has not been asked. */
    private stands(candidate: PartyWorldCandidate): boolean {
        return this.candidate()?.key === candidate.key && !this.asked.has(candidate.key) && this.prompt === null;
    }

    private async ask(candidate: PartyWorldCandidate, world: string, here: string): Promise<void> {
        this.asked.add(candidate.key);
        const t = (key: string): string => String(this.trans.instant(key, { world, here }));
        const { ref, answer } = this.dialogs.ask(
            {
                title: t('story.zosma.party-world.title'),
                body: t('story.zosma.party-world.body'),
                confirmLabel: t('story.zosma.party-world.move'),
                cancelLabel: t('story.zosma.party-world.stay'),
                // It opens unasked, under a thumb that was walking: a press
                // that lands unread must land on Stay.
                defaultTo: 'cancel',
            },
            // ESC and B close it, which reads as Stay.
            { disableClose: false },
        );
        const prompt = { key: candidate.key, stay: () => ref.close(false) };
        this.prompt = prompt;
        let move: boolean;
        try {
            move = await answer;
        } finally {
            if (this.prompt === prompt) this.prompt = null;
        }
        // The answer can come after the moment: still in town, still free,
        // the party still in that world.
        if (!move || this.candidate()?.key !== candidate.key) return;
        this.move(candidate.worldId, world, here);
    }

    /**
     * `moveWorld`, and a screen notice if it is refused. A move that lands
     * says nothing here: the world's own welcome is the news.
     */
    private move(worldId: string, world: string, here: string): void {
        this.moveWatch?.destroy();
        this.moveWatch = null;
        const opened = this.session.moveWorld(worldId);
        if (!opened) {
            // Refused before it started: the room could not open (`failed`),
            // or the online-play gate shut, which explains itself.
            const move = this.session.worldMove();
            if (move?.to === worldId && move.state === 'failed') this.refused('failed', world, here);
            return;
        }
        const watch = effect(
            () => {
                const move = this.session.worldMove();
                if (move?.to === worldId && move.state === 'moving') return;
                watch.destroy();
                if (this.moveWatch === watch) this.moveWatch = null;
                // Null is a move that landed (or a join or leave since);
                // another world is another move's business.
                if (move?.to !== worldId || move.state === 'moving') return;
                const state = move.state;
                untracked(() => this.refused(state, world, here));
            },
            { injector: this.injector },
        );
        this.moveWatch = watch;
    }

    private refused(state: 'full' | 'failed', world: string, here: string): void {
        const key = state === 'full' ? 'story.zosma.row.move-full' : 'story.zosma.row.move-failed';
        this.notices.show({
            text: String(this.trans.instant(key, { world, here })),
            dismissLabel: String(this.trans.instant('story.zosma.party-world.dismiss')),
        });
    }
}
