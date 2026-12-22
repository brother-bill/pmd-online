import { Injectable, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { ItemGrantService } from '../../../core/services/grant/item-grant.service';
import { RegistryService } from '../../../core/services/registry/registry.service';
import { SaveService } from '../../../core/services/save/save.service';
import { ScreenNoticeService } from '../../../core/services/screen-notice/screen-notice.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { getItemDef } from '../../../shared/config/item-registry';
import { loadPmdDex } from '../../../shared/lib/pokemon-data';
import type { PmdEgg } from '../../../shared/lib/records/egg-records';
import { hatchlingRosterOrigin } from '../../../shared/lib/roster/hatchling-origin';
import { eggMovesFor } from '../../dungeon/lib/progression/move-learn';
import { getDefaultMoveset } from '../../dungeon/lib/turn-system/entity-stats-factory';
import { eggSeed, hatchItem, hatchMoves, hatchRosterId, hatchShiny } from '../lib/eggs/egg-hatch';
import { eggReady } from '../lib/eggs/egg-state';
import { EggService } from './egg.service';

/**
 * What a hatch did (doc 91 §2.3, §4), each said in words by the dialog:
 *
 * - `hatched`: the Pokémon is on the roster (in storage, not the party), with
 *   its egg moves and the egg item it brought, if any. `itemGiven` is false
 *   while the item has no registry row to be handed over as (EG-7).
 * - `none`: no Egg waits where a hatch in town can reach it.
 * - `not-ready`: the steps or the day are not met yet on the trusted clock.
 * - `roster-full`: at `BALANCE.rosterCap` here, or at the register's own cap
 *   (its 409 says which); the Egg waits, never lost.
 * - `register-not-yet`: the register's clock says not yet.
 * - `register-unreachable`: the register did not answer; the Egg waits.
 */
export type EggHatchOutcome =
    | {
          kind: 'hatched';
          pokemon: PmdRosterEntry;
          eggMoves: string[];
          itemId: string | null;
          itemGiven: boolean;
          registered: boolean;
      }
    | { kind: 'none' | 'not-ready' | 'roster-full' | 'register-not-yet' | 'register-unreachable' };

/** The mission id inside an Egg's grant id, `mission:<id>:egg` (`eggGrantId`); null for any other. */
export function eggMissionId(eggId: string): string | null {
    const match = /^mission:(.+):egg$/.exec(eggId);
    return match ? match[1] : null;
}

/** The grant id an Egg's item is handed over under: one per Egg, so it is paid once. */
export function eggItemGrantId(eggId: string): string {
    return `${eggId}:item`;
}

/**
 * The hatch (doc 91 §2.3, §4, §6, EG-6).
 *
 * An Egg hatches in town only, from its row in Kangaskhan's storage (the
 * bag tab's Egg, or the Eggs tab), once BOTH halves are met on the server's
 * trusted clock: walked `BALANCE.eggs.hatchSteps` in the bag, and the
 * instant past `eggHatchDueAt` of its arrival. A device clock moved forward
 * hatches nothing, because an untrusted clock is never due.
 *
 * The hatchling joins the roster in storage, at level 1, knowing its
 * level-1 moves and an egg move in each empty slot (`hatchMoves`). For a
 * signed-in player the register mints it first (`RegistryService.mintEgg`),
 * whose uuid is its roster id and whose coat it wears. A guest's, or one the
 * register will never mint, is the local add a guest's recruit gets, its
 * coat the recruit rule's. Every draw is the Egg's id's, so a hatch retried
 * after a cut-off write hatches the same Pokémon, under the same id, which
 * the roster write takes as the one it already has.
 *
 * Writes go roster first, then the Egg's record (`EggService.markHatched`),
 * then the egg item's grant: a write cut off in between leaves an Egg that
 * hatches into the same entry again, never two Pokémon or none.
 */
@Injectable({ providedIn: 'root' })
export class EggHatchService {
    private readonly eggs = inject(EggService);
    private readonly save = inject(SaveService);
    private readonly registry = inject(RegistryService);
    private readonly clock = inject(ServerClock);
    private readonly grants = inject(ItemGrantService);
    private readonly notices = inject(ScreenNoticeService);
    private readonly trans = inject(TranslationService);
    private readonly crashReports = inject(CrashReportService);

    /** The hatch in progress, so a second press waits for the first. */
    private running: Promise<EggHatchOutcome> | null = null;
    /** Eggs whose "about to hatch" notice this session has shown. */
    private readonly noticed = new Set<string>();

    /** The server's trusted instant, or null: the Egg's day is never read off the device. */
    private now(): number | null {
        return this.clock.trusted() ? this.clock.now().getTime() : null;
    }

    /** The waiting Egg if it can hatch now, here in town; null otherwise. */
    async readyEgg(): Promise<PmdEgg | null> {
        await this.eggs.stampArrival();
        const egg = await this.eggs.hatchable();
        return egg && eggReady(egg, BALANCE.eggs.hatchSteps, this.now()) ? egg : null;
    }

    /** Hatch the waiting Egg, if it may (see the class doc). One at a time. */
    hatch(): Promise<EggHatchOutcome> {
        this.running ??= this.run().finally(() => (this.running = null));
        return this.running;
    }

    private async run(): Promise<EggHatchOutcome> {
        await this.eggs.stampArrival();
        const egg = await this.eggs.hatchable();
        if (!egg) return { kind: 'none' };
        if (!eggReady(egg, BALANCE.eggs.hatchSteps, this.now())) return { kind: 'not-ready' };
        if (!(await this.save.canAddToRoster())) return { kind: 'roster-full' };
        const missionId = eggMissionId(egg.id);
        const mint = missionId ? await this.registry.mintEgg(missionId, egg.species) : ({ kind: 'refused' } as const);
        if (mint.kind === 'not-yet') return { kind: 'register-not-yet' };
        // The register counts its own active rows, which can be at the cap
        // while this device's roster is not (a Pokémon in the vault, another
        // device's recruit): the remedy is the same Set free (doc 93 §5.3).
        if (mint.kind === 'roster-full') return { kind: 'roster-full' };
        if (mint.kind === 'unreachable') return { kind: 'register-unreachable' };
        const minted = mint.kind === 'minted' ? mint.pokemon : null;

        await loadPmdDex();
        const seed = eggSeed(egg.id);
        const levelOne = await getDefaultMoveset(egg.species, BALANCE.eggs.hatchLevel);
        const { moves, eggMoves } = hatchMoves(levelOne, eggMovesFor(egg.species), seed);
        const itemId = hatchItem(egg, seed);
        const pokemon = await this.save.addToRoster(egg.species, BALANCE.eggs.hatchLevel, {
            id: minted?.id ?? hatchRosterId(egg),
            moves,
            shiny: minted ? minted.shiny : hatchShiny(seed),
            // Fixed at turn-in by the floor (§3.3); null is genderless, never rolled.
            gender: egg.gender,
            // The roster, not the party (§4).
            toStorage: true,
            // `egg` once the deployed api-time accepts it in a save, `unfiled`
            // until then (`BALANCE.eggs.saveOriginEgg`).
            origin: hatchlingRosterOrigin(),
            ...(minted ? { registeredAt: minted.createdAt } : {}),
        });
        if (minted) this.registry.recordMinted(minted.id).catch(this.crashReports.reportRejection('eggs/mint-ledger'));
        await this.eggs.markHatched(egg.id, { rosterId: pokemon.id, itemId, hatchedAt: this.now() ?? Date.now() });
        const itemGiven = itemId ? await this.giveItem(egg.id, itemId) : false;
        return { kind: 'hatched', pokemon, eggMoves, itemId, itemGiven, registered: minted !== null };
    }

    /**
     * Hand an Egg's item over (doc 91 §6): an ordinary stack, through the
     * grant ledger under the Egg's own grant id, so it is paid once. An item
     * with no registry row yet (the egg items' rows are EG-7's) waits in the
     * binding, and `deliverOwedItems` hands it over once the row exists.
     * Whether it was handed over.
     */
    private async giveItem(eggId: string, itemId: string): Promise<boolean> {
        if (!getItemDef(itemId)) return false;
        await this.grants.grant({ id: eggItemGrantId(eggId), itemId, qty: 1, source: 'egg' });
        await this.eggs.markItemGiven(eggId);
        return true;
    }

    /** Every bound egg item not handed over yet whose registry row now exists. Run at hub entry. */
    async deliverOwedItems(): Promise<void> {
        for (const egg of await this.eggs.bindings()) {
            if (!egg.itemGiven && egg.itemId) await this.giveItem(egg.id, egg.itemId);
        }
    }

    /**
     * Back in town with an Egg that can hatch (doc 91 §2.3): one notice,
     * once per Egg a session, saying so and where. No dialog opens by itself.
     */
    async noticeIfReady(): Promise<boolean> {
        const egg = await this.readyEgg();
        if (!egg || this.noticed.has(egg.id)) return false;
        this.noticed.add(egg.id);
        this.notices.show({ text: this.t('story.eggs.notice.moving'), dismissLabel: this.t('story.eggs.notice.dismiss') });
        return true;
    }

    private t(key: string): string {
        const value = this.trans.instant(key);
        return typeof value === 'string' ? value : key;
    }
}
