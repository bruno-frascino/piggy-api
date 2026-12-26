# Portfolio accounting foundation

Status: increment 1 specification delivered; increment 2 implementation is complete.
Opening previews, inactive drafts, cash replay/reconciliation, gated manual and supported
Kraken trade posting, cash-only live deposits/withdrawals, audited execution corrections,
terminal manual trade voids, live funding corrections/reversals, and capability-aware ordinary
BUY/SELL routing are implemented.
**Reviewed per-account confirmation (2F) is implemented.** Only an explicit user confirmation
can enable one eligible real account; saving/reviewing a draft and ordinary capability lookup
never activate accounts. No real account has been activated during development. Imported voids,
financial moves and deletion remain explicitly blocked, not required to become unrestricted
before launch.
**Increment 3 is complete: 3A-3H are delivered under the approved release policy.**
Equity/ETF cash distributions support audited replacements and terminal reversals. Complex AMIT,
automated estimates and crypto staking remain unsupported. **3B, same-currency paired cash-transfer
posting/history, and 3C, paired transfer corrections/reversals, are complete.** Direct edits,
one-sided transfer revisions and holdings transfers remain blocked. **3D, explicit same-account
FX posting/history, and audited fixed-identity FX revisions (3E), are implemented and verified.**
**3F, statement-supported dividend-reinvestment posting/history, is complete.** One atomic
command records income once and creates a new parcel, with account-paid residual cash only.
**3G, paired audited reinvestment corrections/reversal, is complete.** Independent financial
edits remain blocked, and effective parcel sales must be voided before paired changes.
**3H, stock splits/consolidations, is complete and released with explicit unsupported gates.** The user approved the initial scope;
parcel projection, command preparation, review, additive persistence, split-aware CGT
reading and position recomputation are implemented. Opening and current source inventory now
replay retained splits, and fingerprints include their action/effect evidence. Proposed-sale
review and dated reinvestment entitlement now share this validated inventory, behind the existing
account-wide write guards. Audited split continuation now validates retained actions in the shared
account audit chain without creating cash operations. An internal locked, source-fresh atomic split
writer now applies exact parcel effects and advances that chain. Protected split posting,
retained-history and terminal-reversal routes and an online-only account UI expose that writer
without exposing raw parcel effects. Read-only realized-trade
statistics now replay split-aware sales and allocate original acquisition cost by exact parcel
fractions; incomplete or inconsistent split evidence fails closed. The existing positions read
route now provides validated split-adjusted remaining quantity, cost basis, fees and average unit
cost for affected parcels; the frontend uses these for holdings and return presentation without
rewriting historical acquisition fields. Close-event history also uses validated split-aware
sale cost and fee allocations for realized P&L and returns, preserving the original buy price.
Paginated and date-filtered history replays the full parcel rather than only the returned sales.
The statistics market-value breakdown now uses validated split-adjusted remaining acquisition cost
instead of dividing current units by original units. It remains an estimate using stored unrealized
P&L, not a sourced or live valuation; milestone 4 still owns valuation completeness.
A terminal reversal is now implemented internally:
it retroactively removes the action from effective inventory, retains the original action/effects,
appends an audited reversal, restores affected quantities, and allows a corrected event to reuse
the same source reference/date with a new idempotency key. It is rejected when later active splits
or same/later affected-parcel sales depend on the action. Later statement-backed income receipts
and their cash postings remain unchanged when a split is reversed; receipt corrections/reversals
use their separate audited flow. Split reversal changes neither acquisition records nor cash.
Valid audited split history now permits the coordinated
manual BUY/SELL writer to use split-aware inventory and the shared audit/cash replay; acquisitions
on or before a retained split date are rejected to protect immutable effects. Validated histories
also permit audited deposits/withdrawals, same-account FX conversions, paired cash transfers, and
statement-supported cash-income receipts and corrections. Split-aware reinvestment posting and
paired correction/reversal now use split-adjusted entitlement holdings and the same validated
audit/cash replay; new acquisitions on or before an active split date are rejected. A paired
pre-split correction can change statement values, price, fees or sequence only if acquisition
date and quantity remain unchanged; reversal or inventory changes remain fenced. Manual execution
corrections and terminal voids use split-aware audit/cash replay. Corrections require both original
and replacement dates to remain after the latest active split; voids require the original trade to
be after it. A pre-split trade may receive a price/fee or cash-sequence correction only when its
date and quantity remain unchanged; pre-split voids and inventory-changing corrections remain fenced. Cash review
remains incomplete; imports, legacy financial mutations, moves and deletion remain fenced. The
protected split writer and reversal are now exposed through account posting/history/reversal
routes and an online-only frontend dialog. Broader historical protections, final release gates and
in-place split correction remain outside 3H. Legacy accounts retain their existing behavior.
Date: 18 November 2026.
Scope: piggy-api and sibling piggy-fe.

## Start here when resuming

This document owns delivery order and acceptance gates; [ADR 0016](./adr/0016-portfolio-accounting-foundation.md)
owns accounting policy. The [glossary](./glossary.md) defines domain terms.
Backend [generated context](../context/README.md) and [API surface](../context/api-surface.md)
describe implemented code, not planned capabilities. The [frontend README](../../piggy-fe/README.md)
describes available UI entry points.

| Milestone                              | Current state               | Resume guidance                                                                                                       |
| -------------------------------------- | --------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| 1. Accounting contract/reference cases | Delivered specification     | Reference cases are not proof of production income, transfers, valuations or returns                                  |
| 2. Opening/cash-backed trades          | Implemented                 | Steps 2A-2F are delivered; real-account activation remains an explicit per-account user action                        |
| 3. Income/transfers/adjustments        | Complete (3A-3H)            | 3H released with cash-completeness, opening-confirmation and split-aware metric restoration explicitly gated          |
| 4. Sourced valuations                  | Partial (not release-ready) | Continue the provider-independent work below; ASX closes and other uncovered markets need verified sources            |
| 5. TWR/XIRR/risk                       | Planned                     | Fixture-based engines can be developed independently; released results require complete eligible valuations and flows |
| 6. Broader ingestion/tax readiness     | Planned                     | Manual/CSV and tax-policy work need not use paid feeds; preserve the accounting and review prerequisites below        |
| 7. Decision tools                      | Planned                     | After increments 1-6, review UI/layout/UX; tools requiring outside data need separately verified sources              |

### Increment 2 delivery checklist

- [x] Read-only Sydney end-of-day opening preview and immutable inactive drafts.
- [x] Exact draft cash replay, deposits/withdrawals and immutable capital corrections/reversals.
- [x] Draft evidence/variance review, proposed trades and recorded manual/Kraken cash staging.
- [x] Account/user/parcel locking, source identity, dated funding and retry guards.
- [x] Gated live manual BUY/SELL and supported Kraken execution posting.
- [x] Audited live manual BUY/SELL and restricted imported execution corrections.
- [x] Terminal manual SELL voids and unsold BUY voids, effective-reader filtering and retained audit UI.
- [x] 2A. Publish and verify the supported cutover operation/lifecycle matrix.
- [x] 2B. Deliver live deposits/withdrawals.
- [x] 2C. Deliver audited live funding corrections/reversals.
- [x] 2D. Deliver live balance/activity/evidence review.
- [x] 2E. Route ordinary trade entry for ledger-backed accounts.
- [x] 2F. Deliver reviewed per-account confirmation and prove the release gate.
- [x] 3H. Deliver stock-split accounting, API/UI, and explicit release gates.

Checked items describe implementation, not production activation or broker verification.
Earlier narrative progress notes below are historical; this checklist and the remaining-step
section are the current handoff.

### Whole-plan review: work without paid APIs

This review covers all seven milestones, not only market-data adapters. A paid API is not
a prerequisite for accounting code, user-supplied evidence, deterministic calculations or
tests with synthetic observations. That does not make an unverified external feed acceptable,
nor does it prove that every market or reporting requirement has a usable free source.
Do not introduce a subscription, require a paid credential, or enable the optional advanced
FMP client to complete the work below. Existing basic FMP search/quotes are separate from
advanced features, but their continued use is still subject to the actual entitlement and
display terms; no particular provider or free-tier entitlement is guaranteed by this plan.

| Area                                 | Work that can proceed without a paid API                                                                                                                                                                                                                       | Remaining dependency or release boundary                                                                                                                                                                                               |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Contract and examples             | Retain delivered accounting policy and extend synthetic reference cases as new slices are designed.                                                                                                                                                            | Policy approval and regression evidence remain necessary; fixtures are not real-source verification.                                                                                                                                   |
| 2. Openings and cash-backed trades   | Retain delivered 2A-2F. Reconciliation, historical dependency protections and unsupported-writer work can be designed and tested from recorded operations and user evidence.                                                                                   | Do not activate accounts, remove write fences, or claim broker verification merely because no feed is needed. Each previously unsupported operation needs its own approved policy and tests.                                           |
| 3. Income, transfers and adjustments | Retain delivered 3A-3H and their gates. Statement-backed corrections and split-history/cash-completeness protections are source-independent engineering.                                                                                                       | Split-affected OHLC metrics still need a verified price basis; complex tax events, imports, moves and other fenced writers remain unsupported until separately reviewed and tested.                                                    |
| 4. Valuations                        | Build the historical inventory/valuation foundation, provenance, immutable revisions, safe scheduling and aggregation with supplied test observations and explicit unavailable results. Existing RBA and Kraken paths can be used within their verified scope. | Real priced holdings require a source verified for the relevant instrument, time, adjustment basis, entitlement and display rights. A source may be free, paid or not yet identified. Missing data must not produce a complete total.  |
| 5. Returns and risk                  | Build and test flow classification, gain/TWR/XIRR and risk calculation kernels with complete synthetic inputs; design unavailable-state handling and attribution.                                                                                              | Production results need complete, correctly dated eligible valuations and flows, including flow-boundary observations for TWR. Do not label fixture output or an approximation as a verified return.                                   |
| 6. Ingestion and tax                 | Design demand-driven file imports, reconciliation, user-supported event policies, tax cases and exports using records supplied by users. Accountant review is a professional-review dependency, not an API dependency.                                         | Keep the stated accounting/reconciliation prerequisites and per-event tax approval. Staking fair-value evidence may require a verified source or supported user-supplied evidence; never infer it. Automatic connections are separate. |
| 7. Decision tools                    | Prepare the post-foundation UX review and, later, calculations based only on complete user/account data.                                                                                                                                                       | Keep the existing foundation and UX-review sequence. Benchmarks, forecasts and ETF overlap can require external data; defer each data-dependent feature until a permitted, suitable source is verified.                                |

#### Implementation queue without paid APIs

Entries below are **pending** unless marked otherwise. They are an execution order,
not a claim that code, deployment or release gates have already passed.

- [x] **4A. Historical valuation contract and calculation (internal fixture-scoped
      slice).** The locked historical inventory reader feeds an AUD calculation with
      dated price/FX inputs, source identity and explicit missing/stale/unsupported
      outcomes. Synthetic tests cover decimal precision, split-safe price basis, deposits,
      full sales, RBA freshness and input identity. No market-price adapter is enabled;
      input provenance and `CURRENT` status are not independent source verification.
      The calculation itself does not persist, publish a production valuation, or feed returns.
- [x] **4B. Durable revisions and invalidation (internal, eligible-account slice).**
      An additive revision store retains caller-supplied inputs, results, completeness,
      methodology, source identity and audit head under the account lock. It computes
      `CURRENT`, `STALE` or `SUPERSEDED` from validated effective history; it does not
      authenticate market observations. Disposable-database tests cover funding
      corrections and reversals, a trade correction, ownership, failed writes, retained
      retries and concurrent posting/revisions. Existing split/cash-completeness gates
      remain in force; split-history and broader writer coverage belong to 4E. Nothing
      is exposed through an API or scheduled.
- [ ] **4C. Scheduled daily execution (in progress).** After 4A-4B, add a bounded, retry-safe daily
      job/backfill with observable failures and documented production scheduling. Run it
      independently of page visits. A missing source must remain explicitly incomplete;
      job success is not proof that a valuation is complete. Test duplicate runs, failure,
      recovery and source changes. The internal revision service now has an account-locked
      ensure operation: simultaneous identical requests reuse the current revision, while
      changed observations or relevant account history produce a new one. A fixture-only
      runner now processes bounded completed-day ranges, reports failures and continuation
      cursors, and defaults to no price or FX observations. An internal fixture callback
      allows synthetic source changes and failures to be tested without provider calls.
      A failed batch withholds its continuation and reports the original bounded retry
      parameters, preventing a normal continuation from skipping failed accounts.
      Empty inputs will not replace previously supplied observations. It is not a production scheduler or
      verified historical-price source; release, source integration and operational
      monitoring remain outstanding.
      An additional fixture-only fixed-scope workflow captures up to 1,000 eligible
      account openings in a consistent read, then pages at most 1,000 account/day attempts
      at a time across up to 31 days. Each attempt rechecks the captured opening under
      the account lock. A continuation binds to the retained scope; a failed page exposes
      only its original retry cursor. This scope is caller-retained, not durable or proof
      of population coverage: later eligible accounts require another capture, account
      sources can change, and cursors are not authorization or proof of sequential use.
      A separate fixture-only reconciliation pages the same retained worklist and reports
      missing, stale, incomplete and current-complete revisions, dates outside a reviewed
      source boundary, or explicit read failures.
      Each observation is checked independently under its account lock; it may become stale
      immediately afterward. Even a clean scan cannot establish simultaneous completeness,
      population coverage, authentic market data, or durable scheduling. Reconciliation
      cursors are distinct from write cursors and are likewise caller-asserted.
      An internal summary checks retained reports for duplicate or out-of-scope tasks and
      lists unreported tasks. It summarizes caller-asserted observations made at different
      times; even a report for every task can already be stale and is not a coverage proof.
      No production job or scheduler is enabled.
- [ ] **4D. Account and selected-account presentation.** After the applicable 4A-4C
      contracts are available, expose eligible revisions and provenance, with incomplete,
      stale, privacy and offline states. Aggregate only the explicitly selected eligible
      accounts; a missing account or component must not be silently treated as zero.
      Keep legacy/synthetic series distinct and retain demo exclusions. Update API docs,
      manual frontend types, contracts and generated context for any surface changes.
      A fixture-only aggregation now tests explicit scope, revision status and completeness;
      an internal recorded-revision reader also locks up to 20 selected accounts together,
      checks ownership and eligibility, and aggregates only current complete revisions.
      Missing, stale or incomplete revisions make the total unavailable. Its stored inputs
      remain caller-asserted and unverified; dates beyond any account's reviewed source
      boundary are rejected and account heads require revalidation after the
      transaction, and no presentation surface or production valuation is enabled.
- [ ] **4E. Reconcile split-history gates.** Review the existing split-aware cash and
      opening-certification fences and broader historical dependency protections using
      recorded data. Relax a fence only after its complete writer/read/replay scope and
      concurrency tests are established. This work does not require a paid feed; restoring
      split-affected market metrics separately requires verified compatible price data.
- [ ] **5A. Returns/risk kernels.** Independently of provider selection, implement and
      test the mathematical and flow-classification rules on complete synthetic inputs,
      including transfer cancellation for selected accounts, gain, TWR, XIRR convergence
      and ambiguity, missing inputs, and risk sample/calendar policy. An internal
      fixture-only gain and exact-flow-boundary TWR kernel now tests caller-asserted AUD
      inputs. A separate fixture-only classifier handles basic selected-account funding,
      same-currency paired transfers and internal events. Neither verifies source completeness
      or reads effective ledger history. A bounded fixture-only XIRR solver handles the
      single-sign-change case conservatively. Production flow integration, multi-sign-change
      XIRR policy and production risk remain outstanding. Its dated fixture accepts
      closing-day flows when the caller asserts they are included in the closing value;
      opening-day flows remain outside the period. A separate daily risk fixture
      implements an explicitly experimental calendar and quality policy. Do not expose them
      as production results without the eligible valuation and flow evidence required by 5B.
      An internal recorded-ledger reader now projects dated capital flows under ordered
      selected-account locks, with current complete source reviews and funded effective
      histories. Paired transfers cancel only inside the selected scope; fees remain
      investment costs, not capital. Amounts remain in their original currencies and dates
      are end-of-day, not exact flow-boundary valuations. The reader does not authenticate
      broker evidence, supply FX, calculate returns, persist results, or expose an API.
      It accepts at most 20 accounts and 50,000 effective commands, requires a completed
      period inside each reviewed source boundary, and returns account audit heads that
      must be revalidated before using the snapshot after its locks are released.
      An internal period reader now combines those flows with opening and closing
      historical cash and holdings under the same ordered account locks and transaction.
      It rejects mismatched account heads and propagates incomplete histories; the
      resulting recorded-ledger snapshot is not a valuation, broker verification, or
      return. Its heads still require revalidation after the transaction ends, and
      end-of-day inventories do not provide intraday flow-boundary valuations.
      An internal fixture snapshot now combines that period with opening and closing
      recorded fixture valuation aggregates under the same ordered account locks. It
      checks matching account heads and reports unavailable boundary valuations without
      calculating a return. Recorded flows remain in their native currencies, valuations
      are caller-asserted, and the snapshot can become stale after the locks are released.
      An internal fixture adapter can pass a snapshot's dated flows and complete boundaries
      to the fixture XIRR kernel. Foreign flows require explicitly supplied, flow-date FX
      observations and reuse the historical valuation checks for RBA calendar, freshness,
      publication time and inverse rate; source claims are not independently verified.
      Converted flows round half-up to 12 decimal places and retain their FX inputs.
      Missing/unsupported FX, unavailable boundaries, excessive flow counts and amounts
      outside the kernel's precision remain unavailable. This is a dated fixture convention,
      not intraday conversion; the caller must revalidate snapshot freshness and source
      evidence. It does not enable production returns or exact flow-boundary TWR.
      An additional fixture-only path calculates XIRR inside the same transaction that
      reads the account-locked snapshot, avoiding a post-read/pre-calculation mutation
      window. Both the snapshot and result can still become stale after lock release;
      the supplied observations remain unverified and no result is persisted or exposed.
      A separate fixture-only reconciliation checks explicitly supplied AUD gain components
      against a supplied investment gain; it does not derive or verify those components.
- [ ] **5B. Production returns and risk.** After the relevant 4A-4D slices and verified
      complete inputs are available, connect the kernels, attribution and UI. Make missing
      flow-boundary data, unsupported events and incomplete accounts explicitly unavailable.
- [ ] **6A. Recorded-data ingestion and tax preparation.** Once accounting/reconciliation
      prerequisites for each event are met, choose needed CSV or manual workflows, document
      the event/tax policy, and implement them with reconciliation, idempotency, tests and
      appropriate accountant review. Keep automatic provider connections separate. Do not
      assume an external fair-value source exists for staking or other events.
- [ ] **6B-7. Exports and follow-on UX.** Add exports from supported, authorized records
      with provenance and completeness, after their data contracts exist. Conduct the
      specified whole-app UX review after the foundation milestones before prioritising
      decision tools; gate tools requiring external data independently.

The next implementation slice is **4C**, not a paid-source integration. The internal
4A-4B foundation does not complete milestone 4: scheduling, eligible presentation,
verified market coverage and the original exit gate remain outstanding. A scheduler must
not promote caller-asserted fixture inputs to verified production data. Sections 5-7 retain
their release prerequisites; fixture-level work may proceed earlier without advertising
production capability.

### Step status register

Last updated: 22 November 2026. Steps 2A-2F and 3A-3G are implemented and verified; no
real account has been activated. The User selected same-currency cash transfers as slice 3B.
Posting/history and paired transfer revisions (3C) are implemented and verified;
explicit same-account FX posting/history is implemented and verified. Audited FX revisions
are implemented and verified. Statement-supported dividend-reinvestment posting/history is
implemented and verified, as are paired audited reinvestment revisions. The user approved
statement-supported stock splits/consolidations as 3H. Internal posting, split-aware reads,
shared audit continuation, terminal retroactive reversal, coordinated manual trades, and paired
reinvestment workflows through valid split history are implemented and released with explicit
unsupported gates: split-aware drawdown/run-up are unavailable, while imports, legacy financial
mutations, moves/deletion and cash/opening certification remain fenced.
Preserve per-account confirmation and the remaining unsupported-writer fences as explicit cutover
gates.

| Step                                          | Status      | Prerequisites                                           | Remaining work / evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| --------------------------------------------- | ----------- | ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Manual trade voids                            | Done        | Gated live writer and execution revisions               | Implemented with backend/frontend tests, localhost replay/rollback/concurrency tests, effective CGT/preview checks and retained audit access; see the delivered section below                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 2A. Supported lifecycle policy                | Done        | Delivered mutation guards and current capability matrix | User-selected residual-cash archival policy documented; source drift is fail-closed; close/reopen preserves source fingerprint; lifecycle unit and localhost replay/write tests pass                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 2B. Live funding                              | Done        | 2A                                                      | Cash-only schema/migration, dated replay, Swagger endpoint, frontend hook/form and atomic retry/rollback coverage delivered. Backend/frontend focused tests, builds, lint, context and contract checks pass. No account is activated                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 2C. Funding revisions                         | Done        | 2B                                                      | Immutable live correction/reversal revisions, cash-only postings, full-timeline funding validation, global audit ordering, retained history UI and retry/stale-head/rollback tests pass; source fingerprint remains unchanged because no trade source changes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 2D. Cash review                               | Done        | 2B, 2C                                                  | Read-only `GET /api/accounts/:id/cash-operations` now returns exact replayed balances, paginated dated activity/audits, source freshness, explicit unsupported events and recomputed statement-evidence variances. Active stale history is marked incomplete; archived views explicitly say freshness is not revalidated. Dashboard review works offline from cached data, visibly marked stale. Manual/imported replay, sale void, evidence variance, archive, source drift and tampered posting tests pass; no activation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 2E. Trade-entry routing                       | Done        | 2B, 2D                                                  | Authenticated effective-date capability distinguishes live, legacy, demo, archived and blocked accounts; ordinary BUY/SELL routes through the coordinated writer only for live ledgers. Unknown, blocked, archived and offline live writes fail closed; legacy/demo flows remain supported. Backend 49 focused tests and 79 localhost integration tests, frontend 137 focused tests, builds, lint, both context checks and frontend contract check pass. No account is activated                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 2F. Controlled activation                     | Done        | 2A-2E                                                   | User selected block-unresolved cutover policy. The authenticated online confirmation route and explicit four-acknowledgement UI confirm only the latest clean draft for one active real account. Server checks source fingerprint at the saved observation date, blocking preview issues, no post-boundary trades, funded replay, latest exactly matching attested evidence, and no selected-draft activity under the account lock. Other draft activity remains retained and is listed/audited as excluded. Same-key retries are idempotent; competing confirmations and races with close/user deletion are covered by localhost tests. Backend full suite 1,193 passed / 187 skipped, 82 localhost integration tests, build, lint and context check pass; frontend full suite 595 passed, lint, contract and context checks pass. Frontend production build remains blocked by a pre-existing duplicate `busy` JSX prop in `src/components/HoldingsTable.tsx`; no real account is activated                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 3A. Manual cash income                        | Done        | 2F                                                      | Additive statement-based equity/ETF receipts post net cash only and retain tax attributes. Immutable replacement and terminal reversal preserve the audit chain, reserve date/sequence slots, require funded replay, and keep asset/currency/source identity fixed; reverse and re-record to change identity. Backend 1,205 tests passed / 189 skipped, 84 disposable-localhost integration tests passed, build/lint/context checks passed; frontend 606 tests passed, lint/contract/context checks passed. Frontend production build remains blocked by the pre-existing duplicate `busy` JSX prop in `src/components/HoldingsTable.tsx`. No real account is activated                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 3B. Paired cash-transfer posting/history      | Done        | 2F, 2B, 2D                                              | Same-currency, same-date principal between two owned active real ledgers; exact sender-only fee, deterministic dual-account locking, shared immutable command identity and atomic postings. Full replay verifies counterpart ownership/content/postings; direct edits and one-sided revisions are blocked. Backend full suite 1,219 passed / 192 skipped; all 87 disposable-localhost ledger tests pass, including transfer conservation, backdated funding, rollback, stale sources, endpoints, slots, archival reads, missing/tampered counterparts, competing writes and retries. Frontend full suite 617 passed. Both builds/lints, frontend type-check, both context checks and contract check pass; contract drift is zero. Existing frontend duplicate busy prop/type-check blockers were resolved, with pending-sale submission coverage. No new schema or real-account activation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 3C. Paired transfer revisions                 | Done        | 3B                                                      | Fixed accounts/currency/source; editable principal, sender fee, shared date and both sequences. Both current review heads, immutable paired audits, terminal reversal, exact retries and funded replay are implemented end-to-end. Backend full suite 1,221 passed / 194 skipped; all 89 disposable-localhost ledger tests pass, including revisions, terminal state, funding rollback, stale heads, reserved slots, competing corrections and tampered paired audits. Frontend full suite 629 passed, including sender action, exact retry, offline/privacy/pending/terminal guards and error/refreshed-head form reset. Both builds/lints, frontend type-check, contract check and both context checks pass; contract drift is zero. No new schema or real-account activation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 3D. Explicit same-account FX posting/history  | Done        | 3C                                                      | Manual posting/history with one shared date/sequence, exact positive exchanged amounts before fees, explicit fees in either exchanged currency and retained statement reference. Existing cash-operation storage; no new schema. Explicit currency openings, atomic postings, unchanged cash-only source fingerprint, exact canonical retries and funded dated replay are enforced. Backend full suite 1,236 passed / 198 skipped; all 93 disposable-localhost ledger tests pass, including concurrent retries, competing FX spending, backdated/source/received-fee funding rollback, occupied slots, opening boundaries, missing currency balances, archived retained reads and tampered signed postings. Frontend full suite 642 passed, including exact amounts/fees/retry identity, dashboard legacy gating, privacy/offline/pending/stale capability guards and masked history. Both builds/lints, frontend type-check, contract check and both context checks pass; contract drift is zero. No automatic exchange, market-rate inference, holdings change, activation or FX revisions                                                                                                                                                                                                                                                                                                                                                                                                          |
| 3E. Audited FX revisions                      | Done        | 3D                                                      | Fixed account/currency pair/direction/source; editable exchanged amounts, fees, date and sequence. Current revision/audit/fingerprint and reason protect immutable inverse/replacement legs, reserved historical slots and funded replay in both currencies. Reversal is terminal; identity changes require reversal plus a new record. Backend full suite 1,240 passed / 200 skipped; all 95 disposable-localhost ledger tests pass, including exact FX correction/reversal legs, old retries after later activity/terminal reversal, funding rollback in either currency, no-op/opening guards, concurrent/stale heads, reserved slots, archived audits and tampered revision postings. Frontend full suite 656 passed, including exact fees/amounts/retry keys, reason/acknowledgement, privacy/offline/pending/error/terminal guards, conflict refresh, keyed form reset, encoded review API and account-scoped invalidation. Both builds/lints, frontend type-check, contract check and both context checks pass; contract drift is zero. No new schema or real-account activation                                                                                                                                                                                                                                                                                                                                                                                                               |
| 3F. Statement-supported dividend reinvestment | Done        | 3A, 3E                                                  | User-approved posting/history first, account-paid residual only. Atomic new equity/ETF income and a separate BUY parcel share statement identity, retained counterpart IDs and full dated replay. Net income exactly funds consideration, fees and residual; no issuer-held credits, extra funding, relinking existing receipts or independent income/acquisition revisions/voids. Historical entitlement and statement tax figures are retained; current quantities do not determine income. Backend full suite 1,244 passed / 204 skipped; all 99 disposable-localhost ledger tests pass, including concurrent exact retries, separate new parcel/tax attributes, ordinary subsequent sales, one-sided revision guards, occupied-slot rollback, later-allotment funding, historical entitlement after disposal, duplicate statement rejection and removed-link tampering. Frontend full suite 669 passed, including exact fractional tax/residual amounts, identical ambiguous-error retry keys, acknowledgement, privacy/offline/pending/stale/error/legacy guards, dashboard entry, masked linked history, encoded API transport and cash/holdings/review invalidation. Both builds/lints, frontend type-check, contract check and both context checks pass; contract drift is zero. No new schema or real-account activation                                                                                                                                                                     |
| 3G. Paired audited reinvestment revisions     | Done        | 3F                                                      | Fixed account/asset/currency/source identity; editable statement/tax figures, acquisition units/price/fees, dates/sequences and account-cash residual. Corrections and terminal paired reversals require both current revision heads, account audit/fingerprint, reason, no effective parcel SELLs, reserved historical slots and full funded replay. Exact inverse/replacement postings and source/parcel updates commit atomically; both original and revision retries remain idempotent. Backend full suite 1,254 passed / 207 skipped before the final additional integration case; all 103 localhost ledger tests pass, including competing revisions, reserved slots, archived history, concurrent retries, tax-only changes, terminal reversal, effective-sale/void guard, stale heads, identity/no-op guards, unfunded rollback and tampered postings. Frontend full suite 683 passed, including paired-head submission, exact retry, terminal acknowledgement, sale/offline/privacy/pending/error guards, conflict refresh/reset, encoded API and mock parity. Both builds/lints, frontend type-check, contract check and both context checks pass; contract drift zero. No schema change or activation                                                                                                                                                                                                                                                                                      |
| 3H. Stock splits/consolidations               | Done        | 3G; approved release-with-gates policy                  | Internal and public posting, retained history, terminal reversal, audit/source replay, split-aware CGT/statistics and holdings presentation are implemented and verified. Validated split history supports coordinated manual trades, audited cash operations/transfers, statement-income receipts/corrections, paired dividend-reinvestment workflows, and protected posting/history/reversal UI. Post-split trades may be corrected/voided only after the latest active split; pre-split trades may receive audited price/fee/sequence-only corrections when date and quantity remain unchanged. BUY voids, later-date/reduced-quantity BUY corrections, manual SELL posting, earlier-date SELL corrections and paired reinvestment reversals/later-date corrections protect active income entitlement. Pre-split voids and date/quantity changes remain fenced. Reinvestment entitlement uses adjusted holdings; pre-split paired corrections preserve acquisition date and quantity, while reversals and inventory changes require dependent splits to be reversed. Split reversal remains blocked by dependent splits, sales or reinvestments. Imports, legacy financial mutations, moves and deletion remain fenced. Yahoo/FMP live probes found no verified raw OHLC source, so split-aware drawdown/run-up remain explicitly unavailable; cash completeness and opening confirmation remain explicitly gated. These unsupported features do not invalidate the delivered 3H accounting slice. |
| 4. Sourced live account valuation             | In progress | 3H; active real ledger and verified price/FX provenance | Locked source/completeness review, snapshot revalidation, privacy, dated RBA FX, bounded ASX intraday quotes and direct Kraken AUD/USD trade quotes are implemented. Not release-ready: verified ASX session closes, broader markets/FX and historical/scheduled valuations remain pending. See section 4.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |

3H progress update (20 November 2026): Split-aware manual BUY/SELL, cash-only deposits,
withdrawals and FX, paired cash transfers, statement-income receipts/revisions, and dividend
reinvestment with paired corrections/reversal now validate the shared split/cash audit chain and
current source under account locks. Post-split trade corrections require both original and
corrected dates to follow the latest active split; post-split voids require the original date to
follow it. Pre-split trades permit audited price/fee and cash-sequence corrections only with
unchanged date and quantity; pre-split voids and date/
quantity changes remain fenced. Correction validation now replays split-adjusted inventory rather
than comparing original units with sales in different split-era units. Integration coverage
confirms split effects, closed-parcel realized result and cash replay remain correct even when
total sold units exceed the original acquisition.
BUY voids, corrections that move an acquisition later or reduce its quantity, manual SELL posting,
SELL corrections moving a sale earlier, and paired reinvestment reversals or later acquisition
corrections reject removal of the sole historical holding supporting another active income or
reinvestment entitlement. They check corrected effective income, exclude a reinvestment's own
parcel, and permit the change when another eligible parcel remains or the income is reversed.
Earlier SELL corrections and later reinvestment acquisitions review only affected dates; the paired
income being changed is reviewed separately. The review is bounded to 500 distinct date/parcel
checks; other inventory mutations still need separate historical dependency protection.
Disposable-PostgreSQL race tests submit a cash-income receipt and a backdated full sale in both
orders, with and without a retained split. Exactly one commits, the other is rejected without
losing the audit/source head, and the winner's exact retry remains idempotent.
Income entitlement uses positive split-adjusted holdings;
new reinvestment acquisitions must follow the split date. Paired corrections of pre-split
acquisitions may change statement and acquisition values only when acquisition date and quantity
are unchanged. Reversals or corrections changing that date or quantity require dependent splits
to be reversed first. Tests cover retained parcel effects, corrected cost basis on a later sale,
cash replay and retry. Reversed effects remain retained in the source fingerprint even if the parcel
is later voided. Split reversal now also requires active
reinvestments with entitlement on or after the split to be corrected or reversed first; ordinary
income receipts remain unchanged. Close-event history allocates acquisition cost and fees through
the same validated parcel replay, including sales before and after a split; missing or inconsistent
split evidence fails closed. Cash completeness/opening confirmation remain blocked, and imports, legacy financial
mutations, moves and deletion remain fenced. 3H is complete under the release-with-gates policy:
split-aware accounting and protected posting/history/reversal are released, while raw-OHLC
drawdown/run-up restoration, cash-completeness/opening certification and broader unsupported
writer release remain explicitly gated.
Split-affected open stops show a distinct review state instead of a triggered status. Their
stored prices and hit timestamps are retained; monitoring stays paused until the user explicitly
confirms a stop price after reviewing the split. Prices are never adjusted automatically.
Review resets hit tracking and records a separate review timestamp; a later split action or
reversal requires review again. Ordinary stop edits cannot bypass this flow, and review writes
preserve the accepted source fingerprint for ledger-backed accounts. Checks and rechecks remain
locked and fail closed while review is pending, so a concurrent split cannot persist a stale hit.
Validation for this gate: 157 focused backend tests, 88 focused frontend tests, backend build/lint,
frontend build/lint, disposable-PostgreSQL integration, both context checks, frontend contract
check, and `git diff --check` passed. Split-aware historical price methodology and restoration
remain outstanding.
Drawdown and run-up values are also unavailable for parcels with retained relevant split history,
including reversals: historical OHLC and live-price ratchets do not yet have a validated split-aware
price basis. Existing stored values are preserved but omitted from position and close-event reads.
Recalculation, explicit metric updates and live-price updates are rejected, with a locked recheck
preventing an in-flight pre-split scan from saving after a split. Split-aware historical price
methodology and restoration remain outstanding.
Provider audit (20 November 2026): the FMP historical-price request has no explicit adjustment
mode, and the Yahoo fallback uses default historical options without recording the split basis of
daily highs/lows. The available endpoint/client documentation does not establish a safe raw-versus-
adjusted guarantee for both feeds. Do not apply retained split ratios to these bars yet: that could
double-adjust provider-normalized prices. Keep affected metrics suppressed until a provider basis
can be guaranteed and the acquisition/bar prices can be normalized exactly once.
Provider-basis foundation (21 November 2026): the historical-price module contains exact
normalization helpers for a future verified raw-OHLC source. They are not externally enabled;
split-affected bars and acquisition entry prices remain suppressed until a genuinely raw source
is integrated. Unknown or invalid ratios still return no metric.
Recalculation wiring (21 November 2026): metric recalculation now includes retained active
account/parcel split ratios, excludes reversed actions and pre-acquisition actions, and preserves
the existing no-split call signature. Reversed/pre-acquisition cases remain fail-closed and
receive no metric. Provider availability is still not declared, so production metrics remain
suppressed until raw OHLC feeds are verified.
Metric fail-close hardening (22 November 2026): split-adjusted OHLC normalization now rejects
the entire normalization result when any retained split bar has no usable date or any ratio/effective
date is invalid. Missing OHLC dates cannot be silently treated as unadjusted bars, and split-aware
drawdown/run-up remain unavailable until raw OHLC is explicitly declared. Focused tests cover
missing dates, raw-basis suppression and the exact normalized calculation.
Provider pinning (22 November 2026): provider-selection helpers are fail-closed and return no
verified raw source. Environment variables must not re-enable split-aware metrics while the
enabled Yahoo/FMP quote paths remain split-normalized.
Provider verification (22 November 2026): live AAPL 2020 4-for-1 split probes showed that the
quote OHLC returned by both Yahoo and FMP is already split-normalized (for example, the 28 August
2020 close is 124.81 rather than the pre-split actual close near 499). Yahoo also exposes a
separate dividend-adjusted close. Neither enabled provider is therefore a verified raw-OHLC source.
The metric gate is closed unconditionally for split-affected positions; provider environment flags
must not re-enable it. Restore drawdown/run-up only after integrating a source with auditable
unadjusted OHLC or adding a verified raw split-adjustment endpoint.
Provider fallback hardening (21 November 2026): the Yahoo historical fallback requests
`includeAdjustedClose: false`, but verification showed this does not make the quote OHLC raw.
Yahoo quote bars and FMP EOD bars are both split-normalized. Never apply ledger split ratios to
those values.
Public split API/UI foundation (21 November 2026): protected account routes now expose exact
statement-confirmed split posting, bounded retained history and terminal reversal. The frontend
uses online-only mutations, explicit statement/reversal acknowledgement and standard
position/cash/tax invalidation. Posting, history and reversal share the existing audited writer;
raw parcel effects remain absent from public history. Backend/frontend focused tests, builds and
lints pass. 3H is complete under the approved release-with-gates policy. Provider-verified historical
OHLC, cash-completeness/opening certification and future broader historical protections
remain explicit unsupported gates; they are not silently approximated or inferred.
The source fingerprint includes each position's `updatedAt`. Non-financial position metadata
and derived-price/stop updates on ledger-backed accounts preserve that timestamp under the
existing locks; legacy accounts retain ordinary timestamp updates. Sale-only notes and close-reason
edits no longer recompute the position. Financial edits still advance source identity. A
disposable-database test covers metadata updates before and after a split, concurrent
split/metadata writes, and existing source drift remaining blocked without rewriting accepted
audit heads. Previously stale ledgers are not automatically repaired.
New portfolio snapshots use validated split-adjusted remaining acquisition cost for affected
open parcels. Other legacy calculations are unchanged, existing snapshots are not rewritten, and
all snapshots remain synthetic rather than sourced or verified valuations.

Status meanings: **Pending** = not started; **In progress** = actively being implemented;
**Partial** = some deliverables exist but exit criteria remain; **Blocked** = an explicit
decision or prerequisite prevents progress; **Done** = all scoped deliverables and exit
criteria verified. Checked checklist items denote Done; any corresponding register entry
must agree. Unchecked items can be Pending, In progress, Partial or Blocked.
Implementation completion is separate from commit, deployment and account activation.
The historical frontend build blockers recorded for 2F/3A above are resolved in 3B: the
misplaced sale `busy` flag now belongs on the close dialog, and unsupported test-only `exact`
options were removed without changing matching behavior. Current frontend production build and
type-check both pass. Worktrees remain uncommitted; contract metadata names the current backend
HEAD until the tested backend milestone is committed and the frontend contract is pulled again.

Before starting a step, read this register and its acceptance criteria, then check the
relevant code/tests and repository state. Reuse delivered work; do not restart it from
historical notes. If evidence contradicts a status, correct the register and explain the gap.
Set In progress when implementation starts. Before each handoff, update status, remaining
work, blockers, relevant file/test evidence and next action in this document. Record actual
validation outcomes, including failures or checks not run; do not mark Done based only on
code being written. Keep unfinished steps visible rather than silently skipping them.

When a step is split or reordered, update its prerequisites and checklist together and
document why. Each feature change must update this register and related system documentation
in the same change set. Keep this as the single status source; the ADR links here rather
than maintaining a competing task list.

### Current capability matrix (not the final launch policy)

| Operation                                             | Legacy / inactive draft                                                                                                 | Active real ledger                                                                                                            | Archived real ledger                                                                                          |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Opening preview, saved draft, evidence/reconciliation | Available; draft cash is not spendable                                                                                  | Explicit 2F confirmation enables one eligible account only                                                                    | Retained history does not permit new spending                                                                 |
| Manual BUY/SELL entry                                 | Existing eligible legacy flow; proposed draft trades are scenarios only                                                 | Coordinated backend writer and capability-aware ordinary UI routing delivered (2E)                                            | New live writes rejected                                                                                      |
| Manual execution correction                           | Eligible recorded trade + draft cash corrections are coordinated; cash-linked financial edits cannot use legacy writers | Dedicated audited BUY/SELL corrections; with splits, original/replacement dates follow latest active split                    | New live corrections rejected                                                                                 |
| Imported Kraken execution correction                  | Source-linked draft cash supports sequence-only edits, not financial import overrides                                   | Date/sequence/price/fees only; fixed quantity, allocations and currency                                                       | New live corrections rejected                                                                                 |
| Manual trade void                                     | No dedicated live void without confirmed ledger                                                                         | SELL or unsold BUY only; terminal retained audit; with splits, trade date follows latest active split                         | No new void; retained audit read supported                                                                    |
| Deposit/withdrawal and capital revision               | Inactive draft funding/revisions available                                                                              | Live deposit/withdrawal posting (2B) and audited live revisions (2C) delivered                                                | Retain residual cash/history; live read/reconciliation delivered (2D); explicit reopening required for writes |
| Imported void, financial move or protected deletion   | Imported/cash-linked records guarded                                                                                    | Explicitly blocked                                                                                                            | Ledger deletion blocked; preserve history                                                                     |
| Same-currency cash transfer                           | No paired draft transfer or implicit activation                                                                         | Paired posting/history (3B), fixed-identity audited replacement and terminal reversal (3C); sender fee only                   | Retained audit only; both endpoints must be active for posting or revision                                    |
| Explicit same-account FX                              | No draft conversion or implicit activation                                                                              | Linked postings/history (3D) and audited fixed-identity corrections/terminal reversal (3E); fees in either exchanged currency | Retained audit only; new postings/revisions rejected                                                          |
| Statement-supported dividend reinvestment             | No draft reinvestment or implicit activation                                                                            | Atomic income plus new parcel (3F); paired revisions (3G, no effective sales); split-aware on valid histories (3H)            | Retained audit only; new postings/revisions rejected                                                          |
| User-facing confirmation/provisioning                 | Explicit per-account 2F confirmation is implemented; saving a draft is not confirmation                                 | No automatic enablement                                                                                                       | No automatic legacy fallback                                                                                  |

Draft cash inactivity does not mean all draft workflows are read-only: dedicated recorded
manual execution corrections can update the actual transaction/parcel and its linked draft
cash atomically. Proposed draft trades, by contrast, never create real holdings.
Demo accounts keep legacy practice behavior and are not eligible for real-ledger operations.

## Goal

Make portfolio value and investment performance explainable from recorded holdings,
cash, income, fees and currency movements. Preserve the existing purchase parcels,
trading tools and CGT reports rather than replace the application.

This is a staged accounting upgrade, not a promise of complete tax compliance,
broker synchronisation or institutional accounting.

## Confirmed product decisions

- Start with long-only shares/ETFs and existing crypto buys/sells. Broader crypto
  accounting comes later.
- Establish trustworthy balances from a user-confirmed opening statement on a chosen
  date. Do not fabricate historical deposits or claim complete historical returns.
- Maintain separate currency cash balances within each trading account.
- Purchases in confirmed accounts require sufficient recorded cash in the payment
  currency, including fees. Prompt for explicit funding; never auto-create deposits.
- Legacy accounts and their positions remain accessible before confirmation.

## Preserve these invariants

- Each Position remains one acquisition parcel with exactly one BUY transaction.
  Reinvestment creates a new parcel; it never adds a BUY to an existing Position.
- Existing acquisition dates, quantities, costs and disposal links remain intact.
  An opening holdings statement references existing parcels; it does not buy them again.
- Existing CGT PDFs and revisions remain unchanged. Cash migration does not rewrite
  historical tax results or merge account-selection loss chains.
- Demo accounts remain excluded from real-account aggregates and tax reporting.
- Dashboard navigation remains account-first and position-first. Add a consolidated
  accounting overview without removing exchange-scoped holdings.
- Legacy performance and accounting-backed performance are separately labelled.
  Never splice their series or silently reinterpret an old metric.
- Corrections cannot silently rewrite posted cash history. Retain the original,
  reversal and replacement links and rebuild affected projections.
- Missing prices, FX, records or unsupported events produce explicit completeness
  warnings and unavailable metrics, not zero-valued substitutes.

## Target accounting rules

1. Account value = market value of holdings + actual cash balances, converted into
   the user's reporting currency at the valuation date.
2. Do not add realised gains separately to account value: sale proceeds are already
   included in cash. Show realised P&L separately as attribution.
3. BUY consumes gross consideration plus cash fees; SELL adds proceeds minus cash
   fees. Multi-parcel allocations of one execution must not duplicate its cash impact.
4. Deposits and withdrawals are external capital flows, not profit.
5. A transfer is external to either individual account but internal to a selected
   portfolio containing both endpoints. Transfer fees remain costs.
6. Currency conversion is two linked currency legs with recorded amounts and fees;
   a purchase does not implicitly convert another currency's balance.
7. Income records actual receipts and their tax components. Non-cash franking credits
   are not spendable cash and must not inflate account value.
8. Valuation uses dated, sourced prices and FX. Trading/execution currency remains
   distinct from reporting currency and AUD tax conversion.
9. Accounting quantities, money and intermediate calculations use decimal arithmetic.
   Round at documented posting/display boundaries, not after every intermediate step.
   Converting legacy Float quantities cannot recover precision already lost.
10. Opening holdings and cash establish the performance starting value, not a profit.
    Original cost remains available for inception trade P&L and CGT.

## Delivery sequence

Each increment must include its own API, frontend, tests, documentation and migration
work where applicable. Do not wait until the final phase to make the work usable.

### 1. Specify and test the accounting contract

Deliver:

- An ADR defining posting rules, currency balances, corrections, funding validation,
  ownership checks and the confirmed-cutover boundary.
- Exact definitions for account value, capital flows, investment gain, trade P&L,
  time-weighted return (TWR) and money-weighted return (XIRR).
- A deterministic reference fixture covering opening balances, purchases, partial
  sells, fees, income, external funding, transfers and FX.
- A migration/reconciliation dry-run specification with no writes to financial data.

Design direction, subject to the ADR:

- Account accounting state and confirmed start date.
- Opening statement referencing parcel quantities plus currency cash balances.
- Durable cash postings linked uniquely to their source operations and corrections.
- Income records linked to account/asset, with entitlement and tax breakdowns.
- Versioned valuations carrying source dates, methodology and completeness status.

Reuse existing Transaction and parcel services. Add accounting-specific records only
where the existing parcel-only model cannot represent them. Do not introduce a second
independently editable copy of the trade ledger or a generic bookkeeping framework.

Exit gate: every reference-fixture operation has explicit expected balances and
performance classification; accounting policy is approved before schema design.

### 2. Ship opening balances and cash-backed trades

Prerequisite: increment 1.

Deliver:

- Additive schema migrations and decimal-safe accounting helpers.
- Account setup showing existing holdings and asking the user to confirm a start date,
  holdings and actual opening cash by currency.
- Deposits, withdrawals, balances and activity history.
- Atomic trade and cash posting for manual buys, partial/full sells and supported
  Kraken imports. Wire create, edit, delete, close-event edits and retry paths.
- Funding checks against the dated cash timeline, not only today's balance.
- Idempotency and concurrent-spend protection; failure rolls back both trade and cash.
- Reversal/replacement corrections with previews of downstream effects.
- Clear distinction between unconfirmed legacy and confirmed accounting accounts.

Boundary:

- Only operations after the confirmed opening boundary generate new cash postings.
- Choose and document whether an opening statement is start-of-day or end-of-day;
  same-day trades must be included exactly once.
- Pre-boundary edits that affect opening inventory require reconciliation/reconfirmation.
- Backdated imports cannot recreate cash for already-included opening positions.
- Unsupported short/margin workflows remain available only in legacy tracking until
  a separate policy exists; never silently apply long-only accounting to them.
- Closed accounts retain cash/history; closure cannot silently discard balances.
- Negative cash is not permission to auto-fund. A confirmed account with an unresolved
  funding discrepancy must be flagged and further spending prevented until reconciled.

Exit gate: supported trades reconcile holdings and cash, with no invented funding,
duplicate postings or regressions to existing trade history and tax report downloads.

### 3. Ship income, transfers and adjustment support

Prerequisite: increment 2.

Deliver in small slices. The first slice (3A) is manual, statement-supported equity/ETF
cash distributions only: gross, withholding, franked/unfranked split, non-cash AUD franking
credit, entitlement/payment dates, currency and source reference are retained. The cash ledger
posts only `gross - withholding`; income is not an external contribution. Users enter source
figures rather than deriving entitlement from current quantities. The first implementation supports audited replacement and terminal reversal without changing
asset, currency or source reference; reverse and record a new receipt to correct those identity
fields. Do not directly edit or delete a posted income event. AMIT components, automated estimates
and crypto staking remain unsupported.

Remaining slices:

1. **3B (delivered):** manual same-currency cash transfers between two owned active,
   confirmed real ledgers on one shared effective date, with independently attested intraday
   sequences and an explicit sender-paid fee in the principal currency. Existing cash-operation
   records retain the shared normalized request/hash and opposite endpoint identities; no
   second editable transfer ledger or schema migration is needed. Both account rows are locked
   in sorted ID order, both dated timelines must remain funded, and both legs commit or roll
   back together. No missing currency opening is inferred. Principal counts as external capital
   at either individual account and cancels when both accounts are selected; fees remain costs.
   The cash review exposes both endpoint IDs and fees, and validates the paired source/postings.
   The UI requires online capability checks and acknowledgement of the paired audited workflow.
   Same-key retries reuse both operation IDs; collisions, stale sources, demo/legacy/archived/
   unowned endpoints and occupied date/sequence slots fail closed. No holdings move or FX occurs.
2. **3C (delivered):** paired transfer corrections/reversals preserve accounts, currency
   and source reference while allowing principal, sender-paid fee, shared effective date and
   both account sequences to change. Both current audit heads and fresh active source ledgers
   are required. Sorted account locks, immutable paired revision chains and full-timeline funding
   ensure atomic replacement or terminal reversal; reversal removes the original economic
   effect including fees, rather than recording a new return transfer. All original/replacement
   slots stay reserved. Exact retained retries remain valid after subsequent activity.
   Sender-side cash review exposes the online-only paired form, reason, acknowledgement and
   explicit refresh of both heads; privacy, stale/error review and pending writes block submission.
   Direct edits/deletions and one-sided funding revisions remain rejected. Cross-date
   settlement/in-transit cash, recipient-side or third-currency fees, external untracked
   endpoints and holdings transfers need separate policy.
3. **3D (delivered):** manual same-account FX records one atomic cash operation with
   positive source and received amounts before separately charged fees, a shared effective
   date/sequence and statement reference. Both exchanged currencies require explicit opening
   balances. Fees may be aggregated in either exchanged currency, not a third currency.
   Full dated replay must stay funded, including source principal/fees and received-currency
   fees. Both principal legs use `FX_PRINCIPAL`, never external capital; no parcel transactions
   or reporting-FX valuations are created. Exact amounts are authoritative; market rates and
   spreads are not inferred. This records a broker conversion; it never executes one or
   silently funds a purchase. Immutable history and source fingerprints are retained, with
   exact retries and fail-closed source/posting validation. Dashboard entry is online-only,
   capability-gated and privacy/pending protected; live cash review shows both amounts and fees.
   Third-currency fees and cross-date settlement remain unsupported.
   **3E (delivered):** dedicated audited corrections retain the account, ordered currency
   pair and source reference while allowing exchanged amounts, fees, date and sequence to change.
   Current revision/audit/fingerprint and reason are required under the account/user lock.
   Exact inverse/replacement legs restate the dated currency timeline atomically; all original
   and replacement slots remain reserved. Reversal is terminal and removes the effective
   conversion including fees, not a new reverse exchange. Both currencies must remain funded.
   Original records and full audits remain retained; identical old requests can be retried after
   later activity or terminal reversal. Live cash review opens a fresh operation-specific review
   regardless of history pagination. The form blocks offline/privacy/pending/stale/error review;
   conflicts require explicit refresh, and refreshed heads reset reason/acknowledgement/fields.
   To change currency direction or source, reverse and record a new conversion. Generic funding
   revisions, direct edits/deletions and implicit deposits cannot alter FX history.
4. **3F (delivered):** one statement-supported equity/ETF command atomically records income
   once and acquires a new parcel in the same account/currency. Existing income and BUY writers
   are reused inside one account/user-locked transaction; there is no append-units flow or
   relinking of an existing receipt/BUY. Exact net income equals consideration plus explicit
   acquisition fees plus residual cash paid into the account. Issuer-held carry-forward, prior
   plan credits, external top-ups, cross-currency purchases and complex AMIT components remain
   unsupported. Consideration must fit existing cent-precision storage without rounding.
   Statement tax figures and entitlement/payment/acquisition dates are retained with explicit
   acknowledgement. Historical eligible long holdings are required on the entitlement date,
   even when sold before payment; current quantities never determine the dividend.
   Acquisition cannot precede payment, and same-day income must have the earlier sequence.
   Full dated replay prevents intervening spending from leaving a later allotment unfunded.
   Both immutable envelopes share the complete normalized request/hash and retain counterpart
   operation IDs and the new parcel ID. Replay verifies links, snapshots, postings and consecutive
   fingerprint audits; removing a link cannot bypass mutation guards. Identical retries return
   the original IDs after later ordinary sales. Online entry is capability-, privacy-, pending-
   and stale/error-gated for both dates; live cash review retains linked provenance and masks
   quantities/residuals in privacy mode. Original income/BUY corrections and BUY voids reject
   independent changes. Archived retained history remains readable without enabling writes.
   **3G (delivered):** fixed identity paired corrections and terminal reversal require both
   reviewed revision heads, global audit/fingerprint, a reason and no effective parcel sales.
   Void effective sales first. Statement tax figures, income/acquisition dates/sequences,
   units, price, fees and account-cash residual can change together; corrected historical
   entitlement excludes the reinvestment parcel. Immutable paired revision audits retain
   inverse/replacement postings, prior heads, historical slots and source fingerprints; full
   dated cash replay must remain funded. Reversal removes both effective effects without
   recording a disposal. Exact old retries remain valid after later activity or reversal.
   The online review blocks privacy, pending, stale/error state and effective sales; conflicts
   require explicit review refresh and refreshed heads reset reason/acknowledgement. Independent
   income or BUY revisions/voids remain blocked.
5. **3H (complete, released with explicit gates):** statement-supported stock splits/consolidations preserve
   each affected parcel's original acquisition date and remaining aggregate cost base,
   including acquisition fees. The action changes units, not cash or a disposal. Apply the
   statement ratio to each parcel's units immediately before the action; cost already allocated
   to an earlier disposal remains with that disposal. Subsequent disposals use the adjusted
   per-unit cost. Retain the source and effective date and apply the action atomically to the
   affected holdings. Exact representability is required; reject cases needing rounding or
   cash-in-lieu rather than inventing allocations. Block posting if an affected parcel has an
   effective later sale; void eligible sales first and re-enter them after the action is safely
   supported. Reject ambiguous same-day ordering unless proven by the supported timeline.
   The locked internal writer now has protected posting/history/terminal-reversal API and UI
   surfaces. Audited in-place correction remains separate and unsupported. Do not broaden posting
   until inventory, cash-ledger replay and source fingerprints, trade
   and import mutation guards, holdings, realized results, statistics, historical income
   entitlement, CGT report calculations and previously generated report behavior are covered.
   Test multiple parcels, earlier and later disposals, repeated actions, exactness, unchanged
   cash/acquisition dates, retries/concurrency, ownership, stale sources and unsupported cases.
   Standalone cost-base adjustments, mergers, demergers, complex AMIT and bonus issues are
   not included.
   The standalone `projectParcelInventory` kernel replays dated splits and parcel sales,
   retaining exact rational fractions of the original acquisition cost and rejecting
   over-disposals, ambiguous same-day split ordering, inexact split quantities and quantities
   incompatible with existing Float storage. The CGT reader now uses this projection for
   recorded split effects, validates linked source data and before/after quantities, and rejects
   missing parcel effects. The additive action/effect schema is applied locally. An internal
   writer now creates and reviews stored actions and has protected posting/history/reversal
   routes plus an online-only account UI.
   CGT and position recomputation now share stored-action validation and exact parcel replay.
   Recomputation preserves acquisition fields and uses adjusted remaining units and cost for
   OPEN/PARTIAL/CLOSED status, realized P&L and return percentage; voided sales are excluded.
   Missing or inconsistent effects reject recomputation before updating the position.
   Until the dependent writers can replay and audit split history, a conservative account-wide
   fence rejects legacy financial edits, moves (either account), parcel deletion and new financial
   import steps with 409 under the account lock. The shared draft source check and live-ledger write
   reader apply the same fence to non-trade writers. The coordinated manual BUY/SELL writer is
   separately enabled only for validated, current split history. Metadata-only notes and completed
   legacy import retries without financial steps remain possible. Opening preview reports the
   explicit `SPLIT_REPLAY_UNSUPPORTED` blocking issue, preventing opening confirmation even when
   transaction-only quantities happen to match. Valid audited split history can resolve manual
   trade capability as `LIVE_LEDGER`; retained live cash history remains readable but is marked
   `INCOMPLETE`, not certified complete.
   The opening/source reader now projects exact inventory at the cutover boundary and current
   observation date using the same stored-action validation. Earlier and later sales and repeated
   splits/consolidations leave recorded cash unchanged; parcels fully sold before an action or
   acquired afterward do not need an effect for that action. Missing or inconsistent effects fail
   without a partial preview. Canonical source snapshots include retained action/effect evidence,
   so changing split provenance changes the fingerprint even when quantities are unchanged.
   Accounts without splits retain their previous fingerprint format and calculation path.
   Interactive preview also caps retained history at 500 actions and 50000 effects and rejects
   oversized snapshots rather than truncating them.
   The shared bounded history loader is now also used for dated account/asset entitlement.
   Reinvestment entry and paired correction use exact split-adjusted holdings at the entitlement
   date, not current quantities; correction excludes its own reinvestment parcel, and voided
   trades/parcels are excluded by the source queries. These writers now use validated split-aware
   cash state and the shared audit/source chain; acquisition on or before a split date is rejected.
   The sale writer includes retained effects
   in proposed-sale review and validates the complete timeline, reserving units for later sales
   and rejecting backdated changes to immutable split snapshots and ambiguous split-day sales.
   Its no-split arithmetic remains unchanged. The coordinated manual BUY/SELL writer now uses
   this inventory when the retained split audit and current source are valid; buys on or before an
   active split date fail closed to avoid ambiguous ordering or changing retained parcel effects.
   Imports, legacy financial mutations, moves and deletion remain behind the account-wide
   split-history fence.
   Retained audited split actions now join cash operations and revisions in the same consecutive
   account audit sequence. Each validates its account-bound command, post-opening effective date,
   positive audit number and previous/next source fingerprints; gaps, collisions, disconnected
   source links and an inconsistent final ledger head reject the read. Splits advance the audit
   head/count but create no cash command, posting or reserved cash sequence slot. Cash history's
   `auditOperations`/`auditTotal` remain cash-only; the account `auditNumber` includes split events.
   All-null metadata preserves staged records without adopting them into the chain. The additive
   local migration enforces all-null or complete valid metadata and per-account split audit-number
   uniqueness. Source hashing explicitly preserves the original economic/evidence representation,
   excluding audit metadata to avoid self-reference or changing pre-existing hashes. Valid audited
   history can report `CURRENT`, but cash remains `INCOMPLETE`; only coordinated split-aware manual
   BUY/SELL is enabled. The internal split writer locks the owned account, requires an active real
   ledger, confirms the accepted source fingerprint, rejects unsupported account activity and
   unrelated blocking issues, and reviews the complete parcel timeline. It atomically writes
   action/effects, updates only affected remaining quantities, and advances the shared audit/source
   head. Exact retries (including concurrent retries) and repeated splits are supported. No cash
   activity or sequence slot is created and original BUYs are unchanged. Source drift is rejected
   before mutation; missing/inconsistent effects fail closed. Protected posting/history/reversal
   routes and the account split dialog are now delivered. Split-aware manual BUY/SELL is the only
   financial writer enabled for accounts with valid retained split history; other financial-write
   fences remain.
   Localhost tests cover multi-parcel exact effects, repeated splits, unchanged BUY records/cash,
   concurrent retries, accepted-head continuation, source drift and the continued write fence.
   The read-only statistics reader now loads complete effective parcel trades and split
   evidence, then uses the validated exact cost fraction for each sale in summary, realized
   time series, distributions and closed-trade results. No-split calculations retain their
   previous path; invalid or missing split effects reject the statistics read instead of
   silently falling back to unsplit cost. Split posting is exposed through the protected account split routes; capability permits the
   split-aware manual trade writer and audited cash/income writers when retained history and source
   freshness validate.
   Saved tax-report revisions remain append-only: when split-adjusted CGT changes, regeneration
   creates a new revision without changing the prior PDF or line items. A focused regression test
   covers this behavior. Report generation now recomputes its inputs under the shared user/account
   locks, using the initially resolved FX rates without network access while locked. It rejects
   changed inputs even when returning an otherwise unchanged revision. Deletion shares the user
   lock and rereads the revision before promotion. A disposable-database test races a split-aware
   acquisition correction against PDF generation and verifies rejection, old PDF retention and
   successful regeneration. Internal terminal reversal now retroactively removes the action from
   effective inventory while retaining its evidence and appending an account audit event; it
   restores quantities only when there are no later active splits or same/later parcel sales, and
   when no active reinvestment relies on split-adjusted entitlement at or after the split date.
   Correct or reverse such reinvestments first. Ordinary statement-backed asset-income receipts and
   their cash postings remain unchanged when a split is reversed; receipt corrections/reversals use
   their separate audited flow. Exact reversal
   retries, income preservation and corrected action
   reuse of the source/date with a new idempotency key are covered by localhost tests. No cash or
   acquisition records change.
   The write fence remains for unsupported writers by design. Protected posting/history endpoints
   and the frontend dialog are delivered; final broader historical protections and release gates
   remain outside the current implementation slice.
   The standalone account command prepares a statement-confirmed, account-bound payload and
   reviews eligible parcels against a supplied effective snapshot, rejecting inconsistent
   quantities, unsupported assets, ambiguous dates and existing same-day/later sales or actions.
   It neither fetches nor locks the snapshot and is not an API or a posting authorization.
   The internal ledger writer enforces ownership, source freshness and review under the account lock;
   endpoint exposure is delivered under the current release gates.

Income is an account/asset event with any necessary parcel allocation, not one full
dividend duplicated on each parcel. Distinguish distribution tax components from cash
received. Manual entry comes before automated estimates or provider imports.

Tax-impacting corporate actions need their own approved methodology and regression
tests before activation. Mergers, demergers, complex AMIT cases and bonus issues are
not assumed covered by a generic adjustment field. Unsupported cases are surfaced
and mark affected periods incomplete.

Exit gate: supported income and adjustments reconcile to cash and inventory without
duplicate return, changed original acquisition dates or implicit taxable transfers.

### 4. Replace synthetic equity with sourced valuations

Prerequisites: increments 2 and 3 for the supported accounting scope.

Deliver:

- Consolidated account/selected-accounts value in the user's reporting currency,
  with local-currency holdings and cash breakdowns.
- Historical inventory reconstructed from effective-dated operations rather than
  today's remaining quantities.
- Historical valuation using prices compatible with the corporate-action ledger;
  never double-apply splits or dividends from adjusted price series.
- Scheduled daily valuation independent of page visits, with safe retries, bounded
  backfill, logs and deployment scheduling instructions.
- Explicit price/FX as-of dates, market calendar/time-zone policy and stale-data status.
- Versioned replacement valuations after backdated corrections; old methodology is
  retained and never silently merged into the new chart.

Start with AUD reporting using the existing RBA-first FX mechanism where appropriate;
support other reporting currencies through a verified conversion policy, not relabelling
AUD amounts. Preserve cached rates and sources used by existing tax reports.

Exit gate: full sales leave proceeds in cash; external deposits change account value
without creating gain; no realised-P&L double counting or undisclosed missing valuations.

#### Revised delivery order: free-source foundation and deferred data

The original milestone remains open. Do not treat the current live prototype, or a
change to this plan, as completing its historical, scheduling or coverage requirements.
Proceed without subscribing to a paid API or assuming that a free candidate is licensed
or sufficient. Separate delivery into these tracks:

1. **Provider-independent foundation — partial.** Continue historical valuation
   orchestration around effective-dated inventory and cash; retain explicit missing-price
   and missing-FX outcomes. Internal, versioned valuation revisions and date-aware
   invalidation are implemented for eligible accounts. Add scheduled daily execution,
   bounded backfill, retry safety, operational logging and deployment instructions.
   Implement selected-account aggregation without treating an incomplete account as zero.
   These pieces must not depend on enabling an advanced FMP feature or a paid feed.
2. **Verified free-source coverage — partial.** Continue with the existing RBA, ASX
   intraday and Kraken slices, subject to their stated calendars and freshness limits.
   Evaluate additional free sources only after confirming entitlement, usage and display
   rights, instrument and currency identity, timestamps, adjustment policy and required
   market/session-close semantics. The existence of a free tier alone does not establish
   any of these properties. No unverified data is promoted to a complete valuation.
3. **Unresolved or paid-dependent coverage — deferred.** ASX official session closes,
   US and B3 market coverage, BRL FX and historical market prices remain unavailable
   unless a source meeting the same requirements is verified. It is not yet established
   that each requires a paid provider. Any paid integration or entitlement is a separate
   future decision and must remain optional and disabled by default.

The original milestone exit gate applies when all of its requirements are met. Until
then, explicitly report delivered slices and missing coverage; do not present sourced
historical charts, scheduled valuations or investment-return metrics as complete.
Production milestone 5 results still depend on appropriate complete valuations and flows;
fixture-based calculation work can proceed independently as described in the queue above.
A narrower release would require its own explicit acceptance and must not silently revise
these accounting or provenance requirements.

Implementation progress (23 November 2026): the live AUD valuation prototype is not release-ready.
Its account snapshot now runs under the shared account lock with the existing source and cash
completeness review; stale, unsupported, split-gated and archived accounts are rejected. No market
requests occur under that lock. Non-AUD cash now uses dated RBA observations, with verified
currency/series identity, original observation date, retrieval timestamp, raw quote, decimal
inverse and freshness status. The NSW publication calendar is verified only for 2026-2027
(`rba-nsw-2026-2027-v1`), including bank holidays and additional Anzac holidays; dates outside
that range are not certified. Today’s observation is excluded before 16:00 Australia/Sydney.
Freshness counts scheduled publication days in `(observationDate, valuationDate]`: three is
accepted, four is stale. FX and derived cash values round half-up to 12 decimal places.
Provider requests run between two locked snapshots. The second read rechecks source fingerprint,
opening identity, cash audit revision, holdings, balances and Sydney date; any change returns 409
rather than mixing revisions. Tax-report FX cache semantics remain unchanged. Missing RBA
currencies (including BRL), stale rates and unverifiable calendars leave values null; stale
observation metadata remains visible. Complete component subtotals may be displayed, but the
account total remains unavailable if any component is missing. Privacy masking is retained.
ASX AUD equities/ETFs now have an initial intraday quote path: exact symbol, exchange,
currency, asset kind and Sydney time zone are checked against Yahoo's regular-market
price/timestamp. The observation must belong to today's verified continuous session,
the provider must report `REGULAR`, and age must be at most 20 minutes (exact boundary
accepted). Price retrieval occurs outside account locks and freshness is reassessed after
the second snapshot. Quote timestamps, retrieval times, source and status are retained
and displayed; the UI labels the check time and offers refresh, with cached/offline disclosure.
The ASX Trade calendar (`asx-cash-2026-2027-v1`) follows the exchange's published calendar,
not NSW/RBA holidays: additional Anzac, August bank and October NSW holidays do not
automatically close ASX. Coverage is bounded to 2026-2027. Randomized opening is excluded
until 10:00 Sydney; ordinary continuous trading ends at 16:00, with auctions/post-close
excluded through 16:21:30. On published early-close days normal trading ends at 14:10;
later phases remain gated because their precise auction schedule is not verified.
Closed sessions, including weekends/pre-open, remain unavailable: Yahoo's regular-market
last trade is not proof of the official latest session close, and adjusted historical bars
are not substituted. This is partial ASX delivery, not completion of ASX or Item 4.
**Deferred provider dependency (12 December 2026):** do not subscribe to a paid feed for
this prototype. FMP's documented non-split-adjusted end-of-day endpoint and profile
request returned HTTP 402 with the existing key on 24 November; its advertised global
coverage is the Ultimate tier (US$139/month monthly, or US$99/month billed yearly, pricing
checked 12 December). Neither endpoint entitlement nor ASX official-close semantics and
display rights have been confirmed. FMP is a candidate, not a required vendor.
The existing FMP integration now keeps basic symbol search and quotes separate from the
optional advanced client. Historical prices, fundamentals screening and dividend-calendar
requests are disabled unless `FMP_ADVANCED_FEATURES_ENABLED=true`; the screener UI also
requires `NEXT_PUBLIC_FMP_ADVANCED_FEATURES_ENABLED=true`. Leave both disabled until plan
entitlement and data-display rights are confirmed. Existing historical-price consumers can
continue to their Yahoo fallback while the optional FMP module is disabled.
[EODHD's documented EOD endpoint](https://eodhd.com/financial-apis/api-for-historical-data-and-volumes/)
describes raw `close` prices and a free personal-use tier with 20 calls/day, one year of
history and 500 initial bonus calls. It is an **unverified free candidate**, not an enabled
provider: test a free account's ASX equity and ETF entitlement and latest-session data,
confirm official closing-price semantics and symbol/currency identity, update timing,
API quotas, product/display licensing and behavior through halts and corporate actions
before accepting its prices. Its demo key covers only a limited set of non-ASX instruments.
Leave unavailable any account total requiring an unverified ASX close; do not silently
substitute a last trade or adjusted series. Continue independent foundation work meanwhile.
Kraken crypto on AUD- or USD-quoted Kraken venues can use the exchange's public recent-trades
endpoint without an API key: the exact display pair and trade timestamp are checked, a
positive price is accepted only when at most 20 minutes old, and freshness is reassessed
after the second locked snapshot. USD holdings additionally require a current dated RBA
USD/AUD conversion under the same policy as USD cash; the quote and FX provenance are
shown separately. Missing or stale FX leaves the AUD value null even when the local quote
is current. There is no inferred market pair or estimated timestamp; unavailable, stale,
malformed or mismatched trades keep affected values null. Other crypto venues, US and B3
market valuation remain unavailable.
The agreed initial coverage is ASX, US equities/ETFs, B3 and Kraken crypto. Open-market and
crypto quotes must be no more than 20 minutes old; when an exchange is closed, accept only the
verified latest session close using its calendar. FX observations must be no more than three
Australian business days old (RBA uses its NSW publication calendar). Missing or unverifiable data
makes the affected component and total unavailable. Market quote provenance, exchange calendars
and verified FX fallback coverage still need implementation and tests. The ASX intraday
slice does not satisfy the closed-market session-close requirement.
Historical inventory groundwork now shares the existing split-aware parcel replay with the
dated entitlement reader. It reconstructs end-of-day parcel quantities from effective
acquisitions and sales, applies retained split effects, excludes voided transactions and
rejects malformed or oversold parcel histories rather than netting them into a plausible
balance. An internal, locked account snapshot now combines those quantities with cash
replayed through a completed Sydney day, bounded between the confirmed opening and yesterday.
It requires an active owned account and current, complete, funded source history, retaining
the current opening, source fingerprint and audit head. Corrections and reversals are applied
retroactively as currently effective, not reconstructed as a prior recorded revision.
Split cash-completeness gates still apply. The snapshot reader is not exposed and does not
itself fetch prices: verified historical prices, scheduled snapshots and other
reporting currencies remain pending. Existing synthetic
portfolio snapshots remain unchanged.

The 4A internal calculation now accepts that locked snapshot and explicitly supplied historical
observations; it makes no provider requests and adds no API, UI, schedule or persistence.
The inventory includes asset type and exchange code for identity checks. Output retains the
opening ID, source fingerprint and audit number from the locked read: these describe the
effective source at that read, not a stored prior revision or a guarantee against later changes.
Prices require matching asset/symbol/type/exchange/currency, an unadjusted basis, a dated close
or end-of-day input and an observation timestamp on the valuation's Sydney date. A previous-day
price is conservatively unavailable, including over holidays, rather than assumed to be the
latest session close. Supplied `CURRENT` status, source names and URLs are input assertions,
not independent proof of an official close, provider entitlement, or permitted use.
Production adapters and their verification remain future work.

AUD cash uses identity conversion. Supplied RBA FX inputs are checked against the bounded
publication calendar, the three-business-day rule, the raw quote's decimal inverse and the
16:00 Sydney publication boundary; their claimed origin is not authenticated. Missing,
stale, malformed or unsupported inputs leave the
affected component and total null while retaining supplied provenance. Holding and cash values
round half-up to 12 decimal places; aggregation does not add realised P&L. Synthetic tests
exercise the calculation and its locked inventory integration. This is not a production
historical valuation or an authorization to use an unverified source.
Validation: the three focused historical valuation/inventory/parcel suites passed
(65 tests), as did the backend production build, scoped ESLint and context build/check.
Disposable-database integration was not run for this slice. The additional
`yarn tsc --noEmit` check failed on existing errors in unrelated test files, including
`account-income-command.test.ts` and `draft-cash-ledger.integration.test.ts`; the
production build excludes test files and passed.

The 4B internal store persists immutable account/date versions with account-scoped
idempotency keys, stable request and inventory hashes, the supplied inputs, calculated
result, opening statement, source fingerprint, audit number and methodology. Versions
are saved and assessed under the same account lock as the historical source read. The
latest version becomes stale when a validated later audit affects its day, or its opening,
inventory or unaccounted source head changes; other dates remain current. Earlier versions
remain retrievable by their original retry key and are reported as superseded. Current
means current against recorded account history, not that any supplied market input is
independently verified. There is no public revision endpoint or production schedule.
Split/cash-completeness fences remain unchanged, and wider split and paired-operation
invalidation verification remains part of 4E before relaxing those fences.

Validation used a disposable PostgreSQL database: all 158 cash-ledger integration tests
passed, including five revision scenarios covering historical funding correction in both
date directions, reversal, trade correction, unaffected dates, concurrent retries and
funding, ownership, retained results and injected write failure. Focused historical
inventory/valuation tests and the backend build and scoped lint also passed.

The 4C work in progress adds a fixture-only standalone runner for completed Sydney days and backfills
of at most 31 days, with at most 1,000 account/day attempts per invocation. It scans
confirmed active real ledgers, excludes demo and deleted accounts, reports per-account
failures, and provides a continuation cursor when its bound is reached. Its default command
does not call a market-data provider. Tests can supply synthetic account/date observations
through an internal callback; changed fixtures create retained revisions, identical retries
reuse them, and source failures are reported without a write. Missing observations remain
incomplete, and `CALLER_ASSERTED` is not verification. The empty-input runner refuses to replace a revision containing
supplied observations. The command requires explicit enablement, `NODE_ENV=test` and a
local test-named database with a matching connected database name; this is a safety check,
not proof that the database is disposable. No production cron has been
installed or approved. A failure suppresses the continuation cursor and returns the
original bounded retry parameters; successful work in the failed batch is safe to repeat.
Pagination is over a changing account set, not a durable snapshot: repeat the original range
after concurrent eligibility changes. A separate local-test-only fixed-scope capture and
batch runner freezes a bounded list of account IDs, owners and opening identities for that
fixture invocation. Its scope-bound cursor detects accidental scope changes between pages,
and eligibility/opening changes cause the affected attempt to fail under the account lock.
The scope and cursor are caller-retained and caller-asserted: newly eligible accounts are not
included, cursor offsets can be altered, and neither digest nor completion proves coverage,
source authenticity or durable scheduling. Production scheduling and reliable monitoring
require a separate release gate. The full isolated cash-ledger suite passed (160 tests),
alongside 41 focused inventory, valuation and job tests, a backend build and scoped lint.

The internal 4D aggregation fixture sums up to 1,000 explicit, distinct selected-account
revisions for one Sydney end-of-day date. Every supplied revision must claim current status,
eligible account, complete AUD value and the same calculation methodology; missing, stale,
superseded, ineligible, unknown or incomplete inputs make the total unavailable, with the
first blocking reason per account. No partial total is returned. Values allow up to 100 integer
and 12 fractional digits; bounded summation retains their precision. Eligibility, revision
status and source data remain caller assertions; this fixture does not check ownership, demo
exclusion, atomic cross-account consistency or entitlement and is not an API or UI.
An internal recorded-revision aggregation now obtains selected-account locks in stable order,
checks ownership and active real-account cash eligibility, and reads all account heads and
revision statuses within one transaction. It rejects dates beyond a reviewed source boundary,
inconsistent stored metadata or invalid account histories; missing, stale or incomplete revisions
yield no partial total. Persisted
market inputs are still caller assertions, not source verification. The returned account heads
must be revalidated for any later use after the locks are released. No endpoint, production
schedule, price source or return calculation is enabled. A disposable-database test pauses
the aggregate after its first account read and confirms a paired transfer is blocked on the
selected account locks until the aggregate completes; afterwards its old revisions are stale.

#### 4E split-gate review and next safe slice

The existing fences serve different paths and cannot be removed together. Inactive-draft
source verification rejects retained split history. Generic live-cash writes also reject it;
the explicitly split-aware trade/cash paths use their own replay and audit checks. Legacy
financial mutations, moves and deletion are fenced under the account lock, as are import
commits with planned write steps. Split-affected price metrics remain separately blocked
because the enabled OHLC sources have no verified raw-price basis.

The next independent slice should first specify and test how opening/source certification
reconstructs the effective split and reversal timeline without losing the original statement,
cash funding or audit continuity. Cover backdated splits and reversals, pre/post-opening
dates, missing or tampered effects, dependent trades and reinvestments, stale source heads,
failed-write rollback and concurrent source changes using disposable database fixtures.
Only then consider relaxing the particular certification fence. Do not infer safety for
imports, legacy mutations, other writers or market-price metrics from that one review.

The first database characterization covers a funded split and later sale across the
opening and split boundaries, effect deletion and alteration, a reversal followed by a
corrected split, alteration of retained reversed effects, rejected pre-opening splits,
rollback and a source review concurrent with split posting. Current production cash
completeness and historical inventory remain blocked for all retained split history.
An entirely reversed split remains retained: its current source review is still incomplete,
and historical inventory, recorded period snapshots and live valuation remain blocked even
before any replacement split is posted. A source review racing the reversal sees either
the original or reversed audit head, not a mixture.
Additional database characterization covers a split-dependent reinvestment, including
cash replay and rollback when its reversal is blocked, and a stale split-reversal head
after a cash posting. After the dependency or stale head is resolved, reversal retains
the split fence and historical inventory remains unavailable.
Live valuation now also has its own retained-split fence after cash review, so a future
cash-certification change cannot implicitly enable valuation without a verified price
basis. The tests do not establish complete reversal, correction, dependency or writer
coverage and do not authorize relaxing any other fence.

The internal recorded-ledger flow projection is independent of split certification: it
requires the existing cash-completeness gate, including its split restriction. It covers
confirmed real accounts, paired transfer corrections/reversals and explicit account
selection, but is not a verified AUD flow series or evidence of complete market valuations.

### 5. Ship proper investment returns and rebuild risk metrics

Prerequisite: increment 4.

Deliver:

- Investment gain over a supported interval:
  ending value - starting value - net external contributions.
- TWR using valuations at external-flow boundaries, or an explicitly named approximation
  where the required observations are unavailable. Do not label an approximation TWR.
- XIRR with dated external flows, opening and terminal values, and explicit unavailable
  results for insufficient data, non-convergence or ambiguous solutions.
- Income, costs and currency attribution with a documented reconciliation to total gain.
- Separate investment-return analytics from existing per-trade win/loss/expectancy tools.
- Volatility, drawdown and Sharpe rebuilt from cash-flow-adjusted returns with documented
  frequency, annualisation, risk-free assumptions and sample-quality gates.
- UI labels distinguishing period returns, inception trade returns and annualised returns.

Do not show professional-looking risk figures merely because a sample count is high.
Missing flow-boundary prices, incomplete income or unsupported events must affect
availability. Mixed shares/crypto portfolios need an explicit calendar policy.

The internal fixture-only gain/TWR kernel takes caller-supplied AUD values, signed external
flows and a completeness assertion. It accepts at most 1,000 strictly ordered interior flow
boundaries, checks each before/after reconciliation and preserves missing inputs as
unavailable. It links exact rational interval factors and rounds the final fractional return
to 12 decimal places, half away from zero. Amounts use the accounting amount format; timestamps
must be UTC with seconds and optional milliseconds. All output is `CALLER_ASSERTED`, not verified.
There is no production integration or public endpoint, and the remaining 5A work and 5B
release gates are unchanged.

The fixture flow classifier accepts one caller-asserted event and explicit selected account IDs.
Deposits and withdrawals are external only for selected accounts. A transfer is one atomic,
same-currency paired principal: it cancels when both accounts are selected, is external when
exactly one is selected, and is outside scope otherwise. A supplied principal is already in AUD;
an external flow without one is unavailable. Transfer fees, trades, income, FX and reinvestments
are not capital flows. The caller must separately supply fee effects, event timing, effective
revisions, ownership and completeness; no currency conversion or source verification occurs.

The fixture attribution reconciliation accepts a caller-supplied signed AUD investment gain
after external flows, signed market movement and currency impact, plus non-negative income
and costs. It requires `gain = market movement + income - costs + currency impact` exactly,
with no rounding or automatic residual, and returns no partial breakdown for missing,
incomplete or mismatched inputs. Callers must allocate every item and price/currency
interaction consistently without double counting; taxes are included in costs only when the
supplied gain also includes them. Amounts use the bounded accounting format. Reconciliation
does not validate the classification, source, scope, dates or currency conversion, and does
not make attribution available for production.

The fixture XIRR solver uses caller-asserted dates, AUD values and signed external flows with
the ACT/365 investor-perspective equation. It accepts up to 100 ordered flows after
the opening date through the closing date, whose valuation must include closing-day flows,
aggregates flows on the same UTC date, and only solves cash-flow sequences with exactly one
sign change. Multiple sign changes are unavailable even when a unique root might exist.
It bisects `log(1 + rate)` within `[-25, 25]`, with at most 160 iterations, and reports
out-of-range or non-convergent cases rather than guessing. Available annualised fractional
returns are rounded to 12 decimal places; cases whose rounded bracket cannot be resolved,
including an exact rounding boundary, are unavailable. This is a numerical fixture calculation,
not a production solver or verification of input timing, completeness, provenance or FX.

The fixture risk kernel accepts only caller-asserted daily, cash-flow-adjusted returns for a
continuous UTC calendar-day series. Its experimental policy requires 30-3,660 consecutive
daily observations and annualises using 365 days; it is not an approved mixed-market calendar
or evidence that weekend observations are valid. It computes running-peak drawdown, sample
standard deviation and a Sharpe ratio using an explicitly supplied annual risk-free rate
converted to a daily compounded rate. Gaps, missing values and incomplete sources make the
metrics unavailable; missing risk-free input or zero variance makes Sharpe unavailable.
A terminal total loss retains a 100% drawdown but prohibits annualisation. None of the
fixture's inputs, sample-quality threshold or outputs is approved for production presentation.

Synthetic integration tests connect cash-only fixture valuations, selected-account aggregation,
funding and transfer classification, gain/TWR, XIRR and daily risk. They cover a missing FX
observation and ensure a deposit is not treated as investment return. These cases demonstrate
fixture interoperability only; they do not prove source eligibility or production readiness.

Exit gate: contributions/withdrawals do not improve or damage return artificially;
reinvestment does not create duplicate income; known reference TWR/XIRR results pass.

### 6. Expand ingestion and Australian tax readiness

Prerequisites: accounting rules and reconciliation established in increments 1-5.

Deliver:

- Broker CSV adapters chosen for actual product needs, with preview and reconciliation.
  Automatic connections are a separate integration project.
- Crypto transfers with cost-base carry-over and staking income; crypto-to-crypto
  disposals and DeFi remain explicit follow-on scope.
- Exact CGT discount calendar rules, tax-component reporting and entity policy.
- Accountant-reviewed reference cases before stronger tax-accuracy claims.
- Machine-readable exports of holdings, cash, income, operations and valuation metadata.

Preserve the existing report revision model and account-selection scoping. If tax entity
identity changes loss-chain semantics, approve a separate migration design first.

Exit gate: each new adapter/event type demonstrates no duplication, reconciled balances
and correctly classified tax effects before it is advertised as supported.

### 7. Add decision tools on the verified foundation

Prerequisite: increment 5; income forecasting also depends on increment 3.

After increments 1-6 are complete, conduct a whole-application frontend UI, layout and
user-experience review before designing or adding decision tools. Foundation delivery has
introduced many new workflows, so review information architecture, navigation and feature
discoverability; end-to-end task flows and account context; responsive layout and accessibility;
and consistency across loading, error, offline, privacy and blocked states. Record and prioritize
the findings, then decide which changes should be completed before new decision tools. This
product review is a post-foundation follow-up, not a reason to expand current accounting slices or
weaken their safety and write gates.

- Benchmarks using comparable currency, period and total-return methodology.
- Target allocation/rebalancing, income calendars and ETF overlap.
- Controlled accountant sharing and broader operational hardening as separate projects.

Do not prioritise these ahead of accounting completeness.

## Minimum acceptance examples

Amounts below are synthetic test data, not existing user balances.

| Scenario                                                                           | Required outcome                                                                  |
| ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Open with AUD 10,000 cash; buy 10 units at AUD 100 plus AUD 10 fee                 | Cash 8,990; units 10; at an unchanged price account value 9,990                   |
| Sell 4 of those units at AUD 120, fee AUD 5                                        | Cash 9,465; units 6; at price 120 account value 10,185; realised trade P&L 71     |
| Then sell the remaining 6 at AUD 120, fee AUD 5                                    | Cash/account value 10,180; units 0; no separate realised gain added to value      |
| Deposit AUD 5,000 with no market movement                                          | Value rises 5,000; investment gain and TWR remain unchanged                       |
| Receive AUD 100 gross income with AUD 15 withholding                               | Cash increases 85; gross income 100 and withholding 15 shown separately           |
| Record a non-cash franking credit                                                  | No cash increase; tax metadata retained                                           |
| Transfer AUD 1,000 between two selected accounts, without fees                     | Combined value/return unchanged; source and destination balances change           |
| Apply a 2-for-1 split                                                              | Units double; total parcel cost unchanged; no gain caused by the split            |
| Two concurrent purchases exceed available cash together                            | At most the adequately funded operation posts; no negative cash or partial writes |
| Retry an import or trade request                                                   | Same result; no second acquisition or cash posting                                |
| Missing required historical FX or price                                            | Incomplete status and affected metric unavailable, not zero                       |
| Edit a trade included in the opening statement                                     | Explicit reconciliation requirement; no silent opening-balance rewrite            |
| XIRR: opening outflow 1,000 on 01/01/2025; terminal value 1,100 on 01/01/2026      | 10% within a defined numerical tolerance                                          |
| TWR: value 1,000 grows to 1,100; deposit 900; value then grows from 2,000 to 2,200 | 21% cumulative TWR, not a return driven by the deposit                            |

## Migration and release safety

- Use expand/backfill/enable stages; never overwrite committed migrations.
- Do not run production migrations from an agent/local session. Use the existing
  deployment pipeline, verified backup and restore procedure, and a rehearsal first.
- Backfill provenance from existing operations only where unambiguous. Do not invent
  missing income, transfers, cash, source precision or opening statements.
- Reconcile per-account inventory and balances before enabling confirmed accounting.
- Keep legacy endpoints/metrics available during transition with explicit semantics.
- Changing pre-cutover records or effective dates can invalidate confirmation and
  downstream valuations; show the impact and require resolution.
- Posted-record retention must be coordinated with account closure/deletion and the
  existing user soft-delete/purge flow. Auditability does not mean retaining data forever.
- Enable per account, not globally. Rollback disables the new view/write mode without
  deleting postings or silently creating a divergent legacy history.

## Engineering verification for every increment

- Focused unit tests for arithmetic, dates, FX, rounding and accounting classifications.
- Controller/service tests for ownership, atomicity, correction and idempotency.
- Database-backed tests for migrations, unique source links and concurrent spending.
- Frontend tests for funding prompts, opening confirmation, corrections, missing data
  and query invalidation. Confirm mobile, light/dark and offline read-only behaviour.
- Regression fixtures for manual and imported parcels, partial closes and CGT outputs.
- Build/type-check, existing lint and targeted suites; aim for at least 80% line coverage
  of new accounting logic.
- Swagger updates for every changed route/shape.
- Regenerate backend context, then pull the frontend contract, update the manual type
  mirror, regenerate frontend context and review contract drift.

## Implementation progress

The following records delivered implementation slices; the opening preview and inactive-draft
work below is already implemented, not the current next task. Some earlier progress notes describe
work that was outstanding at that point; the current remaining work is listed at the end of this
section. Statements such as "future corrections" describe that earlier slice, not current
availability. Dedicated live correction and void workflows supersede those older limitations;
legacy direct financial writers remain blocked.

Use the dashboard's "Opening-balance preview" for a selected real account to review a
chosen end-of-day date and explicit currency balances. Preview is read-only and cannot confirm
an account or generate deposits. It shows parcel reconciliation and trade-only projected
cash, with blockers for incomplete records, ordering and unsupported imported currencies.

After reviewing, "Save inactive draft" explicitly persists a new statement revision with
its cash and inventory snapshots. Saved drafts can be reopened as inputs, but must be
previewed against current records again. Saving creates no spendable balance and does not
alter trades. Retrying the same reviewed content returns the existing draft.

The cash engine prepares exact trade/fee and deposit/withdrawal legs and checks the entire
dated cash timeline using explicitly supplied intraday order. It distinguishes external capital
from profit and refuses historical funding gaps, duplicate execution cash, missing currency
balances and precision overflow. Draft operations remain inactive. A separate live writer now
requires an active ledger plus its matching confirmed Sydney opening statement, verifies the
source-fingerprint chain and trade snapshots, then commits the trade, cash postings and ledger
head atomically. No endpoint confirms or activates accounts.

Inactive drafts now retain cash operation identities, exact postings and snapshot trade links.
Internal staging serializes writes by locking the account and rejects stale source records,
duplicate execution cash and historical funding gaps. Database tests cover competing withdrawals,
idempotent retries, atomic child-write rollback and erasure cascades. Manual cash-flow staging is
available in the review UI, but these are isolated draft histories, not live account cash.

Manual full/partial close, close-event correction and parcel deletion now share the owned-account
lock with draft staging. Sale creation/correction and parcel recomputation commit together, and
remaining units are reread under a parcel lock before selling. Real database tests verify competing
closes cannot sell the same units twice and recomputation failures roll back the sale/correction.
These routes still use legacy trade arithmetic; they do not create live cash postings.

Buy creation now resolves the account and commits the parcel with its nested BUY in one locked
transaction. Acquisition edits reread sold units under lock, reject bought units below disposed
units, and recompute status and realised gains after cost/fee/quantity changes. Account moves lock
both accounts in stable ID order and recheck ownership and the demo boundary. Database tests
cover acquisition rollback, edit/sale races and opposite-direction moves without deadlocks.
These operations still preserve legacy trade arithmetic and do not post live cash.

Import commits now take the same account lock and compare current events/eligible holdings with
the server-prepared plan before writing. A concurrent sale, acquisition edit, account move,
deletion, review edit or discard produces a 409 rather than stale/implicit reallocation.
Imported BUYs, allocated SELLs, parcel recomputation and source links commit or roll back together.
Review merges, discard and deferred reward reattachment also participate in the account lock.
Database tests cover import/manual-writer races, duplicate commits, rollback and lost-update
prevention; the frontend refreshes failed imports for review without automatically retrying commits.
This does not bind commits to a browser preview token or introduce live cash.

Trading-account close/reopen/rename/delete now participate in account locks. Closing checks
current open/partial parcels in the transaction; deleting real accounts checks current parcels
and tax-report references before erasure. Demo deletion still cascades its entire disposable tree.
Explicit reopening is required before adding open holdings to an archived account. Acquisition
edits/moves that would create open holdings there roll back; fully closed history can still be
corrected. A missing explicit account ID returns 404 rather than silently rerouting to Main.
Tax-report revision creation also locks selected accounts before retaining their opaque references,
and rejects deleted accounts or changed current revisions. Purge rechecks deletion eligibility
at the actual delete, protecting users restored after its initial scan.

Participating writes now take a shared active-user barrier before account locks. Deletion waits
for earlier trades, then marks the user deleted and revokes sessions in one transaction; later
writes fail their locked recheck. Restoration and session persistence are atomic, login/refresh
cannot recreate sessions after revocation, and concurrent refreshes rotate a token at most once.
Profile updates recheck user/password state under the exclusive barrier. New account creation,
destination resolution, opening draft saves and legacy daily snapshot writes also participate.
Independent accounts retain concurrency. Fixture-only DB tests cover disposal/deletion ordering,
late buys, restore/refresh rollback and restore-versus-purge behavior.

Password-reset issuance and completion now use the exclusive user barrier. Reissuance replaces
tokens atomically; completion consumes exactly one still-owned/unexpired token and commits the
password change plus all reset/refresh-token revocation together. Deleted/purged users cannot
reset, and concurrent completions succeed at most once. Reset email delivery remains outside
locks; a deletion/reissue can invalidate an already dispatched link.

Manual/import history backfills, explicit historical recalculation and stop-hit persistence
now take user/account/parcel locks and condition writes on their original calculation inputs.
Acquisition edits, moves, closes, stop edits and deletion cannot be overwritten by stale
provider results. Background skips/failures are logged, and explicit requests return 409 for
changed inputs. The frontend refreshes conflicted position queries without retrying mutations.
Provider fetches remain outside locks. This does not establish quote freshness or a new
valuation methodology; shared asset/exchange/FX-cache writes and unrelated watchlist/screener
mutations are outside the financial barrier, and signup's initial session creation is unchanged.

Cash operations now retain a stable immutable identity while corrections append linked
reversal/replacement revisions, reasons and retry hashes. Capital corrections restate the
effective-dated economic timeline and recheck all subsequent funding; recording time is kept
separate. An explicit corrected date/order may be supplied, but no boundary crossings, ordering
collisions or earlier cash deficits are permitted. Original/revision/posting history remains
intact; a pure reversal is terminal, and execution identities cannot be reused afterward.
Staging and old retries now use corrected balances. Fixture-only database tests cover competing
corrections/withdrawals, retry deduplication, rollback, immutable audit and cascade erasure.
The existing draft identities are extended, not duplicated into an independently editable
trade ledger. These records remain inactive and opening-revision-scoped; live identity
selection/cutover still needs implementation.

The pure reversal/replacement contract also handles trade cash and fees, but corrections to
real trades remain disabled until source trades and postings can change atomically.
There is no correction/deposit UI or endpoint in this slice. Replacement cannot rebind the
account, source, operation kind or transaction allocations.

The isolated trade slice now atomically records a proposed BUY, its cash legs and a durable
draft execution ID. Each new proposed BUY creates a separate parcel. Partial/full proposed
SELLs select that parcel explicitly; dated decimal inventory replay refuses earlier sales,
overselling and currency mismatches. Dated cash replay includes fees and external funding,
so simultaneous buys cannot overspend, simultaneous sells cannot reuse units, and capital
corrections cannot remove money already consumed by a proposal. Identical retries reuse the
same trade/parcel IDs; changed request content conflicts. Failures roll back the proposed
trade, cash operation, links and posting children together.

These are intentionally isolated proposals, not a second live trade ledger. Existing
`Position`/`Transaction`, opening revisions, current portfolio views and tax reports stay
untouched. Proposed sales can now select new draft BUY parcels or confirmed opening parcels.
Draft execution IDs in
cash links are snapshot references, not live transaction IDs. Ownership/source rechecks,
active-real-account requirements, precision/replay limits and user/account locks remain in force.
Original date/sequence slots remain reserved even after reversal/correction; new operations
cannot reuse them. The proposed-trade writer is internal only, with no HTTP/UI or activation.

Proposed-trade corrections now append a combined immutable trade/cash revision and exact
reversal/replacement cash legs. Their retry hashes include quantity and price independently,
even when a different quantity/price pair has the same consideration. Corrections/reversals
rebuild both the dated parcel graph and cash timeline before committing: a BUY cannot be reduced
below disposed units or reversed while active sells remain, and SELL proceeds cannot be removed
if later spending depends on them. Reversing a SELL restores its units; an unused BUY can then
be reversed. Reversals remain terminal; original identities and audit rows are retained.
Replacement cannot change the account, asset, selected parcel, operation kind or currency.
Earlier revisions and original requests can be retried without duplicate effects and return
current draft projections. Standalone cash corrections cannot mutate a proposed trade.
The implementation reuses the existing revision JSON and postings; no additional migration
or live holding changes are required. This remains an internal inactive workflow with no UI.

Opening-parcel proposals seed exact units directly from the immutable reviewed balance;
they never synthesize an acquisition or repost boundary cash. Keys are `opening:<opening-row-id>`,
not live position IDs, so a different statement/revision cannot silently reuse them.
The seed includes zero-unit parcels (which cannot be sold) and keeps each parcel separate.
It is the boundary quantity, not today's live remaining quantity: existing post-boundary trades
are not automatically added to an isolated scenario. Only explicit staged proposals affect it.
New opening sales verify the owned long source parcel and unchanged preview fingerprint;
stored rows must match the reviewed JSON and newly verified source inventory. Retries use
stored identities and projections, even after source changes; new writes then require a fresh
opening revision. Opening parcel projections expose their `positionId`/symbol and a null
`assetId`, since the old opening schema did not snapshot asset IDs. Each new SELL independently
records its verified asset identity without requiring live lookups for historical retries.

The same atomic correction/reversal path now handles opening sales, including exact unit
restoration, downstream purchase/withdrawal funding checks and competing allocations.
Recorded live-trade cash cannot coexist with opening-sale proposals in one draft, preventing
double-counting a legacy disposal; this guard retains reserved original identities after reversal.
Fixture tests preserve existing live BUY/SELL rows and opening balances through proposals,
corrections, rollback and concurrent unit allocation. No schema or HTTP/UI changes are required.

An internal read-only `reconcileDraftOpening` report now brings the existing checks together
under the owned account/user barrier. It validates draft audit history, replays effective
cash without requiring a positive funding result, and compares opening units with fresh live
boundary/current units. `openingDifference` compares saved versus freshly reconstructed
boundary units; `scenarioDifference` compares proposed versus expected live remaining units.
Neither difference silently adjusts holdings. New draft parcels are listed separately, and
missing/new live references are explicit nulls rather than invented zero balances.

The report distinguishes changed source data from the passing of time by rechecking the
saved observation date. It includes current preview blocking issues and lists observed
post-boundary transactions as `LINKED`, `UNLINKED` or `REVERSED`. Linkage is identity coverage,
not verification of the current execution's economic contents; source changes still require
review. Missing or re-dated linked executions are retained as excluded-source review items.
Active opening-sale proposals on a live parcel are identified as potential overlaps with
recorded post-boundary transactions, never automatically equated with or allocated to them.
Reports reject oversized reads or more than 100000 overlap references instead of returning
partial reconciliation.

Cash evidence is a strict, user-attested statement snapshot with date, currency balances,
source and reference. Preview compares every tracked currency against exact dated replay
without writes. Persisted evidence and per-currency reason/note decisions are immutable;
decisions describe a reviewed variance but never adjust cash or clear it. Reconciliation
recalculates each snapshot against currently effective dated operations and retains the
original attestation and decision history.

The review UI exposes cash funding gaps, source drift, parcel differences, trade linkage,
possible overlaps and statement-date variances. It permits only separately dated, explicitly
sourced manual deposits/withdrawals through the locked inactive writer; exact replay and
funding checks still apply. This is not a balancing-adjustment control and does not change
live cash or holdings. Cash remains `UNVERIFIED`, and the report always returns
`accountingActive: false` and `activationReady: false`, even when replay exactly matches
user-attested evidence.

The same review now lists already-applied Kraken BUY/SELL executions and can stage an execution
using only its persisted import amounts and transaction links. The user must supply an explicit
stable sequence; the endpoint does not accept cash amounts or infer intraday ordering. Duplicate
event identities and transaction identities already linked to another draft operation,
opening-boundary executions, unsupported currencies, missing/mismatched transaction links and
incompatible opening-sale proposals are rejected or shown as ineligible. Transaction identity
remains reserved after reversal, preventing the same live trade from being staged again under a
different source reference.
Imported execution cash now permits audited sequence-only corrections through a dedicated
source-aware endpoint and review control. The account-locked writer revalidates the original
applied Kraken event and complete transaction links; date, consideration, fees, currency and
source identities remain unchanged. Revision replay checks the same invariant, retains exact
reversal/replacement audit legs and rejects occupied slots or a sequence that creates an intraday
funding deficit. Expected revision checks and retry hashes prevent competing edits or duplicate
effects. Original staging retries return the corrected projection. Cash-only reversals and
financial/source edits remain unavailable: those require coordinated trade and cash correction.
This remains inactive draft cash, not broker verification or live posting.

The review now exposes the existing immutable capital-correction engine for manual deposits and
withdrawals. Users can replace a date, stable sequence or amount, or explicitly reverse a mistaken
entry, with an audit reason and review acknowledgement. Currency, kind and source identity are
retained from the original entry. Corrections require the expected revision, preserve retry
identity, reject downstream funding deficits and expose audit reasons in the report. Reversal is
terminal. Corrections do not change attested statement evidence; its current variance is recomputed.
This does not expose trade/import corrections or enable live accounting.

Kraken remains the only supported import integration. Additional exchanges are optional,
demand-driven follow-ups after the accounting foundation, not a prerequisite for cutover. CSV
imports need no separate activation switch; future read-only API connections will require explicit
per-user connection and disconnection controls. Binance and Coinbase enum entries do not imply
implemented adapters.

At this point in delivery, atomic live trade/posting integration and the remaining supported
financial paths were still outstanding. The gated live writer and manual BUY/SELL correction
workflows described below have since landed; the remaining coordinated financial paths and
activation gate are listed at the end of this section.

Recorded manual long BUY/SELL transactions can now be staged from the same review, using only
their transaction identity and an explicitly entered intraday sequence. Money, fees, currency and
date are sourced from the persisted trade and checked again under the account lock. Broker-linked
allocations use the import workflow instead; imported parcels and short positions are excluded.
The report explains unavailable entries, including already-reserved transaction identities.
Concurrent identical submissions have one cash effect; funding/source failures roll back without
changing trades. This closes the missing manual execution-linking workflow. The later implementation notes below
describe the subsequent live posting and manual correction work; those capabilities remain gated
until an account is explicitly provisioned through a reviewed cutover.

Financial correction policy is manual-first: imported execution values remain source records;
future import corrections need separate audited, source-aware adjustments rather than overrides.
As a prerequisite, legacy editors now reject financial edits, instrument/account changes and
deletion of trades already linked to draft cash, including reversed operations. Imported
acquisitions and broker-linked SELL allocations cannot be financially rewritten, moved or deleted
through those editors. Guards run under the same account/parcel locks as staging. Notes and
non-financial metadata remain editable; frontend editors submit only changed financial fields,
so a notes save cannot overwrite an imported timestamp, rounded fee or partial parcel quantity.
Those guards remain in place; the dedicated coordinated manual acquisition and sale workflows
below are the only financial execution corrections currently exposed. Live accounting remains disabled.

Opening-reconciliation manual SELL corrections update the draft sale, recomputed parcel results
and linked draft cash atomically. The review requires exact price/fee strings, effective date, stable sequence,
audit reason, explicit acknowledgement, expected operation head and expected source fingerprint.
Quantity, instrument, parcel, currency and source identity cannot change. Date corrections must
stay after opening, on/after acquisition and within the original observation date. Same-day
corrections preserve the original timestamp. Gross cash uses the existing transaction precision:
quantity times price rounded half-up to 2 decimal places; price supports 12 fractional digits and
fees 8. Unrepresentable values fail before the live write.

The approved opening policy is **audited continuation**. Each immutable cash revision includes
before/after sale snapshots and a numbered before/after source fingerprint link. All reads and
appends validate the chain from the original opening fingerprint and verify its current source
snapshots; the opening statement itself is never rewritten. Other drafts become stale. Statement
evidence stays unchanged and variances are recomputed. Dated funding failures, source/head drift,
occupied slots and audit failures roll back every live and draft change. Retries reuse their
saved audit revision without rewriting the trade, including after later corrections.

Manual acquisition corrections now share that atomic writer and audited continuation. They can
change the purchase date, exact quantity, price and fees while retaining every existing sale.
The corrected quantity must cover all sales; the date must precede their dates, stay after opening
and within the reviewed observation date. Same-day sales require effective draft cash explicitly
ordered after the purchase. Broker-linked sale allocations and imported acquisitions are excluded.
The single-BUY parcel's cost basis, total bought value, fees, capital allocation, remaining quantity,
status and realized results are updated together; stale acquisition-based drawdown/run-up and
unrealized PnL caches are cleared. A quantity correction can close or reopen the parcel without
changing any sale allocation. The UI explicitly warns about cost-basis/tax impacts and protects
offline/stale edits, exact amount strings and retry identity.

Existing live quantities use Float storage. This workflow rejects quantities above the safe integer
limit, with more than 12 fractional digits or whose decimal value changes through a Float round trip;
it does not migrate or replace existing live portfolio calculation arithmetic. New purchase audits
are tagged `kind: BUY`; historical untagged sale audits retain their original canonical hashes.
Both execution kinds share one globally ordered source continuation chain.

The gated live writer now handles manual BUY/SELL commands and complete supported Kraken BUY/SELL
import batches, with exact cash postings, source snapshots, account-scoped manual idempotency and
funding validation. Imported execution sequence is derived from timestamps within each Sydney
date; identical timestamps and any existing cash/trade activity on an affected Sydney date are
blocked. Pre-commit source validation excludes only the locked pending batch being committed;
unrelated source drift remains a conflict. Legacy position creation/close, financial edits,
moves, deletion and account deletion remain blocked for ledger-backed accounts until coordinated
correction workflows exist. Kraken imports to legacy accounts retain their existing behavior.
There is deliberately no account activation or opening-confirmation workflow, and the existing
trade-entry UI still uses the legacy path for legacy accounts.

### Audited corrections for live manual sales

The history editor can append a cash correction for eligible live manual SELLs through
`POST /api/accounts/{id}/trades/{transactionId}/corrections`. The immutable revision records the
reason, expected revision/source head, before/after execution snapshots and exact reversal and
replacement cash legs. Only sale date, stable sequence, price and fees are editable; quantity,
parcel, currency and source identity stay fixed. Imported and broker-linked sales, reversals and
sequence-slot reuse remain unavailable.

The account and parcel are locked while the current source, correction head, opening/observation
date bounds and reserved sequence slots are revalidated. The corrected cash timeline must remain
funded. The transaction, recomputed parcel values, revision postings and accepted source
fingerprint commit atomically. History exposes correction controls only for eligible active
real-account sales, requires an audit reason and disables offline writes. This does not activate
accounts or change behavior for legacy accounts.

### Audited corrections for live manual acquisitions

Eligible manual BUYs now use
`POST /api/accounts/{id}/trades/{transactionId}/acquisition-corrections`. The same live revision
and cash replay machinery supports date, sequence, exact total bought quantity, price and fees.
Instrument, account, currency and purchase identity are fixed. All existing sales are preserved:
the purchase must cover their quantities and precede their dates and same-day cash sequence.
Imported purchases and parcels with broker-linked sales remain excluded.

The purchase, parcel cost basis, remaining quantity, status, realized results, reversal/replacement
cash legs and accepted source fingerprint commit atomically. Quantity corrections can close or
reopen a parcel; acquisition-based drawdown/run-up and unrealized caches are cleared. Original
operations/postings remain unchanged and retries reuse the original audit revision even after
later BUY/SELL corrections. The editor uses exact full purchase values, not prorated remaining
holdings, requires an audit reason and explicit financial/tax-impact acknowledgement, and blocks
offline and stale writes. Controls are available from holdings and closed-trade history so fully
sold parcels remain correctable. No account is activated.

### Audited corrections for live imported executions

Ledger-backed imported Kraken BUY/SELL executions can be corrected through
`POST /api/accounts/{id}/imported-executions/{eventId}/corrections`. The immutable
revision records the original event identity, audit reason, expected revision/source
head, transaction snapshots and exact reversal/replacement cash legs. Date, stable
sequence, price and fees may change; quantity, parcel allocations, currency and source
identity remain fixed. The original `ImportedEvent` is never rewritten.

The correction locks the owned account and affected parcels, revalidates the applied
source event and all linked transactions, checks opening/observation date bounds and
same-day BUY/SELL order, then replays the full cash timeline. Insufficient funding,
changed allocations, unsupported short parcels, multiple currencies, and fees in a
different currency are rejected. Transaction/parcel projections, revision postings,
audit chain and accepted source fingerprint commit atomically. Holdings expose imported
BUY controls, and history exposes imported BUY and SELL controls, including closed
parcels. Inputs require an audit reason; offline and stale submissions are rejected.

### Delivered: terminal audited manual trade voids

Active real ledger-backed accounts can void manual SELLs and unsold manual BUYs via
`POST /api/accounts/{id}/trades/{transactionId}/voids`. A SELL void restores inventory;
a BUY void requires no effective sales and removes its parcel from effective holdings.
Voided acquisitions are not treated as disposals or genuinely closed positions.
Transactions retain their original economic fields; nullable `voidedAt` markers are
validated against an immutable terminal operation revision. Original operations,
postings and corrected snapshots remain intact, with reversal-only revision postings.
Original and corrected date/sequence slots remain reserved.

The owned account/parcel locks serialize voids with participating trade writers.
Revision/source checks and full dated cash replay reject stale requests, inconsistent
audits and downstream funding deficits. Trade markers, parcel recomputation, reversal
postings and the accepted fingerprint commit atomically. Imported allocations and
non-trade parcel adjustments are deliberately unsupported, as are subsequent corrections
or new voids against a terminal trade. Identical prior retries remain safe.

Holdings, close events, current CGT/statistics, import inventory and opening previews
exclude voided economic effects. Previously generated tax PDFs remain immutable and
their source-usage timestamps mark affected reports stale. UI actions require an audit
reason and financial acknowledgement, block offline/privacy/stale submissions, and retain
retry identity. The account-filtered history view exposes paginated retained void audits
via `GET /api/accounts/{id}/trades/voids`, independently of current disposals.

No real or demo account is activated by this milestone.

### Increment 2 historical step details

These descriptions retain the original requirements and delivery evidence for 2A-2F.
Those slices are delivered; see the current status register rather than restarting them.
No step implicitly activates existing accounts.

#### 2A. Supported operation and lifecycle policy

Document the launch matrix for legacy, inactive-draft, active real-ledger and archived
accounts. Keep imported voids, cross-account financial moves, deletion and unsupported
currencies/shorts blocked. Source drift blocks new writes without automatically accepting
changed holdings or history; supported audited corrections/voids are the recovery path for
covered manual changes, while unsupported drift requires reviewed reconciliation before a
future confirmation/recovery workflow. Closure is allowed after effective holdings are closed,
even with residual cash or statement variance. The closed account retains cash/history read-only;
explicit reopening is required before new financial writes and does not reset accounting state.

Exit: no legacy writer can bypass a supported ledger mutation; each unsupported action has
an explicit error and documented recovery path. Demo ledgers remain ineligible for real-ledger
operations; no demo ledger is provisioned.

#### 2B. Live deposits and withdrawals

Reuse exact cash commands, account locks and dated replay for explicit real-ledger funding.
Require owned active ledger state, stable date/sequence, exact amount/currency, source/
reference and retry identity. Deposits/withdrawals are external capital, never P&L or
automatic balancing adjustments. Agree the public request/response and stale-review contract
before adding Swagger/API/hooks. Do not treat inactive draft funding as live funding.

Exit: deposits fund later trades; withdrawals cannot unfund any point in the timeline.
Same retries have one effect; changed retries conflict. Concurrent spends, foreign accounts,
source drift and injected final-write failures leave no partial operation/postings/head.
Provide UI entry and failure feedback without offline queues.

Delivered and verified 8 November 2026: `POST /api/accounts/:id/cash-operations` stores
cash-only audited operations with no synthetic transaction, and the frontend provides an
online-only deposit/withdrawal form. Backend unit/controller tests passed (63 tests), the
localhost cash-ledger integration suite passed (71 tests), and the frontend feature tests
passed (68 tests). Backend/frontend builds and lint passed; backend context, frontend context,
and vendored OpenAPI contract checks are current. The dashboard can show the form before an
account is ledger-enabled; the server remains authoritative and rejects ineligible accounts.
Capability-aware entry is still part of the later routing/readiness work; no accounts were
activated.

#### 2C. Live funding corrections and reversals

Reuse immutable capital revision rules: preserve source/kind/currency, expected revision,
audit reason and original postings; replacement changes only supported date/sequence/amount.
Reversal is terminal. Reserve historical slots, replay the complete dated timeline and
recompute evidence variances without rewriting attestations. Capital revisions take a slot
in the account-wide audit-number chain and bind to the expected audit head and source
fingerprint. Their previous/next source fingerprints are identical: cash-only changes must not
pretend they changed trade or holdings sources.

Exit: corrected/reversed funding that would unfund a purchase is rejected atomically;
old retries remain safe after later revisions. The UI shows current effective capital
separately from original and reversal/replacement audit legs.

Delivered and verified 8 November 2026: `GET /api/accounts/:id/cash-operations` exposes the
current effective funding alongside original records and retained revision postings.
`POST /api/accounts/:id/cash-operations/:operationId/corrections` appends amount/date/sequence
replacements or a terminal reversal. Every correction requires the current operation revision,
account audit number and accepted source fingerprint; stale requests fail closed. Original and
prior replacement date/sequence slots remain reserved, and each replacement or reversal is
accepted only if exact dated replay remains funded. Revisions use the shared audit order while
leaving the accepted trade-source fingerprint unchanged. The frontend displays original versus
effective values, signed reversal/replacement legs and reason; mutations are online-only and
reversal requires explicit acknowledgement. Backend focused unit/controller tests passed
(196 tests), localhost ledger integration tests passed (74 tests), and focused frontend tests
passed (51 tests). Backend/frontend builds and lint passed; generated context and vendored
contract checks pass in both repositories. No accounts were activated.

#### 2D. Live balances, activity and reconciliation

Delivered and verified 8 November 2026: `GET /api/accounts/:id/cash-operations` now returns
the exact replayed balances, paginated effective-dated activity, retained original/current
operation summaries and revision postings/reasons, opening boundary, reviewed as-of date,
source freshness, unsupported/unlinked events, and up to 20 retained user-attested evidence
comparisons. Evidence variance is recomputed against the full effective ledger timeline at its
attested date; decisions and original statements are not rewritten. Unsupported source
operations are explicit, and active stale source history makes the result incomplete. A closed
account remains readable but is clearly marked `NOT_REVALIDATED` and read-only.

The dashboard review shows cached last-successful data offline with a stale warning and never
queues writes. It explicitly distinguishes user attestation from broker verification. Manual and
imported trade replay, sale void, evidence variance, archive, source drift, unlinked trades and
tampered postings are covered by localhost integration cases. Targeted backend unit/controller
tests passed (172), localhost accounting integration tests passed (78), frontend feature/API
tests passed (31), backend/frontend builds and lint passed, and both context builds/checks plus
the vendored contract check passed. The first integration run caught a fixture mutation that did
not alter the source fingerprint; the fixture was corrected to mutate the transaction amount
that feeds the fingerprint, and the complete 78-test suite then passed. No activation occurred.

Exit met for the scoped read surface: balances match one replay of trades, imports, corrections
and voids, without adding gains separately; tampered audits fail visibly. The larger accounting
system remains incomplete by design—attested evidence is not broker verification or proof of
complete performance.

#### 2E. Ordinary manual trade-entry routing — Done

`GET /api/accounts/:id/trade-capability` returns the backend-owned effective-date capability
(`LIVE_LEDGER`, `LEGACY`, `DEMO`, `ARCHIVED` or `BLOCKED`), the opening boundary and the next
available same-day sequence. It validates account ownership, active confirmed-ledger state,
source freshness and unsupported history without activating or provisioning the account.
Ordinary BUY and partial/full SELL forms route through the coordinated writer only for
`LIVE_LEDGER`; legacy/demo flows remain unchanged. Live entry preserves acquisition and close
metadata, enforces the post-opening boundary, and reports funding failures explicitly.
Unknown/unavailable capability, blocked/archived state, and offline live writes fail closed;
live writes are never queued. Existing legacy/demo offline behavior is unchanged; for
non-demo API-backed accounts, offline queueing requires cached capability to explicitly
identify `LEGACY` or `DEMO`.

Exit verified: the empty-account BUY and full SELL integration case preserves metadata and
advances the dated sequence; backend focused tests (49), the localhost accounting integration
suite (79), frontend focused tests (137), both builds, both linters, both context checks and
the frontend contract check pass. No account is activated.

#### 2F. Reviewed confirmation, controlled enablement and release proof

**Cutover policy:** saved draft operations, proposals and revisions are never carried into the
live ledger automatically. A selected opening statement containing any such operation cannot
be confirmed. Existing activity on other inactive statement revisions remains immutable and
inactive; confirmation requires the user to explicitly acknowledge that those drafts are
excluded, not posted or promoted into real holdings. The confirmed statement's immutable
confirmation audit records that choice. No draft is deleted or modified.

Confirmation is per-account and requires an explicit user action. The service revalidates the
selected saved statement under the owned account lock and inside the same transaction that
creates its active ledger. Source fingerprints must still match at the reviewed observation
date; current opening inventory must have no blocking preview issues; dated cash must replay
without a funding gap; the latest user-attested cash evidence must be funded and exactly match
replay; and no post-boundary trades may remain. Users must select an opening boundary after
their existing trade history, because saved activity on the selected draft blocks confirmation.
Unsupported import, income, short, currency or audit states block confirmation rather than being
inferred or discarded. Evidence remains user-attested, not broker-verified. Unknown opening
valuations do not block cash/trade accounting, but confirmation explicitly acknowledges that
performance returns remain unavailable until sourced valuations exist.

Under the owned account lock, revalidate the reviewed Sydney end-of-day opening inventory,
cash, statement version and accepted source; record the actor, acknowledgements, cash evidence
identity and excluded draft activity; then atomically confirm the statement and create its
active ledger. Activity on other inactive drafts is shown with statement/version/count and stays
retained but excluded; it is never promoted or posted. Retries with the original idempotency key
and payload return the same confirmation; conflicting keys/payloads cannot create another
ledger. Unit and disposable-localhost tests cover stale source, selected-draft activity,
idempotency, competing confirmation, account close and user-deletion races. The only activation
path is this explicit authenticated action; saving/reviewing a draft, capability lookup and
ordinary trade entry do not activate accounts.

Exit: one eligible account can be enabled deliberately, never in bulk; rejected/stale/failed
confirmation has no partial effects. Unknown valuations keep returns unavailable even if
cash/trade tracking can be enabled. The feature is implemented and tested on disposable
localhost fixtures only; no real account has been activated.

### Handoff and commit discipline

For each step, update this checklist, the relevant ADR/README/glossary, Swagger and tests in
the same change set. Record unresolved decisions rather than marking a partially wired step
delivered. Keep architectural rationale in the ADR and operational delivery status here.

Validate targeted tests first; database tests must use disposable localhost fixtures:

```bash
yarn test --run
yarn build
yarn lint
RUN_ACCOUNTING_DB_TESTS=1 yarn vitest run src/lib/draft-cash-ledger.integration.test.ts
yarn context:build
yarn context:check
```

Commit the tested backend milestone, including migrations and generated context, first.
Then in `piggy-fe` run `yarn contract:pull` against that committed backend, update manual types,
run tests/build/lint, run `yarn context:build`, `yarn contract:check` and `yarn context:check`,
and commit the corresponding frontend milestone. Do not wait for all foundation increments
to finish. Deploy additive backend migrations through the existing pipeline before dependent
frontend code; this is not permission to provision real ledgers manually.

Income/transfers/adjustments 3A-3H have since been delivered with explicit gates. Follow the
current whole-plan implementation queue for remaining valuations, returns, ingestion and tax
work. Ledger-backed demo accounts remain a separate proving-ground decision, not a shortcut to
real-account activation.

The 8 November 2026 2D context build, frontend contract pull, and both repositories' context and
contract freshness checks passed. The frontend contract metadata still names backend HEAD
`6d2566b28103` because the backend milestone is uncommitted; after committing backend 2D, pull the
contract again and regenerate frontend context so the recorded source commit matches that backend
commit. Worktrees remain uncommitted; do not activate accounts.

Ledger-backed demo accounts are a subsequent controlled proving ground, not enabled by this
increment. They should share the accounting engine and audit/funding rules with real accounts,
but start from explicit virtual cash rather than broker-statement evidence. Existing demos must
not be silently migrated or reinterpreted, and must remain excluded from real aggregates and tax.

## Existing implementation references

- [Parcel model and transactions](../prisma/schema.prisma)
- [Parcel service](../src/lib/position-service.ts)
- [Current synthetic equity calculation](../src/lib/portfolio-calc.ts)
- [Current statistics methodology](../src/lib/statistics-engine.ts)
- [Historical AUD FX](../src/lib/fx-rates.ts)
- [Kraken import pipeline](../src/lib/imports/service.ts)
- [Parcel invariant](./adr/0001-one-buy-per-position.md)
- [Report revisions](./adr/0010-append-only-tax-report-revisions.md)
- [Crypto exchange currency boundaries](./adr/0014-crypto-venues-split-by-quote-currency.md)
- [Deferred crypto transfers and staking income](./adr/0015-crypto-staking-parcels.md)
- [Frontend dashboard](../../piggy-fe/src/components/DashboardView.tsx)
- [Frontend snapshot workflow](../../piggy-fe/src/hooks/useExchangeDiscovery.ts)
