# SIC task board

A static, read-only view of [SICEscrow on Base](https://basescan.org/address/0x6a156bb17046cb941b79ac7691b242163f98a472). No build step, wallet, keys, analytics, remote scripts or backend. Covered by the repository's MIT license.

## Run locally

From this directory, run `python3 -m http.server 8000 --bind 127.0.0.1` and open <http://127.0.0.1:8000/>. On Windows use `python` in place of `python3` if needed.

## Deploy

Publish `index.html`, `board.css`, `board.js` and `app.js` together in one directory. On a GitHub Pages fork, put just those four files at the root of a dedicated Pages branch, then choose that branch and `/(root)` under Settings → Pages → Deploy from a branch. Relative paths work under a project subdirectory.

## Read the board

- Fetches a snapshot on load, refresh, page change or RPC change. Relative times update locally. No network polling.
- Reads the chain ID and latest block, then calls `VERSION()`, `nextTaskId()` and `getTask(uint256)` at that block. The adapter expects chain 8453 and SICEscrow-0.3.0. It decodes the eleven static words in [the Task struct](../../src/SICEscrow.sol) and formats six-decimal USDC with BigInt.
- Newest IDs first, up to 20 per page. Counts and amounts describe the full page. Filters narrow the visible rows without another RPC call. In progress includes Assigned, Submitted and Disputed. Closed includes Accepted, Resolved, Refunded and Cancelled. The deadline is the task deadline even after closure.
- The contract clears the locked amount when a task closes. **Posted** uses the original gross amount from `TaskPosted` for closed tasks. **In escrow** uses the current amount. Neither is a net payment. A BaseScan link opens the posting transaction if known, otherwise the contract reader for lookup by task ID.
- Historical logs are best effort. Two block timestamps estimate the block near each posting time. The board queries narrow windows, merging overlaps, at most five ranges per batch. It checks the contract, event signature, ID, poster, deadline and spec hash. An RPC log limit or a change in block cadence may leave a closed task's original amount unknown. Its balance stays visible and the posted total is suppressed.
- RPC settings accept a public HTTPS JSON-RPC endpoint with browser CORS and batch support. No credentials are needed. The setting lasts for this tab's current page load. The endpoint sees your IP and public reads. Defaults are `https://base-rpc.publicnode.com` then `https://mainnet.base.org`. A failed core read retries the whole snapshot once per remaining endpoint. Each batch times out after ten seconds. If all fail, the last good snapshot stays visible with a warning.

## Check

With Node 22 or later, run `node --test board.test.cjs` for offline checks. Set `SIC_LIVE=1` to include a public, read-only Base check.

Manual check at Base block 70101215: tasks 1–4 were Accepted. The four posting transactions showed 1, 5, 5 and 5 USDC, totaling 16.00 USDC. The remaining balance was 0.00 USDC. Open each transaction on BaseScan to compare its TaskPosted log. Select Open, then Accepted, then All. No RPC requests should appear while filtering. Disable networking and refresh to verify that existing rows remain visible.
