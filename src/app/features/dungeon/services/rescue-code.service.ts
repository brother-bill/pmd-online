import { rescueCodeClient } from '../lib/rescue-code/rescue-code-client';
import { Injectable, inject } from '@angular/core';
import type { Mission } from '@singularity/pmd-contracts';
import type { DungeonDef } from '../../../shared/config/dungeon-registry';
import { getDungeonByIndex } from '../../../shared/config/dungeon-registry';
import { getPMDSpecies, pmdGenerations } from '../../../shared/lib/pokemon-data';
import {
    decodeRescueCode,
    formatRescueCode,
    normalizeRescueCode,
    seedFor,
} from '../lib/rescue-code/rescue-code';
import type {
    DecodedRescueCode,
    RescueCodeError,
    RescueCodeKind,
} from '../lib/rescue-code/rescue-code';
import { DatabaseService } from '../../../core/services/database/database.service';
import type { PmdRunState } from '../../../core/services/database/database.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { DungeonRunService } from './dungeon-run.service';
import { ProgressService } from '../../../core/services/progress/progress.service';
import { sosStanding, teamAwaitingRescue } from '../../../core/services/save/parked-job';
import { SaveService } from '../../../core/services/save/save.service';
import { sosAllClearFlag } from '../../../core/services/save/sos-wallet';
import { SceneService } from '../../../core/services/scene/scene.service';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { RescueOfferEscrowService } from '../../../core/services/save/rescue-offer-escrow.service';
import {
    RescueService,
    rescueCodeFrom,
    rescueCodeMissionId,
    rescueJobIdFrom,
    rescueTargetFloor,
} from './rescue.service';
import { rescueDifficulty, rescueRewardItem, rescueRewardRp } from '../lib/rescue-reward/rescue-reward';
import { freshSeed } from '../../../shared/lib/util/rng';
import { mintMissionCode, mintRescueCode } from '../lib/rescue-code/mint';
import type { CodeSeed } from '../lib/rescue-code/mint';
import { codeSeedOf, runSeedsOf } from '../../../shared/lib/run-seeds/run-seeds';
import { LayoutSeedService } from './layout-seed.service';

/**
 * The offline half of the rescue board (doc 16 tier 3, doc 05 §4).
 *
 * The board needs a server, an account and two players online at once. A
 * CODE needs none of them: the fallen team reads twenty letters off the
 * screen, and whoever types them in generates the identical dungeon from
 * the identical seed and walks in. That is the whole trick, and it works
 * because the generator is pure and versioned — see
 * `dungeon-generator/generator-version.ts`.
 *
 * ## Where a rescue's money comes from
 *
 * A code rescue accepts as an ordinary MISSION (`player-rescue` kind, id
 * `player-rescue-code-<CODE>`), so it settles through the same claim path
 * every other mission does: RP and the rescuer's reward item are paid by
 * the bulletin board when the run ends. What it cannot pay is the fallen
 * player's THANK-YOU item — that one is held server-side against the job
 * row (`rescueRewardItem`), so it settles through the board when both
 * players are next online. A code rescue is worth doing offline; the
 * thank-you catches up.
 *
 * ## Why the code is the mission id
 *
 * Because it makes every other part of the offline path derivable. The
 * seed the run must start from, the dungeon, the floor, who to look for:
 * all of it is in the id, so `HubWorldScene` can start the right run
 * without a network call and without a new column on the mission doc.
 */

/** A code read successfully, with the world resolved around it. */
export interface RescueCodeReading {
    ok: true;
    code: DecodedRescueCode;
    dungeon: DungeonDef;
    /** Species name for the dex number in the code, when we know it. */
    speciesName: string | null;
    /**
     * The code's PUBLIC seed, as the int32 a run holds it (`seedFor`). An
     * offline code (`code.offline`) is its own layout seed; a salted code's
     * layout seed is the server's answer for it (`LayoutSeedService`).
     */
    seed: number;
    /** The 20 bare symbols — the code's identity (and its mission id). */
    normalized: string;
    /** `H7K2M-…` — the form to show the player. */
    pretty: string;
}

export interface RescueCodeRejection {
    ok: false;
    error: RescueCodeError | 'unknown-dungeon';
    message: string;
    /** The numbers in `message`, for keyed copy (see `decodeRescueCode`). */
    params?: Readonly<Record<string, string | number>>;
}

export type RescueCodeResultOf = RescueCodeReading | RescueCodeRejection;

/** What accepting an SOS code did, in the words the dialog shows. */
export type AcceptSosOutcome =
    | 'accepted'
    | 'wrong-kind'
    | 'own-run'
    | 'locked'
    /** This player's own team is down and waiting for a rescue. */
    | 'sos'
    | 'duplicate'
    | 'full'
    | 'rescues-full'
    | 'expedition';

/**
 * What redeeming an A-OK code did.
 *
 * The two `board-*` outcomes are for an SOS that is ALSO on the Rescue Post
 * (its code is offered beside a board post): `board-unreachable` means the
 * board job could not be taken down, so nothing changed and the player can
 * try again; `board-rescued` means a board rescuer got there first, and
 * Accept & return on the expedition board is the way on.
 */
export type RedeemAokOutcome = 'revived' | 'wrong-kind' | 'no-match' | 'board-unreachable' | 'board-rescued';

/**
 * Why a mission code's run cannot start from here. Every one of them is a
 * sentence in the dialog, and every one mirrors a refusal the hub's own
 * launch would make — but said BEFORE the dialogs close, in words, instead
 * of after the player has been dropped back into the square.
 */
export type MissionRunRefusal =
    | 'wrong-kind'
    /** Already on a floor (the dialog is reachable from the SOS screen). */
    | 'in-run'
    /** The live scene cannot launch a run — only the square's gate can. */
    | 'not-in-town'
    | 'locked'
    /** A team still waits for rescue (`sosStanding`) — the hub refuses every new run. */
    | 'sos'
    /** A parked expedition here would be resumed instead, on ITS seed. */
    | 'parked'
    /** A carried rescue here pins the rescue's seed over the code's. */
    | 'rescue-here'
    /** A salted code, and the server gave no layout seed for it (doc 87 §9.2.3). */
    | 'seed-unreachable'
    /** A salted code, and the server says this build is too old to play it. */
    | 'seed-retired';

export type StartMissionOutcome = 'started' | MissionRunRefusal;

/**
 * The one surface of `HubWorldScene` a mission start needs: its own
 * `launchRun` without the gate dialog (`openDebugRun`). Typed structurally
 * so this service does not import a scene — the same way the test API
 * reaches it.
 */
interface RunLauncher {
    openDebugRun(dungeonId: string): Promise<boolean>;
}

/** One A-OK code this player owes a friend (localStorage, not the save). */
export interface RescueCodeOutboxEntry {
    /** The A-OK code to send back. */
    code: string;
    dungeonId: string;
    floor: number;
    /** Leader of the team that was rescued, when the SOS said. */
    rescued: string | null;
}

const OUTBOX_KEY = 'pmd.rescueCode.outbox';
/** Plenty for a play session; the oldest fall off the end. */
const OUTBOX_MAX = 12;

/**
 * Does a code name this parked run? Its public seed and offline bit against
 * the run's (`runSeedsOf`): a salted and an offline run on the same number
 * are different floors.
 */
function namesRun(reading: RescueCodeReading, run: Pick<PmdRunState, 'runSeed' | 'publicSeed' | 'layoutSource'>): boolean {
    const own = codeSeedOf(runSeedsOf(run));
    return own.seed === reading.code.seed && own.offline === reading.code.offline;
}

/** Lazy dex-number → species-name index (derived data, built once). */
let dexNames: Map<number, string> | null = null;

function speciesNameForDex(dex: number): string | null {
    if (dex <= 0) return null;
    if (!dexNames) {
        dexNames = new Map();
        // Base formes only: a code carries a dex NUMBER, and every forme of
        // a species shares one. First entry wins, and `forme` is what tells
        // Deoxys from Deoxys-Attack.
        for (const species of pmdGenerations.get(9).species) {
            if (species.forme) continue;
            if (!dexNames.has(species.num)) dexNames.set(species.num, species.name);
        }
    }
    return dexNames.get(dex) ?? null;
}

/** National dex number for a species name; 0 when it isn't one we know. */
export function dexNoForSpecies(speciesName: string | null | undefined): number {
    if (!speciesName) return 0;
    const num = getPMDSpecies(speciesName)?.num ?? 0;
    return num > 0 && num <= 2047 ? num : 0;
}

@Injectable({ providedIn: 'root' })
export class RescueCodeService {
    private readonly db = inject(DatabaseService);
    private readonly save = inject(SaveService);
    private readonly progress = inject(ProgressService);
    private readonly run = inject(DungeonRunService);
    private readonly scenes = inject(SceneService);
    private readonly dialogs = inject(DialogService);
    private readonly rescue = inject(RescueService);
    private readonly rescueOffers = inject(RescueOfferEscrowService);
    private readonly auth = inject(PmdAuthService);
    private readonly layoutSeeds = inject(LayoutSeedService);

    // ─── minting ────────────────────────────────────────────────────────

    /**
     * The SOS code for a frozen run — what the fallen player hands out when
     * the board isn't there (signed out, offline, or a friend across the
     * room who doesn't want an account). It carries the run's PUBLIC seed
     * and its offline bit (doc 87 §9.2.3): a rescuer's game turns a salted
     * one into the same layout seed through the server.
     */
    sosCodeFor(
        run: Pick<PmdRunState, 'dungeonId' | 'floorNumber' | 'runSeed' | 'publicSeed' | 'layoutSource'>,
        leaderSpecies?: string | null,
    ): string | null {
        return this.mint('sos', run.dungeonId, run.floorNumber, codeSeedOf(runSeedsOf(run)), leaderSpecies);
    }

    /**
     * The A-OK code a rescuer sends back: the same floor, so the fallen
     * player's game can recognise WHICH of their runs was saved, and the
     * rescuer's own leader so the thank-you has a name on it.
     */
    aokCodeFor(code: DecodedRescueCode, rescuerSpecies?: string | null): string | null {
        return this.mint(
            'a-ok',
            getDungeonByIndex(code.dungeonIndex)?.id ?? '',
            code.floor,
            // The SOS code's own public seed and offline bit, so the fallen
            // player's game matches it to the frozen run (`redeemAokCode`).
            { seed: code.seed, offline: code.offline },
            rescuerSpecies,
        );
    }

    /**
     * A mission code: a dungeon and the public seed a run there will use, so
     * a friend who starts from it walks the same floors (doc 16 "mission
     * share"). Floor 1 because a run starts at the top; no species because
     * a mission is not about anybody.
     *
     * A seed nobody has run yet is salted (whoever starts from it asks the
     * server for its layout seed), except in a build with no server, whose
     * codes are offline: nothing there could ever salt one (doc 87 §9.2.3).
     */
    missionCodeFor(dungeonId: string, seed: number, offline = !this.layoutSeeds.salts()): string | null {
        return mintMissionCode(dungeonId, { seed: seed >>> 0, offline });
    }

    /**
     * A seed for a code nobody has run yet — the same range a fresh run
     * rolls (`DungeonRunService`). `Math.random`, not the gameplay stream:
     * the seed travels in the code, so nothing needs to reproduce the roll,
     * and a draw from the seeded stream would shift every floor after it.
     */
    freshMissionSeed(): number {
        return freshSeed();
    }

    private mint(
        kind: RescueCodeKind,
        dungeonId: string,
        floor: number,
        seed: CodeSeed,
        speciesName?: string | null,
    ): string | null {
        return mintRescueCode(kind, dungeonId, floor, seed, dexNoForSpecies(speciesName));
    }

    // ─── reading ────────────────────────────────────────────────────────

    /** Decode what the player typed and resolve the dungeon it names. */
    read(text: string): RescueCodeResultOf {
        const result = decodeRescueCode(text);
        if (!result.ok) {
            const { error, message, params } = result;
            return params ? { ok: false, error, message, params } : { ok: false, error, message };
        }
        const dungeon = getDungeonByIndex(result.code.dungeonIndex);
        if (!dungeon) {
            return {
                ok: false,
                error: 'unknown-dungeon',
                message: `That code is for dungeon #${result.code.dungeonIndex}, which isn't in this game.`,
                params: { index: result.code.dungeonIndex },
            };
        }
        const normalized = normalizeRescueCode(text);
        return {
            ok: true,
            code: result.code,
            dungeon,
            speciesName: speciesNameForDex(result.code.species),
            seed: seedFor(result.code),
            normalized,
            pretty: formatRescueCode(normalized),
        };
    }

    // ─── the offline rescue itself ──────────────────────────────────────

    /**
     * Take on an SOS code. Accepts as a mission so the run, the marker and
     * the payout all ride the paths a board rescue already uses.
     *
     * Refuses a code for a dungeon this save hasn't unlocked (doc 05 §4
     * rule 2 — a rescue is not a shortcut past the unlock chain), a code
     * for one of THIS player's own frozen runs (somebody else has to come
     * and get you), and any code while a team of theirs is waiting for a
     * rescue itself (`teamAwaitingRescue`).
     */
    async acceptSosCode(reading: RescueCodeReading): Promise<AcceptSosOutcome> {
        if (reading.code.kind !== 'sos') return 'wrong-kind';
        const [progress, states] = await Promise.all([
            this.db.getProgress(),
            this.db.listRunStates(),
        ]);
        if (reading.dungeon.index > progress.highestUnlockedIndex) return 'locked';
        if (states.some(s => s.dungeonId === reading.dungeon.id && namesRun(reading, s))) {
            return 'own-run';
        }
        if (teamAwaitingRescue(states)) return 'sos';
        const accepted = await this.save.acceptMission(this.missionFor(reading));
        return accepted === 'accepted' ? 'accepted' : accepted;
    }

    /** The mission a code rescue rides in on. */
    missionFor(reading: RescueCodeReading): Mission {
        const { code, dungeon, speciesName } = reading;
        const difficulty = rescueDifficulty(dungeon.index);
        // The code the player typed, verbatim — the run this mission
        // rides is re-derived from this id and nothing else.
        const id = rescueCodeMissionId(reading.normalized);
        const targetFloor = rescueTargetFloor(dungeon.id, dungeon.index, code.floor);
        return {
            id,
            kind: 'player-rescue',
            type: 'rescue',
            dungeonId: dungeon.id,
            // The floor the code names, in that dungeon: the same clamp the
            // board's own rescue jobs take (a boss-floor collapse stands on
            // the last regular floor).
            targetFloor,
            client: rescueCodeClient(speciesName),
            target: speciesName ?? 'Substitute',
            difficulty,
            reward: {
                money: 0,
                rp: rescueRewardRp(targetFloor),
                item: rescueRewardItem(difficulty, id),
            },
        };
    }

    /**
     * Redeem an A-OK code against one of my own frozen runs: the offline
     * equivalent of the board flipping a job to 'rescued'. The run goes back
     * to 'active', which is what arms Continue on the hub's expedition
     * board — loot, belly and floor exactly as they were left.
     */
    async redeemAokCode(reading: RescueCodeReading): Promise<RedeemAokOutcome> {
        if (reading.code.kind !== 'a-ok') return 'wrong-kind';
        // The thawed run keeps the wallet until it is resumed, so a wallet
        // still on its way in goes the rest of it first (`save/sos-wallet.ts`).
        const account = this.auth.accountVersion;
        await this.save.holdSosWallets(() => this.auth.accountVersion === account);
        const states = await this.db.listRunStates();
        const frozen = states.find(
            s => s.dungeonId === reading.dungeon.id && namesRun(reading, s) && s.status === 'awaiting-rescue',
        );
        if (!frozen) return 'no-match';
        if (frozen.rescueJobId == null) {
            const { id: _id, updatedAt: _updatedAt, ...rest } = frozen;
            await this.db.saveRunState({ ...rest, status: 'active' });
            return 'revived';
        }
        return this.redeemBoardSos(frozen, frozen.rescueJobId);
    }

    /**
     * An A-OK for an SOS that is also on the Rescue Post: the code was
     * offered beside the board post, and a friend answered it first.
     *
     * The board job comes down BEFORE the run thaws, so no second rescuer
     * can claim a team that is already home (and be paid the thank-you
     * offer for it). Only the board's own "cancelled" (or "expired") lets
     * the thaw go ahead; no answer changes nothing, and the player can try
     * the code again. The offer, if any, goes back to storage through the
     * escrow, exactly as a withdrawal returns it, and the run thaws only
     * once it no longer holds one: a run resumed with an offer still in it
     * would lose the item.
     *
     * The all-clear is noted in the save first (`sosAllClearFlag`): with the
     * job down and the run not yet thawed, a lost answer or a closed tab
     * would otherwise leave an SOS the square settles as given up.
     */
    private async redeemBoardSos(frozen: PmdRunState, jobId: number): Promise<RedeemAokOutcome> {
        const account = this.auth.accountVersion;
        const sameAccount = () => this.auth.accountVersion === account;
        if (frozen.collapseSettlementId) await this.save.setStoryFlag(sosAllClearFlag(frozen.collapseSettlementId));
        const job = await this.rescue.cancel(jobId);
        if (job?.status === 'rescued') return 'board-rescued';
        if (!job || (job.status !== 'cancelled' && job.status !== 'expired') || !sameAccount()) {
            return 'board-unreachable';
        }
        return this.thawBoardSos(frozen, jobId, sameAccount);
    }

    /**
     * An SOS whose board job is down (withdrawn or run out), asked before it
     * is settled as a loss: if its all-clear was typed in, the thaw that was
     * cut short is finished here. `none` is an SOS with no all-clear,
     * `waiting` one that cannot thaw yet and is asked again next visit.
     */
    async finishAllClear(frozen: PmdRunState): Promise<'none' | 'revived' | 'waiting'> {
        const { collapseSettlementId, rescueJobId } = frozen;
        if (!collapseSettlementId || rescueJobId == null) return 'none';
        const account = this.auth.accountVersion;
        if (!(await this.save.getStoryFlag(sosAllClearFlag(collapseSettlementId)))) return 'none';
        const outcome = await this.thawBoardSos(frozen, rescueJobId, () => this.auth.accountVersion === account);
        return outcome === 'revived' ? 'revived' : 'waiting';
    }

    /** Thaw a run whose board job is down: its offer comes home first. */
    private async thawBoardSos(frozen: PmdRunState, jobId: number, sameAccount: () => boolean): Promise<RedeemAokOutcome> {
        if (!sameAccount()) return 'board-unreachable';
        if (frozen.rescueRewardItem) {
            await this.rescueOffers.setOffer(frozen, null, sameAccount);
        }
        const now = (await this.db.listRunStates()).find(
            s => s.id === frozen.id && s.status === 'awaiting-rescue' && s.rescueJobId === jobId,
        );
        if (!now) return 'no-match';
        if (now.rescueRewardItem || !sameAccount()) return 'board-unreachable';
        const { id: _id, updatedAt: _updatedAt, ...rest } = now;
        await this.db.saveRunState({ ...rest, status: 'active', rescueJobId: null });
        return 'revived';
    }

    // ─── mission codes: a run on someone else's seed ────────────────────

    /**
     * Why a run in this dungeon cannot start from here, or null when it
     * can. Asked by the dialog BEFORE it closes, so a refusal is a sentence
     * in place rather than a silent no-op in the square.
     *
     * Each check is one the hub's `launchRun` makes (or one whose seed would
     * quietly win over the pin): the SOS refusal, the parked expedition it
     * resumes on its own seed, and a carried rescue whose seed
     * `claimedRescueSeed` passes to `startRun` explicitly. The lock is the
     * one the hub does NOT make — its world map only lists open dungeons —
     * so a code must not be a way round it (doc 05 §4 rule 2, as for SOS).
     *
     * A team the board has already seen rescued is not waiting: the hub's
     * launch answers it as the gate does, with the expedition board and its
     * Accept & return.
     */
    async missionRunRefusal(dungeon: DungeonDef): Promise<MissionRunRefusal | null> {
        if (this.run.isActive()) return 'in-run';
        if (!this.launcher()) return 'not-in-town';
        await this.progress.whenLoaded();
        if (!this.progress.isUnlocked(dungeon.id)) return 'locked';
        const [states, missions] = await Promise.all([
            this.db.listRunStates(),
            this.save.getMissions(),
        ]);
        if ((await sosStanding(states, () => this.rescue.listMine())).waiting) return 'sos';
        if (states.some(s => s.dungeonId === dungeon.id)) return 'parked';
        const rescueHere = missions.some(
            m =>
                m.status === 'accepted' &&
                (rescueCodeFrom(m.id) !== null || rescueJobIdFrom(m.id) !== null) &&
                (m.missionJson as unknown as Mission).dungeonId === dungeon.id,
        );
        return rescueHere ? 'rescue-here' : null;
    }

    /**
     * Start a run on a mission code's seed, through the hub's own launch.
     *
     * NOT `DungeonRunService.startRun`: that sets a run on the service and
     * changes no scene, and the hub's launch would roll its own seed over it
     * a moment later. The seed is PINNED (`pinNextRunSeed`) and the square's
     * `launchRun` consumes it — so the party broadcast, the scene handoff
     * and every other part of entry are the real thing. The pin is dropped
     * afterwards either way, so a launch the hub refused cannot leak this
     * seed into the player's next ordinary run.
     *
     * Every dialog is closed first, as the hub does before any handoff
     * (`closeGateUi`): a dialog left open would gate input over the floor.
     */
    async startMissionRun(reading: RescueCodeReading): Promise<StartMissionOutcome> {
        if (reading.code.kind !== 'mission') return 'wrong-kind';
        const refusal = await this.missionRunRefusal(reading.dungeon);
        if (refusal) return refusal;
        // The layout seed, before the dialogs close: a salted code with no
        // answer is a sentence here, never a run on other floors under the
        // code's name (doc 87 §9.2.3). An offline code asks nothing.
        const seeds = await this.layoutSeeds.resolveCode({ seed: reading.seed, offline: reading.code.offline });
        if (typeof seeds === 'string') return seeds;
        const launcher = this.launcher();
        if (!launcher) return 'not-in-town';
        this.dialogs.closeAll();
        this.run.pinNextRunSeed(seeds);
        try {
            await launcher.openDebugRun(reading.dungeon.id);
        } finally {
            this.run.pinNextRunSeed(null);
        }
        return 'started';
    }

    /** The live scene, when it is one that can launch a run (the square). */
    private launcher(): RunLauncher | null {
        const scene = this.scenes.getCurrentScene() as unknown as Partial<RunLauncher> | undefined;
        return typeof scene?.openDebugRun === 'function' ? (scene as RunLauncher) : null;
    }

    // ─── the outbox: A-OK codes this player owes ────────────────────────

    /**
     * Remember an A-OK code so the rescuer can read it out later — the
     * rescue happens mid-dungeon, which is the worst possible moment to ask
     * someone to copy twenty letters.
     *
     * localStorage rather than the save: it is a note to self about another
     * player's game, it is worthless once sent, and it must not ride a
     * cloud restore onto a second device.
     */
    rememberAok(entry: RescueCodeOutboxEntry): void {
        const next = [entry, ...this.outbox().filter(e => e.code !== entry.code)];
        this.writeOutbox(next.slice(0, OUTBOX_MAX));
    }

    outbox(): RescueCodeOutboxEntry[] {
        try {
            const raw = localStorage.getItem(OUTBOX_KEY);
            const parsed: unknown = raw ? JSON.parse(raw) : [];
            return Array.isArray(parsed) ? (parsed as RescueCodeOutboxEntry[]) : [];
        } catch {
            return [];
        }
    }

    forgetAok(code: string): void {
        this.writeOutbox(this.outbox().filter(e => e.code !== code));
    }

    private writeOutbox(entries: RescueCodeOutboxEntry[]): void {
        try {
            localStorage.setItem(OUTBOX_KEY, JSON.stringify(entries));
        } catch {
            // A full or blocked storage costs the reminder, never the rescue.
        }
    }

}
