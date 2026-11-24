# multiplayer, wiki and settings call api-time from route definitions (`pmdRoute`)

Epic 74 (ticket 4739's plan), after `pmd-route-core-shared.md`. The
multiplayer, wiki and settings features no longer import the generated client
(`@singularity/contracts/angular`) or the `@singularity/contracts` root.

## What changed

- Multiplayer (`features/multiplayer/services/`), each now injecting
  `HttpClient` in place of a generated service:
  - `FriendsService`: `pmdFriends.*` through `pmdRouteSend`, keeping its own
    `call()` and refusal mapping.
  - `InstallIdService`: `pmdPopulation.pmdRegisterInstall`.
  - `PopulationService`: `pmdPopulation.pmdGetPopulation`.
  - `PlayerProfileService`: `pmdHome.pmdGetWorldPlayerCard`.
  - `TurnCredentialsService`: `pmdWorld.pmdGetTurnCredentials`.
  - `WorldTicketService`: `pmdWorld.pmdMintWorldTicket`.
  - The last five go through `pmdRoute`.
- Wiki (`features/wiki/`):
  - `WikiCommentsService`: `pmdWiki.*` through `pmdRouteSend`.
  - `WikiVotesService`: `pmdWiki` and `pmdPatchNotes` vote routes through
    `pmdRouteSend`.
  - `PatchNotesService`: `pmdPatchNotes.pmdListPatchNotes` through `pmdRoute`.
  - The three specs' header comments now name the route definitions.
- Settings: `audio-settings-dialog.component.ts` takes `AuthProviderName` from
  `@singularity/auth-contract`, and its spec takes `AuthIdentity` from there
  too, with the providers as plain `'google'` / `'twitch'` literals.

## Behavior (decided)

- Integer path and query parameters go in their wire form, as strings
  (`String(id)`, `String(limit)`), because the routes declare them with
  `intParam()`, whose `z.input` is a string. The URLs sent are the same as the
  generated client's (`/pmd/friends/requests/42/accept`, `?limit=20`), so the
  unit specs' `HttpTestingController` expectations did not change.
- `WikiVotesService`'s `WIRE_VOTE` table is gone. The route's body takes the
  contract's `WikiVoteValue` (`'up' | 'down'`) as it is. The generated enum was
  only a respelling of those two strings.
- Every request still goes with credentials, through `pmdRoute`, as before.
  So does the public population read and the patch notes read. Neither renews
  a session on a 401, as before.

## Not done

- `features/home/**` (`HomeService`, `FriendPlotsService` and the specs that
  stub `PmdHomeService`) still use the generated client. They were not in this
  ticket's list.
- `app.config.ts` still calls `provideApi(...)` for the features left on the
  generated client.

## Verification

- `pnpm run typecheck`: pass (all five projects, cold cache).
- `pnpm run lint`: exit 0. The first run was on a cold cache, which amounts
  to a `--no-cache` pass.
- `pnpm run test:dir`:
  - `src/app/features/multiplayer`: 120 files, 2300 passed.
  - `src/app/features/wiki`: 12 files, 208 passed.
  - `src/app/features/settings`: 11 files, 144 passed.
- Other specs that read these services (`town/ui/player-card`,
  `town/ui/hub-online-badge`, `home/ui/dialog/home-visit-dialog`,
  `restaurant/ui/dialog/zosma-row`, `shared/lib/http`, `shell`) passed under
  `vitest.dir.config.ts`: 43 files, 375 passed.
- `ng test --include='src/app/features/settings/**/*.spec.ts'` with a 6 GiB
  heap: 11 files, 144 passed.
- No e2e spec was changed or run. The paths the e2e stubs route
  (`zosma-party`, `player-counter`, `wiki-navigation`) are unchanged.
- The full `pnpm run test` was not run. The ticket's acceptance list does not
  include it.
