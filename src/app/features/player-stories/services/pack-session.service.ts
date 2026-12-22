import { Injectable, inject } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { canonicalJson, scenePackHash, type ScenePack } from '@singularity/pmd-contracts';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { injectActivityBusy } from '../../multiplayer/services/activity-busy';
import { PartySceneWaitService } from '../../multiplayer/services/party-scene-wait.service';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import { PartyVoteService } from '../../multiplayer/services/party-vote.service';
import { advanceStoryPhase, storyVoteId, storyVoteSeed } from '../../multiplayer/lib/story-share';
import type {
    StoryShareHave,
    StorySharePack,
    StorySharePhase,
    StoryPhaseState,
    StoryShareTitle,
} from '../../multiplayer/lib/story-share';
import { StorySayService } from '../../story/services/story-say.service';
import type { StoryLine } from '../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { PlayerReportService, type PlayerReportOutcome } from '../../town/services/player-card/player-report.service';
import { REPORT_OUTCOME_KEYS } from '../../town/ui/player-card/player-card.model';
import { checkPartyPack } from '../lib/party-pack';
import { gameScenePackRegistries } from '../lib/pack-registries';
import type { PackPartyHooks, PackPartyPoint } from '../scenes/scene-pack-player';
import { loadedEnglishPack } from './english-pack';
import { PlayerStoryStore } from './player-story.store';
import { packStandsOnMaps, ScenePackPlayerService } from './scene-pack-player.service';

/**
 * A player's story shown to their party (doc 90 §9, PS-12): both ends of a
 * sitting, over the three channels in `story-share.ts` and the party vote.
 *
 * **The host** is whoever offers, whoever hosts a floor. Show asks the
 * party (`offer`), waits for each guest's Watch or Not now (bounded by
 * `BALANCE.playerStories.partyOfferMs`; the host may start sooner), sends
 * the story once to each guest who lacks it, and plays it here, saying
 * `start` (its premise answers and who watches) and each scene and choice
 * it reaches (`phase`), then `end`.
 *
 * **A guest** opts in (owner, Q8): nothing of another player's words is
 * shown until they press Watch. The story is read off the wire by the
 * contract, its hash checked, held to this build's validator (the party
 * rule included) and its own words passed through the chat filter
 * (`checkPartyPack`), and played locally at the guest's own pace. A guest
 * who reads faster waits at a scene or a choice until the host's stream
 * gets there, with the party's waiting notice and its bound
 * (`PartySceneWaitService`); a guest who falls behind is never held. Every
 * line of the guest's box carries Stop watching (START on a pad), which
 * ends the sitting there and then. After the sitting, stopped or not, the
 * guest's box offers Report, which files a player report with the `story`
 * reason and the story's hash in its note.
 *
 * **Nothing is credited to anyone.** The player writes nothing to the save
 * (doc 90 §2), and a party sitting adds no write path: no beat, flag,
 * choice, reward or unlock-ledger row on the host or on a guest.
 *
 * Reached through `PartyStoryListener` (boot, light), which loads this
 * file's chunk on the first story message, and through the shelf's Show.
 */

/** How showing a story to the party went. */
export type PartyShowOutcome =
    /** Played, with at least one guest watching. */
    | 'shown'
    /** Nobody in the party chose to watch (or nobody answered in time): nothing played. */
    | 'nobody'
    /** Nobody else is in the party. */
    | 'alone'
    /** It stands a scene on a map, which plays only alone (doc 90 §9). */
    | 'solo'
    /** A sitting is going on already, or the story could not play here. */
    | 'unavailable';

interface HostSitting {
    readonly role: 'host';
    readonly hash: string;
    readonly text: string;
    /** Everyone asked, and what each answered (absent: not yet). */
    readonly asked: Map<string, StoryShareHave['answer'] | null>;
    readonly watchers: Set<string>;
    start: Extract<StorySharePhase, { k: 'start' }> | null;
    phase: StoryPhaseState | null;
    /** Resolves the wait for answers early: everyone answered, or the host pressed Start now. */
    answered: (() => void) | null;
    resend: ReturnType<typeof setInterval> | null;
}

interface Waiter {
    readonly step: number;
    readonly resolve: (go: boolean) => void;
}

interface GuestSitting {
    readonly role: 'guest';
    readonly hash: string;
    readonly host: string;
    readonly hostName: string;
    pack: ScenePack | null;
    /** The story arrived and this build would not play it. */
    refused: boolean;
    start: Extract<StorySharePhase, { k: 'start' }> | null;
    watchers: readonly string[];
    phase: StoryPhaseState | null;
    /** The host's sitting is over at this step (its end, or its link gone at its last phase). */
    endedAt: number | null;
    /** The sitting is over for this guest: Stop watching, or this client left the party. */
    stopped: boolean;
    /** The guest pressed Stop watching (in the box or on the waiting notice). */
    stoppedWatching: boolean;
    readonly waiters: Waiter[];
    /** Something the sitting waits on changed (the story, the start, the end). */
    changed: () => void;
}

type Sitting = HostSitting | GuestSitting;

/** A story offer's prompt still open, by its host's peer id. */
interface OpenOffer {
    readonly hash: string;
    readonly close: () => void;
}

/** The closing choice's id in a guest's box, and its two answers. */
const CLOSING_CHOICE = 'storyClosing';
const CLOSING_DONE = 'done';
const CLOSING_REPORT = 'report';

/** Stories this client has been shown this session, kept for an offer of the same one (`have`). */
const HELD_STORIES = 4;

@Injectable({ providedIn: 'root' })
export class PackSessionService {
    private readonly session = inject(PartySessionService);
    private readonly votes = inject(PartyVoteService);
    private readonly player = inject(ScenePackPlayerService);
    private readonly dialogs = inject(DialogService);
    private readonly storySay = inject(StorySayService);
    private readonly translate = inject(TranslateService);
    private readonly trans = inject(TranslationService);
    private readonly store = inject(PlayerStoryStore);
    private readonly wait = inject(PartySceneWaitService);
    private readonly reports = inject(PlayerReportService);
    private readonly auth = inject(PmdAuthService);
    private readonly crashReports = inject(CrashReportService);
    private readonly busy = injectActivityBusy();

    /** The one sitting this client is in, hosting or watching. */
    private sitting: Sitting | null = null;
    private readonly offers = new Map<string, OpenOffer>();
    /** Stories shown here this session, checked and filtered, by hash (newest last). */
    private readonly held = new Map<string, ScenePack>();

    /** Is a sitting going on (hosting or watching)? */
    inSitting(): boolean {
        return this.sitting !== null;
    }

    // ── the host ──────────────────────────────────────────────────────────

    /**
     * Show `pack` to the party: ask, wait for answers, then play it here
     * with whoever chose to watch. The pack must already have passed the
     * game's validator. Resolves when the sitting is over.
     */
    async show(pack: ScenePack): Promise<PartyShowOutcome> {
        if (this.sitting) return 'unavailable';
        if (packStandsOnMaps(pack)) return 'solo';
        const others = this.session.peers().map(peer => peer.peerId);
        if (!this.session.isActive() || others.length === 0) return 'alone';
        const hash = await scenePackHash(pack);
        if (this.sitting) return 'unavailable';
        const sitting: HostSitting = {
            role: 'host',
            hash,
            text: canonicalJson(pack),
            asked: new Map(others.map(peer => [peer, null])),
            watchers: new Set(),
            start: null,
            phase: null,
            answered: null,
            resend: null,
        };
        this.sitting = sitting;
        try {
            const title: StoryShareTitle = 'key' in pack.title ? { key: pack.title.key } : { text: pack.title.text, lang: pack.title.lang ?? pack.lang };
            const scenes = pack.acts.reduce((sum, act) => sum + act.scenes.length, 0);
            if (!this.session.sendStoryPhase({ k: 'offer', hash, title, scenes })) return 'unavailable';
            await this.awaitAnswers(sitting);
            if (this.watching(sitting).length === 0) return 'nobody';
            sitting.resend = setInterval(() => this.resendPhase(sitting), BALANCE.playerStories.partyPhaseResendMs);
            const played = await this.player.play(pack, { premises: 'ask', party: this.hostHooks(sitting) });
            return played.ok ? 'shown' : 'unavailable';
        } finally {
            if (sitting.resend !== null) clearInterval(sitting.resend);
            this.wait.clear(sitting);
            this.session.sendStoryPhase({ k: 'end', hash, step: sitting.phase?.step ?? 0 });
            if (this.sitting === sitting) this.sitting = null;
        }
    }

    /**
     * Wait for every guest asked to answer, for the offer's bound, or for
     * the host to press Start now on the notice, which names who has not
     * answered yet.
     */
    private async awaitAnswers(sitting: HostSitting): Promise<void> {
        const pending = () =>
            [...sitting.asked.entries()]
                .filter(([peer, answer]) => answer === null && this.session.isPartyPeer(peer))
                .map(([peer]) => peer);
        if (pending().length === 0) return;
        await new Promise<void>(resolve => {
            const timer = setTimeout(() => finish(), BALANCE.playerStories.partyOfferMs);
            const finish = () => {
                clearTimeout(timer);
                sitting.answered = null;
                this.wait.clear(sitting);
                resolve();
            };
            sitting.answered = () => {
                if (pending().length === 0) finish();
                else this.showAsking(sitting, pending(), finish);
            };
            this.showAsking(sitting, pending(), finish);
        });
    }

    private showAsking(sitting: HostSitting, pending: readonly string[], startNow: () => void): void {
        this.wait.show(
            sitting,
            {
                messageKey: 'story.playerStories.party.asking',
                names: pending.map(peer => this.peerName(peer)).join(', '),
                canLeave: true,
                leaveKey: 'story.playerStories.party.startNow',
            },
            startNow,
        );
    }

    /** Who watches: those who said Watch and are still here. */
    private watching(sitting: HostSitting): string[] {
        return [...sitting.watchers].filter(peer => this.session.isPartyPeer(peer));
    }

    private hostHooks(sitting: HostSitting): PackPartyHooks {
        return {
            begin: premises => {
                sitting.start = {
                    k: 'start',
                    hash: sitting.hash,
                    premises: Object.fromEntries(premises),
                    watchers: [this.session.selfId, ...this.watching(sitting)],
                };
                for (const peer of this.watching(sitting)) this.session.sendStoryPhase(sitting.start, peer);
            },
            reach: point => {
                sitting.phase = advanceStoryPhase(sitting.phase, { hash: sitting.hash, ...point });
                for (const peer of this.watching(sitting)) this.session.sendStoryPhase(this.phaseMessage(sitting), peer);
                return Promise.resolve(true);
            },
            vote: (block, visit, line) => this.vote(sitting.hash, block, visit, line, this.session.selfId, () => [this.session.selfId, ...this.watching(sitting)]),
        };
    }

    private phaseMessage(sitting: HostSitting): StorySharePhase {
        const phase = sitting.phase!;
        return { k: 'phase', hash: sitting.hash, scene: phase.scene, step: phase.step, watchers: [this.session.selfId, ...this.watching(sitting)] };
    }

    /** Say again where the sitting is, to each watcher: one that missed a message catches up here. */
    private resendPhase(sitting: HostSitting): void {
        for (const peer of this.watching(sitting)) {
            if (sitting.start) this.session.sendStoryPhase({ ...sitting.start, watchers: [this.session.selfId, ...this.watching(sitting)] }, peer);
            if (sitting.phase) this.session.sendStoryPhase(this.phaseMessage(sitting), peer);
        }
    }

    /** A guest answered our offer: send the story to one who lacks it, and catch a late one up. */
    receiveHave(message: StoryShareHave, from: string): void {
        const sitting = this.sitting;
        if (sitting?.role !== 'host' || message.hash !== sitting.hash || !sitting.asked.has(from)) return;
        sitting.asked.set(from, message.answer);
        if (message.answer === 'decline') {
            sitting.watchers.delete(from);
        } else if (!sitting.watchers.has(from)) {
            sitting.watchers.add(from);
            if (message.answer === 'watch') this.session.sendStoryPack({ hash: sitting.hash, pack: sitting.text }, from);
            // Late: the sitting has begun, so this guest starts from its start and is never held behind.
            if (sitting.start) this.session.sendStoryPhase({ ...sitting.start, watchers: [this.session.selfId, ...this.watching(sitting)] }, from);
            if (sitting.phase) this.session.sendStoryPhase(this.phaseMessage(sitting), from);
        }
        sitting.answered?.();
    }

    // ── a guest ───────────────────────────────────────────────────────────

    /** The host's stream: an offer is asked; the rest move the sitting we watch. */
    receivePhase(message: StorySharePhase, from: string): void {
        if (message.k === 'offer') {
            this.receiveOffer(message, from);
            return;
        }
        if (message.k === 'end' && this.offers.get(from)?.hash === message.hash) this.withdrawOffer(from);
        const sitting = this.sitting;
        if (sitting?.role !== 'guest' || sitting.host !== from || message.hash !== sitting.hash) return;
        switch (message.k) {
            case 'start':
                sitting.start ??= message;
                sitting.watchers = message.watchers;
                sitting.changed();
                break;
            case 'phase':
                sitting.watchers = message.watchers;
                sitting.phase = advanceStoryPhase(sitting.phase, { hash: message.hash, scene: message.scene, step: message.step });
                this.release(sitting);
                break;
            case 'end':
                this.endHost(sitting, message.step);
                break;
        }
    }

    /** The story itself, read and its hash checked by the session (`parseScenePackOffer`). */
    receivePack(message: StorySharePack, from: string): void {
        const sitting = this.sitting;
        if (sitting?.role !== 'guest' || sitting.host !== from || message.hash !== sitting.hash || sitting.pack || sitting.refused) return;
        void this.acceptPack(sitting, message.pack).catch(this.crashReports.reportRejection('player-stories/party-pack'));
    }

    /** A peer's link went: a sitting it hosts ends at its last phase, and a prompt it raised goes. */
    peerLeft(peerId: string): void {
        this.withdrawOffer(peerId);
        const sitting = this.sitting;
        if (sitting?.role === 'guest' && sitting.host === peerId) this.endHost(sitting, sitting.phase?.step ?? 0);
        if (sitting?.role === 'host') sitting.answered?.();
    }

    /** We left the party: every prompt goes, and a sitting we watch is over at once. */
    sessionLeft(): void {
        for (const peer of [...this.offers.keys()]) this.withdrawOffer(peer);
        const sitting = this.sitting;
        if (sitting?.role === 'guest') {
            sitting.stopped = true;
            this.release(sitting);
            sitting.changed();
        }
        if (sitting?.role === 'host') sitting.answered?.();
    }

    private receiveOffer(message: Extract<StorySharePhase, { k: 'offer' }>, from: string): void {
        if (!this.session.isPartyPeer(from)) return;
        if (this.sitting || this.busy({ cutscene: true })) {
            this.session.sendStoryHave({ hash: message.hash, answer: 'decline' }, from);
            return;
        }
        // One prompt per host: a newer offer replaces the older, whose answer is never sent.
        this.withdrawOffer(from);
        const hostName = this.peerName(from);
        const title = this.titleText(message.title);
        const asked = this.dialogs.ask({
            title: this.t('story.playerStories.party.offer.title', { name: hostName }),
            body: this.t('story.playerStories.party.offer.body', { name: hostName, title, n: String(message.scenes) }),
            note: this.t('story.playerStories.party.offer.note'),
            confirmLabel: this.t('story.playerStories.party.offer.watch'),
            cancelLabel: this.t('story.playerStories.party.offer.notNow'),
            defaultTo: 'cancel',
        });
        const offer: OpenOffer = { hash: message.hash, close: () => asked.ref.close(false) };
        this.offers.set(from, offer);
        // Unanswered past the host's own bound, the host has stopped waiting.
        const bound = setTimeout(() => this.withdrawOffer(from), BALANCE.playerStories.partyOfferMs);
        void asked.answer
            .then(watch => {
                clearTimeout(bound);
                if (this.offers.get(from) !== offer) return;
                this.offers.delete(from);
                if (!watch || this.sitting || !this.session.isPartyPeer(from)) {
                    this.session.sendStoryHave({ hash: message.hash, answer: 'decline' }, from);
                    return;
                }
                return this.watch(message.hash, from, hostName);
            })
            .catch(this.crashReports.reportRejection('player-stories/party-watch'));
    }

    private withdrawOffer(from: string): void {
        const open = this.offers.get(from);
        if (!open) return;
        this.offers.delete(from);
        open.close();
    }

    private async watch(hash: string, host: string, hostName: string): Promise<void> {
        let changed: () => void = () => undefined;
        const sitting: GuestSitting = {
            role: 'guest',
            hash,
            host,
            hostName,
            pack: null,
            refused: false,
            start: null,
            watchers: [],
            phase: null,
            endedAt: null,
            stopped: false,
            stoppedWatching: false,
            waiters: [],
            changed: () => changed(),
        };
        this.sitting = sitting;
        try {
            const held = this.held.get(hash) ?? (await this.storedStory(hash));
            if (held) sitting.pack = held;
            if (!this.session.sendStoryHave({ hash, answer: held ? 'have' : 'watch' }, host)) return;
            // The story (unless held) and the host's start, or give up.
            const ready = await new Promise<boolean>(resolve => {
                const settle = (value: boolean) => {
                    clearTimeout(timer);
                    changed = () => undefined;
                    resolve(value);
                };
                const timer = setTimeout(() => settle(false), BALANCE.playerStories.partyPackWaitMs);
                changed = () => {
                    if (sitting.refused || sitting.stopped || sitting.endedAt !== null) settle(false);
                    else if (sitting.pack && sitting.start) settle(true);
                };
                changed();
            });
            if (!ready || !sitting.pack || !sitting.start) {
                if (sitting.refused) await this.sayOnce(this.t('story.playerStories.party.unreadable', { name: hostName }));
                else if (!sitting.stopped) await this.sayOnce(this.t('story.playerStories.party.neverStarted', { name: hostName }));
                return;
            }
            this.dialogs.closeAll();
            const played = await this.player.play(sitting.pack, { premises: sitting.start.premises, party: this.guestHooks(sitting) });
            if (!played.ok) {
                this.session.sendStoryHave({ hash, answer: 'decline' }, host);
                if (played.reason === 'noCast') await this.sayOnce(this.t('story.playerStories.party.noCast'));
                return;
            }
            await this.closing(sitting);
        } finally {
            this.wait.clear(sitting);
            if (this.sitting === sitting) this.sitting = null;
        }
    }

    /** A story this device keeps under that hash (the guest's own copy, say), checked as any shown story is. */
    private async storedStory(hash: string): Promise<ScenePack | null> {
        if (!this.store.available) return null;
        const listing = await this.store.list();
        const stored = listing.packs.find(entry => entry.hash === hash);
        if (!stored) return null;
        const registries = await this.registries();
        if (!registries) return null;
        const checked = checkPartyPack(stored.pack, registries);
        return checked.ok ? checked.pack : null;
    }

    private async acceptPack(sitting: GuestSitting, pack: ScenePack): Promise<void> {
        const registries = await this.registries();
        const checked = registries ? checkPartyPack(pack, registries) : null;
        if (this.sitting !== sitting) return;
        if (!checked?.ok) {
            sitting.refused = true;
            this.session.sendStoryHave({ hash: sitting.hash, answer: 'decline' }, sitting.host);
        } else {
            sitting.pack = checked.pack;
            this.held.delete(sitting.hash);
            this.held.set(sitting.hash, checked.pack);
            while (this.held.size > HELD_STORIES) this.held.delete(this.held.keys().next().value!);
        }
        sitting.changed();
    }

    private guestHooks(sitting: GuestSitting): PackPartyHooks {
        return {
            reach: point => this.hold(sitting, point),
            vote: (block, visit, line) => this.vote(sitting.hash, block, visit, line, sitting.host, () => this.guestVoters(sitting)),
            // One object for the whole sitting, so the box is reused between batches rather than reopened.
            leave: {
                label: this.t('story.playerStories.party.stopWatching'),
                padHint: this.t('story.playerStories.party.stopPadHint'),
                skip: () => this.stopWatching(sitting),
            },
            left: () => sitting.stopped,
        };
    }

    private guestVoters(sitting: GuestSitting): string[] {
        const voters = sitting.watchers.filter(peer => peer === this.session.selfId || this.session.isPartyPeer(peer));
        return voters.includes(this.session.selfId) ? voters : [...voters, this.session.selfId];
    }

    /**
     * A guest at a scene or a choice: on at once when the host's stream has
     * got there (a guest behind is never held), held with the waiting notice
     * until it does, and stopped when the host's sitting ended before it or
     * the guest stops watching.
     */
    private hold(sitting: GuestSitting, point: PackPartyPoint): Promise<boolean> {
        if (sitting.stopped) return Promise.resolve(false);
        if (sitting.phase && sitting.phase.step >= point.step) return Promise.resolve(true);
        if (sitting.endedAt !== null) return Promise.resolve(point.step <= sitting.endedAt);
        const since = Date.now();
        return new Promise<boolean>(resolve => {
            const notice = () => {
                const elapsedMs = Date.now() - since;
                this.wait.show(
                    sitting,
                    {
                        messageKey: 'story.playerStories.party.wait',
                        names: sitting.hostName,
                        canLeave: elapsedMs >= BALANCE.playerStories.partyWaitLeaveAfterMs,
                        leaveKey: 'story.playerStories.party.stopWatching',
                    },
                    () => this.stopWatching(sitting),
                );
            };
            const ticker = setInterval(notice, 1000);
            notice();
            sitting.waiters.push({
                step: point.step,
                resolve: go => {
                    clearInterval(ticker);
                    this.wait.clear(sitting);
                    resolve(go);
                },
            });
        });
    }

    /** Let go every waiter the host's stream (or its end) has reached. */
    private release(sitting: GuestSitting): void {
        const reached = sitting.phase?.step ?? -1;
        for (const waiter of [...sitting.waiters]) {
            const go = !sitting.stopped && waiter.step <= Math.max(reached, sitting.endedAt ?? -1);
            const over = sitting.stopped || sitting.endedAt !== null;
            if (go || over) {
                sitting.waiters.splice(sitting.waiters.indexOf(waiter), 1);
                waiter.resolve(go);
            }
        }
    }

    private endHost(sitting: GuestSitting, step: number): void {
        sitting.endedAt ??= Math.max(step, sitting.phase?.step ?? 0);
        this.release(sitting);
        sitting.changed();
    }

    /** Stop watching, from the box (any line) or the waiting notice (past its bound): once. */
    private stopWatching(sitting: GuestSitting): void {
        if (sitting.stopped) return;
        sitting.stopped = true;
        sitting.stoppedWatching = true;
        this.session.sendStoryHave({ hash: sitting.hash, answer: 'decline' }, sitting.host);
        this.release(sitting);
        sitting.changed();
    }

    /**
     * After the sitting, the guest's box: whose story it was (or that the
     * guest stopped watching it), and Report (signed in only: a guest has no
     * account to report from).
     */
    private async closing(sitting: GuestSitting): Promise<void> {
        const options = [{ key: CLOSING_DONE, label: this.t('story.playerStories.party.closing.done') }];
        if (this.auth.isSignedIn()) options.push({ key: CLOSING_REPORT, label: this.t('story.playerStories.party.closing.report') });
        const line: StoryLine = {
            text: this.t(sitting.stoppedWatching ? 'story.playerStories.party.closing.stopped' : 'story.playerStories.party.closing.line', { name: sitting.hostName }),
            choice: { id: CLOSING_CHOICE, options },
        };
        const box = this.storySay.createSession();
        try {
            const picked = await box.say([line], { disableClose: true });
            if (picked[CLOSING_CHOICE] !== CLOSING_REPORT) return;
            const outcome = await this.report(sitting);
            await box.say([{ text: this.t(REPORT_OUTCOME_KEYS[outcome], { name: sitting.hostName }) }], { disableClose: true });
        } finally {
            box.retire();
        }
    }

    /**
     * Report the story's host (doc 90 §9): a player report with the `story`
     * reason and the story's hash in the note. A party member is named by
     * their world id (`wid`), as a world stranger is, so a host outside the
     * world cannot be reported from here (`player-gone`).
     */
    private report(sitting: GuestSitting): Promise<PlayerReportOutcome> {
        const wid = this.session.peers().find(peer => peer.peerId === sitting.host)?.wid;
        if (!wid) return Promise.resolve('player-gone');
        return this.reports.report(wid, 'story', `story ${sitting.hash}`);
    }

    // ── both ──────────────────────────────────────────────────────────────

    /**
     * A party choice as a vote (doc 90 §9): every watcher's ballot, the
     * host's tally, a seeded tie-break the same on every client. A vote that
     * cannot be held (an older peer in the party, the party gone) is this
     * client's own pick, which nothing else reads.
     */
    private vote(
        hash: string,
        block: Parameters<PackPartyHooks['vote']>[0],
        visit: number,
        line: StoryLine,
        hostId: string,
        voters: () => readonly string[],
    ): { line: StoryLine; verdict: Promise<string> } {
        const options = block.options.map(option => option.id);
        let choose!: (option: string | null) => void;
        const ballot = new Promise<string | null>(resolve => {
            choose = resolve;
        });
        const verdict = this.votes
            .run({
                voteId: storyVoteId(hash, block.id, visit),
                options,
                tieBreak: 'seeded',
                seed: storyVoteSeed(hash),
                voters,
                hostId: () => hostId,
                choose: ballot,
            })
            .then(
                result => result.option,
                () => ballot.then(option => option ?? options[0]!),
            );
        const choice = line.choice ? { ...line.choice, party: { progress: () => this.votes.progress(), result: verdict, choose: (option: string) => choose(option) } } : undefined;
        return { line: choice ? { ...line, choice } : line, verdict };
    }

    private async registries() {
        const english = await loadedEnglishPack(this.translate);
        return english ? gameScenePackRegistries({ english }) : null;
    }

    private async sayOnce(text: string): Promise<void> {
        const box = this.storySay.createSession();
        try {
            await box.say([{ text }], { disableClose: true });
        } finally {
            box.retire();
        }
    }

    private peerName(peerId: string): string {
        return this.session.peers().find(peer => peer.peerId === peerId)?.name || this.t('story.party.scene-wait.someone');
    }

    private titleText(title: StoryShareTitle): string {
        return 'key' in title ? this.t(title.key) : title.text;
    }

    private t(key: string, params?: Record<string, string>): string {
        const value: unknown = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
