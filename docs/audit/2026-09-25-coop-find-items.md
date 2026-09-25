# Co-op find-item objectives

The owner-aware run plan now includes find-item jobs. Each distinct mission ID stages its own item; ordinary loot cannot satisfy these staged objectives. A helper's pickup is arbitrated by the host, removed from the helper's optimistic inventory and transferred to a present accepted owner. Shared copies of the same daily objective share one physical item and each accepted ledger can record the objective. The recipient may temporarily exceed bag slots; normal run-end inventory settlement handles the excess.

Find evidence survives parking and resuming a run, completes on a live exit and is cleared after final defeat. Full-bag swaps preserve the quest claim before replacing the floor tile with the exchanged item.

Operator review found a mission identity bug: raw JSON string comparison treated identical mission contracts with reordered properties as different. The added regression failed before the fix. Both plan union and accepted-ledger matching now compare schema-normalized contracts, including nested rewards. Changed objectives or rewards remain unequal.

Known follow-up: ticket #851 covers a helper picking up an objective while all negotiated owners are disconnected, transport-ID remapping and durable claim replay after a floor tile is overwritten. This change does not establish reconnect-safe quest transfers. No live two-client find-item probe has been completed; coverage here is protocol/scene regression tests plus the existing browser suite.
