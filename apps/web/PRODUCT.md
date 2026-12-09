# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Active Indonesian equity (IDX) traders and multi-account operators running Stockbit Chrome profiles locally on desktop (macOS/Windows) who need consolidated portfolio visibility, simultaneous multi-account limit/panic execution, automated TP/SL monitoring, and master-follower copy trading.

## Product Purpose

Stockbit Multi-Account Controller orchestrates multiple authenticated Stockbit Chrome sessions from a unified local workstation—enabling capacity-aware multi-account order fan-out, real-time 10-level IDX depth orderbook trading, hybrid/native/local TP & SL protection, copy-trade mirroring, passive endpoint discovery, and IDX tick/sizing simulation.

## Positioning

A localhost-only multi-account Stockbit execution cockpit with deterministic IDX Fraksi Harga tick compliance, per-account buying power / holdings sizing, and explicit hardware-like safety guardrails (DRY-RUN default, typed LIVE unlock confirmation, emergency kill switch, and 2-step destructive confirmations).

## Operating Context

- Runs locally on `127.0.0.1:4101` (web) backed by local Fastify + WebSocket + SQLite + Playwright Chrome profiles (`exodus.stockbit.com` / `carina.stockbit.com`).
- Protected by a session token unlock gate (`X-SBC-Token` / `.data/session-secret`).
- Operates during IDX market sessions (WIB timezone) across light office/daylight and dark low-light trading setups.

## Capabilities and Constraints

- Six core workspaces: Trade & Positions (`1`), TP/SL Monitor (`2`), Copy Trade (`3`), Accounts & Profiles (`4`), Endpoint Inspector (`5`), IDX Sizing Lab (`6`).
- Global hotkeys: `⌘K`/`Ctrl+K` command palette, `1`–`6` workspace switch, `[` sidebar collapse, `?` shortcut reference, `Esc` dismiss.
- Hard safety constraints: `DRY-RUN` vs `LIVE` mode switch requires typing `ENABLE LIVE TRADING`; Emergency Kill Switch halts all writes and triggers; destructive batch cancels use 2-step `ConfirmButton`.
- Zero invented commercial claims or placeholder data in live UI; client-side calculations use `@stockbit-controller/shared` IDX rules.

## Brand Commitments

- Stockbit Emerald (`#00AB6B`) for BUY / Ready / Open market signals and Stockbit Crimson (`#EE4A49`) for SELL / Danger / Halt signals.
- Dual Light & Dark theme following OS preference with manual toggle.
- ClickUp + macOS collapsible glass sidebar rail + floating Dynamic Island Safety Capsule + Anthropic warm editorial minimalism + modern tactile neomorphism.

## Product Principles

1. **Safety First, Speed Second:** Execution mode (`DRY-RUN` vs `LIVE`), Kill Switch, and IDX session status must remain unmistakable at a glance without consuming vertical workspace room.
2. **Clarity Under Density:** Financial numerals (`tabular-nums`), orderbooks, and multi-account holdings tables sit on crisp, opaque, high-contrast surfaces—never blurred glass-on-glass.
3. **Keyboard-First Flow:** Instant workspace navigation, orderbook click-to-price, and command palette execution keep active traders in flow.
