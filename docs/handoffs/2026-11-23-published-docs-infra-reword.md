# Handoff: infrastructure reworded out of the docs that will be published

Epic 74, open-source tree audit, action 7 (and the §1.1 rows it covers).
Docs only. Nothing was made public and no repository setting changed.

## What landed

- **Design docs 49, 50 and 52** describe the connectivity design (ICE,
  TURN for signed-in players, the Zosma relay) without naming machines,
  providers, sizes, the cluster's tooling, private repositories or
  firewall changes. Hosts are roles now: "an EU server the project already
  runs", "the US API server", "the deployment configuration".
- **Doc 52's TURN runbook is cut, not reworded.** §2.6 now says what the
  code needs from the deployment (the shared secret, the advertised URLs,
  the 503 fallback), and the original steps are in the PR description
  under "moved private". So are §2.2's apply record, the DNS and TLS
  operational bullets, and the acceptance-evidence pointers in §2.3 and
  §2.4. Every section number survives (§2, §2.1 to §2.6), and so does the
  coturn configuration block in §2.3, with the addresses as placeholders.
- **Upload commands with the bucket and CLI profile are cut** from doc 68
  (two blocks), doc 69's G7 row, `sprite-asset-authoring.md` §4 and
  `reference/world-map-art/README.md`'s Publication section. Each is now
  "a maintainer uploads X under key Y", and the commands are in the PR
  description.
- **Doc 24's admin routes** are "maintainer tools, admin only", with no
  private source paths. `debug-tools.md` no longer names the admin route or
  its configuration variables.
- **Docs 14 and 72** no longer name the bucket or profile; doc 10 and
  doc 43 no longer name the TURN host or the auth helper.
- **The design README**: rows 49, 50 and 52 reworded, and the playtest
  round's CI paragraph (workflow files, image and namespace names) is cut
  to the PR description and replaced by one sentence.
- **`STATUS.md`'s Hosting row**, the **patch-notes README** (the private
  branch name and the workflow names) and **`pixellab-ids.md`** (the
  account balance) reworded.
- **"Fleet" vocabulary in `docs/design/`**: every provenance line and
  process note now says "automated job", "planning run" or "job runner".
  Job and ticket numbers are kept, since they are the record.

## Behavior (decided)

- Runbook and operational text (apply records, owner steps, upload
  commands, the CI pipeline description) moved verbatim to the PR body.
  Design text that only named a host was reworded in place.
- Quoted owner words that named a host were trimmed with a bracketed
  paraphrase, not rewritten.
- `FLEET_AGENT_JOB` in doc 26 is left as it is: it is an environment
  variable a script reads, so renaming it belongs with the code sweep
  (audit action 9).
- Not touched, because other tickets own them: `docs/handoffs/`,
  `docs/archive/`, `docs/review/`, `docs/audit/`, `asset-cdn.md` and
  `asset-pipeline.md` (moving private, action 6), and
  `art/themed-house-2474/` with its upload script (action 8). CI run ids
  stay (the audit calls them fine to publish).

## Verified

- `pnpm run lint` and `pnpm run lint:spelling`.
- `pnpm run validate:patch-notes` (37 notes valid).
- The two specs that read design-doc text, `placeholder-art.spec.ts`
  (doc 31) and `retro-list-sweep.spec.ts` (doc 29), and
  `wiki.content.spec.ts`.
- No code comment cites a renamed heading's anchor; every `doc 52 §n`
  citation still lands on its section.
