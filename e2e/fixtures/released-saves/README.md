# Saves written by released versions

One file per release: every IndexedDB database of a small, made-up save, as that release stored it. `released-save-opens.spec.ts` puts one back and opens it with the build under test.

- `2026.12.19.json`: `2026.12.19+579d11c`, from before the local-only collections were folded into `pmdLocal` (doc 74).
- `2026.12.22.json`: `2026.12.22+51242ad`, the last release on RxDB 16.

The game wrote the Pokémon, items, money, records and the suspended run. The trade, grant, transfer and quiz rows are the samples of `save-samples.testing.ts`, put into the release's own databases. Never add a player's save here: this repository is public.
