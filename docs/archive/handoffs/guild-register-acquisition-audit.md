# Guild Register acquisition audit — ticket 2259

Operator source audit, refreshed 2026-10-15. This document changes no runtime behavior, registration policy or production configuration.

Initial pre-PR912 acquisition source was read on 2026-10-14 at `aaa4b56d529e408e89a52f26b0ba8240e9bda23a`; the original handoff was prepared on canonical `a2d8d0de7` including the separate Team/Storage filter change. The initial API source snapshot was canonical `3b26397be845546fd5695d5003109c03566e95e0`: controller, service, registered-Pokémon entity, Brobot transfer service and vault service were verified byte-identical to the read-only checkout. Private operator evidence retains the exact blob hashes, board snapshot and proposed child bodies.

## Current source checkpoint — 2026-10-15

The current source review uses PMD `33c444c0b2a32be74036fb8a2febf4b66261d647`,
API `15d5b91f5fba1b51e049a27be37db4f11014fb57` and shared contracts
`bf164faa4638536e5da96513ee3805df8ebe9339`. These are source observations,
not claims that those commits are deployed.

- The canonical client adapter from [PMD PR #912](https://github.com/brother-bill/pmd-online/pull/912)
  is merged. It uses the shared Ed25519 verifier and preserves account/save
  ownership and expiry checks. The old verifier mismatch below is historical.
- The shared `PMD_REGISTRY_PUBLIC_KEY` source constant is still empty.
  `DojoSessionService.seatAttested()` still returns `true`; the client adapter
  alone has not implemented the requested competitive eligibility gate.
- The API controller still exposes starter, partner and raid acquisition routes,
  with no wild run/recruit, pond catch or peer-binding endpoint. Its attestation
  selects active, roster-held rows. Source inspection does not establish live
  server configuration or independently witnessed gameplay.
- Vault withdrawal still makes a Pokémon terminal `transferred` / `roster`.
  `PmdService.reconcileRegister()` still classifies recognized register UUIDs
  outside the player's active roster rows as foreign. The withdrawal retention
  repair #2289 and shared history prerequisite #2295 remain separate work;
  their private board entries do not prove a canonical fix or deployment.
- The Team seal filters and Storage category filters are source-merged in
  [PMD PR #909](https://github.com/brother-bill/pmd-online/pull/909).
  Filtering does not submit a Pokémon for review or grant a seal.

Recheck these exact sources before implementing follow-ups: PMD
`src/app/core/services/registry/registry.service.ts`,
`src/app/shared/lib/registry/attestation.ts`,
`src/app/core/services/party/dojo-session.service.ts` and
`src/app/core/services/fishing/fishing.service.ts`; API
`src/app-modules/pmd/pmd.controller.ts`, `pmd.service.ts` and
`market/vault.service.ts`; shared `libs/pmd-shared/pmd-contracts/src/attestation.ts`.
The API/shared paths are read-only dependencies for this PMD ticket, owned by
another shell. No keys, production data or generated outputs were changed.

## What registration means today

Registration is automatic for supported server acquisition rules; no administrator approves each Pokémon. A server register row owns its uuid, immutable species/dex/shiny and provenance; synced gameplay stats are mirrored separately. Local unsealed Pokémon remain playable. A local `registered` flag/origin or presence `vf` is presentation, never sufficient evidence to create a register row or sell one. The server does not watch dungeon combat or fishing reactions.

| Acquisition | Actual source and server evidence | Actual local seal handling |
| --- | --- | --- |
| Personality quiz | PersonalityQuizScene calls RegistryService with acquired nature/species; authenticated starter route validates shared nature table, always nonshiny, unique account+starter+nature (16 natures). It does not witness quiz answers. | Only a schema/identity-compatible active server mint receipt adopts uuid/seal; failures queue without blocking roster/play. |
| First partner | Quiz scene registers the pick; shared shortlist, always nonshiny, one account+partner origin key. | Same verified mint receipt/queue path. |
| Weekly raid prize | DungeonScene and held-prize claim use stored acquisition week. Server accepts only current game week, chooses schedule species and server shiny roll (current shared chance is intentionally 1), uniqueness remains after release. It does not verify the client beat the raid. | Receipt validation prevents a mismatching local identity being sealed. A queued old week may become permanently refused after rollover; do not promise all offline claims eventually seal. |
| Trade/vault/parcel | Trades/parcels move active register ownership/holders. Withdrawal intentionally sets `status: transferred` and `holder: roster`: the one-way door makes the Pokémon client-authoritative and unregistered forever (doc 24 §2.4). | Client retains uuid/vaultId as history and no seal, consistent with terminal withdrawal. Actual defect: server save reconciliation incorrectly treats this current-owner terminal uuid as foreign and strips it from cloud saves. Repair cloud retention without reactivating registration (#2289). |
| Brobot transfer | Linked Twitch account and actual server Brobot Pokémon, deterministic uuid/origin key, transactional transfer ledger and replay rules. | BrobotTransferService passes canonical `row.createdAt` into `addToRoster` as `registeredAt`; existing verified identity preserved. |
| Ordinary wild recruit | Local KO/recruitment RNG and private owner roster; DungeonScene inserts origin wild, no register call. Party clients need not share recruitment RNG stream. | Unsealed; no generic mint/run-report endpoint or queued request that can legitimately seal it. |
| Story/revisit boss and Pit trial | Local boss offer/prize; origin boss. Prize ledger records authored trial metadata but does not mint register rows. | Unsealed; weekly raid is the separate supported rule. |
| Pond catch | FishingService local rollBite chooses pool/rod/Keeper eligibility, rarity/size; resolvePokemon inserts level 5, origin pond in storage. | Unsealed; no server cast/catch receipt or mint route. |

## Missing features and trust boundaries

Doc 28 §3.1 run/start and run/end, PmdRunReport, spawn-set contract and recruit validation are a proposal, not shipped functionality. Current RegistryService.isMintable permits only quiz/partner/raid; its drain retires old generic mint requests without POST and retains/prunes legacy run reports without POST. No corresponding run/recruit/pond routes or report entity were found in canonical server source. Adding a fourth origin to the client allowlist would produce false requests, not provenance.

Doc 28 recommendations of 3 recruits/run, 8/day, 1 shiny/day, 15 seconds/floor, a 12-hour run and a 48-hour replay window are not live checks. The document also conflicts over whether offline run start can be reconstructed on replay. Recommended resolution: server timestamps/authorization bound the window; a queued client timestamp never creates evidence of a witnessed earlier run. Existing/offline Pokémon stay playable and unsealed if no valid prior evidence exists.

PmdSave keeps latest plus three superseded client-authored snapshots; its savedAt is the client's stamp. Neither snapshot longevity nor the unlock audit makes combat, shiny or rod/Keeper unlocks independently witnessed. Admin unlock audit/recheck exists, but is not a registration approval queue or a seal-granting endpoint. Do not turn it into one by implication.

A future bounded protocol may vouch for authorized species/rare-coat/rate eligibility; it cannot prove a monster was defeated or a player timed a strike. Define how server-authorized immutable identity is actually used by future online gameplay before implementing receipts. If a receipt disagrees with an already acquired local Pokémon, keep that Pokémon; never silently repaint it or attach a false seal. Client-selected local name/seed/clock/shiny/progress flags cannot authorize arbitrary rows. Rare/boss eligibility must use explicitly accepted server evidence or fail closed. No generic historical-roster conversion is implemented; doc28's later Form4-B proposal is not an available button.

## Competitive eligibility is also incomplete

Historical pre-PR912 finding at the initial snapshots above: DojoSessionService.seatAttested returned true, and the legacy client expected an object/count payload and ECDSA P-256 while the server returned base64 signed bytes with individual Pokémon/mirror facts using Ed25519. Both verification-key constants were then empty.

Ticket 2276 / PR912 is now merged at canonical PMD `8dd632ffaa51cd054b0e626ebde8822ef295985e` (2026-10-14). Its client adapter validates canonical Ed25519 signed bytes and retires incompatible or stale account/save-owned cache responses. This completes the adapter source, not competitive eligibility: the public verification key remains unconfigured, Dojo's always-true gate remains, and selected-fighter/account/peer proof binding is unresolved. Market ownership/row validation is enforced; ordinary cooperative play is not blanket seal-gated.

Preserve the completed canonical AttestationResponseSchema/verifyAttestation adapter and its exact signed bytes. The remaining implementation must gate the actual selected participant and its mirror, bind proof to peer/account/session, invalidate stale/late callbacks and refuse before tickets/betting are committed. A signed count/vf is insufficient. Keep local/solo menus and play; offline competitive peers can use valid cached proof, otherwise receive an honest localized refusal. Source may fail closed with no key, but usable verified online PvP requires the operator to publish the genuine existing server public key and check server/key agreement; never generate replacement production keys in a worker.

## Existing ticket mapping and exact recommended children

- #2258 / PR #909 is now merged: Team seal filters and Storage categories only, not registration trust. #2261 obsolete translation cleanup is related UI work. Do not mix receipt/crypto/Dojo changes into that lane.
- #2089 is source-versus-packaged library resolution/build guards, with explicit no entity/OpenAPI/wire changes. It does not repair the client attestation protocol.
- #1940 is completed PMD test setup/consolidation, no gameplay changes. #1952 / PR #889 is merged sign-in/provider/PKCE bearer callback work, not Guild proof.
- #2263 architecture has child #2265 / shared PR #940 merged at `b593fa5f535fa4edb41c80cecc50ebb7cb430994` (source `86db55b482395b2e5738fbca6dde207cdc34bfbf`). Actual source changes are portable base64/owned buffers/Ed25519 types and register own-property checks, not acquisition routes or client verifier repair. Preserve them. Future shared changes use current canonical source, not stale generated/dist aliases.
- The initial audit of 442 retained board records and direct related-ticket reads contained no live duplicate field-report/pond proof, withdrawn roster cloud-retention or Dojo proof repair implementation. Historical API Guild Register merge evidence is #39; existing source/specs prove those three bounded mint routes, not the proposed field report. This inventory does not assert knowledge of removed historical tickets.

Recommended dependency order (completed source work is identified explicitly):
1. Preserve legitimately withdrawn Pokémon in cloud saves (#2289, four API service/spec paths). Its local checked candidate still awaits shared schema #2295 and approved source publication; these are not canonical server fixes yet. The original seal-restoration proposal #2275 was abandoned after checking actual terminal withdrawal semantics; do not grant active Guild eligibility.
2. Canonical Ed25519 client adapter (#2276/PR912): source merged at PMD `8dd632`; preserve it rather than redispatching this completed work.
3. Review the prepared Dojo peer-binding architecture (#2277), then narrow and declare implementation lanes. The adapter dependency is satisfied, but exact transport/account possession and selected-fighter binding remain separate work; genuine public-key configuration is also a release prerequisite. Source/checks only; browser proof batched.
4. Review the prepared wild/pond architecture (#2278). It remains planning only; genuine server-owned rod/Keeper eligibility is unresolved. Narrow contracts/catalog generator, backend/operator-migration and client integration children after immutable gameplay identity/replay semantics are reviewed. No speculative endpoints or client-assertion minting in current UI.

The operator filed #2276 (canonical attestation adapter), #2277 (Dojo proof architecture), #2278 (wild/pond provenance architecture) and #2289 (withdrawn roster cloud retention). #2275's proposed seal repair was abandoned without source changes because it contradicted deliberately terminal withdrawals. The adapter is now canonical; Dojo implementation still waits for reviewed peer-possession/fighter-binding transport and declared implementation lanes. Full proposed bodies, exact touches/dependencies, meaningful test acceptance and safeguards are retained on those board tickets and in the private operator child draft. This audit itself dispatches nothing and edits only this handoff. The Dojo and wild/pond architecture children have separate documentation lanes; their implementation source paths are proposals to be narrowed after architecture review. All development uses the owner's batch policy and deployment hold.

Correction evidence: initial canonical API `3b26397` VaultService.withdraw sets terminal transferred/roster at line524; the market integration explicitly asserts finality; attestation selects only active/roster. The exact reconcileRegister method reproduced a current-owner withdrawn roster entry being stripped as foreign. That is a cloud-retention defect, not missing active registration. No withdrawal or competitive eligibility policy was changed by this audit.
