# Co-op Kecleon accounting

Each deterministic shop ware enters the shared item ledger before claims. Host-ordered claims create unpaid debt for the shopper, whether that shopper is host or guest. Payment and explicit returns settle debt; item use and ordinary drops do not. Theft, assault and unpaid departure make the floor hostile for everyone.

Operator review reproduced a debt-erasure bug in the first implementation: after claiming a ware, dropping another item on its original tile replaced the only debt record. Unpaid claims now have a separate instance-keyed ledger. It survives snapshots and host migration, participates in the shared hash, and is validated at the parse boundary. Paying after a tile replacement clears the debt without removing the newer floor item. Older snapshots derive the initial debt ledger from their priced claims.

The branch was integrated with Phaser 4, the generic intent sequence/floor delivery mechanism, expected-peer host election, parked-stairs continuation, and the co-op mission plan before verification. Obsolete per-action retry fields were not restored during conflict resolution.

Validation: 7,527 unit tests including the reproduced original-tile overwrite, snapshot round trip, payment, returns, duplicate transactions, guest/host parity, and departure; all 63 browser tests passed without retries. The browser suite covers the actual checkout prompt and does not by itself establish a two-browser shop session; shared authority is covered by the reducer/host tests. Lint/custom rules and app/spec typechecks are required before merge.
