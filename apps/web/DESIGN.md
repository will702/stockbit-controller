---
name: Stockbit Multi-Account Controller
description: Calibrated Porcelain & Smoked Liquid Glass — dual-theme trading workstation fusing Anthropic warmth, Stockbit trading DNA, Apple Liquid Glass chrome, ClickUp collapsible navigation, and tactile modern neomorphism.
colors:
  canvas-light: "#faf9f5"
  canvas-dark: "#111110"
  surface-light: "#ffffff"
  surface-dark: "#1c1c1a"
  surface-subtle-light: "#f2f0e8"
  surface-subtle-dark: "#171715"
  ink-light: "#1f1e1c"
  ink-dark: "#f5f4f0"
  ink-secondary-light: "#5a5751"
  ink-secondary-dark: "#b5b1a9"
  stockbit-emerald: "#00ab6b"
  stockbit-emerald-text: "#008a56"
  stockbit-emerald-dark: "#10c480"
  stockbit-crimson: "#d93837"
  stockbit-crimson-dark: "#f85a59"
  amber-dryrun: "#b46105"
  amber-dryrun-dark: "#f59e0b"
  cobalt-focus: "#1d4ed8"
  cobalt-focus-dark: "#60a5fa"
typography:
  display:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Text, Plus Jakarta Sans, Inter, system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.025em"
  headline:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Text, Plus Jakarta Sans, Inter, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: 1.35
    letterSpacing: "-0.02em"
  body:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Text, Plus Jakarta Sans, Inter, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "0em"
  mono-data:
    fontFamily: "JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, monospace"
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: "-0.01em"
rounded:
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
  full: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "20px"
components:
  button-buy:
    backgroundColor: "{colors.stockbit-emerald}"
    textColor: "#ffffff"
    rounded: "{rounded.md}"
    padding: "8px 16px"
  button-secondary:
    backgroundColor: "{colors.surface-light}"
    textColor: "{colors.ink-secondary-light}"
    rounded: "{rounded.md}"
    padding: "6px 12px"
  card-panel:
    backgroundColor: "{colors.surface-light}"
    textColor: "{colors.ink-light}"
    rounded: "{rounded.lg}"
    padding: "16px"
  input-well:
    backgroundColor: "{colors.surface-subtle-light}"
    textColor: "{colors.ink-light}"
    rounded: "{rounded.md}"
    padding: "6px 12px"
---

# Design System: Stockbit Multi-Account Controller

## Overview

**Creative North Star: "Calibrated Porcelain & Smoked Liquid Glass"**

Stockbit Multi-Account Controller balances calm editorial clarity with surgical trading precision. Inspired by Anthropic's warm neutral grounds, ClickUp's structured collapsible navigation, Apple's Liquid Glass structural chrome and critically-damped fluid springs, tactile modern neomorphism for interactive wells/keycaps, and Stockbit's authentic emerald-and-crimson trading signals, the workstation adapts effortlessly between sunlit daylight trading (`#faf9f5`) and low-light evening monitoring (`#111110`) via native CSS `light-dark()` tokens.

**Key Characteristics:**
- **Dual-Theme Native Cascade:** Follows OS `prefers-color-scheme` by default via `<meta name="color-scheme" content="light dark">` and `light-dark()`, with instant Light / System / Dark override and zero-FOUC persistence.
- **Role-Separated Materials:** Translucent frosted Liquid Glass is reserved strictly for floating structural chrome (Sidebar Rail, Dynamic Island Safety Capsule, Spotlight Command Palette, native `<dialog>` sheets, and Toast cards), while dense financial tables and orderbooks sit on crisp opaque neomorphic cards.
- **Hardware-Like Safety Signposting:** Execution mode (`DRY-RUN` vs `LIVE`), Emergency `KILL SWITCH`, and live IDX `WIB` session status stay anchored inside a centered Dynamic Island Safety Capsule.

## Colors

A restrained dual-mode neutral foundation keeps attention on market depth, P&L polarity, and account readiness rather than decorative color washes.

### Primary
- **Stockbit Emerald** (`#00ab6b` solid fill, `#008a56` AA text in Light; `#10c480` in Dark): Owns BUY actions, active BUY segmented pills, armed TP/SL protection badges, `TRADING_READY` dots, and open IDX market indicators.
- **Stockbit Crimson** (`#d93837` in Light; `#f85a59` in Dark): Strictly reserved for SELL actions, `LIVE` real-money unlocks, `KILL SWITCH` / `HALTED` states, and negative P&L figures.

### Secondary
- **Safety Amber** (`#b46105` in Light; `#f59e0b` in Dark): Signals `DRY-RUN` simulation mode, `DATA_ONLY` PIN locks, paused TP/SL rules after server restart, and un-snapped IDX tick warnings.
- **Cobalt Focus** (`#1d4ed8` in Light; `#60a5fa` in Dark): Reserved for keyboard `:focus-visible` outlines, Hybrid/Local mode chips, and active filter highlights.

### Neutral
- **Warm Alabaster / Smoked Charcoal Canvas** (`#faf9f5` / `#111110`): Primary viewport background.
- **Crisp Surface Card** (`#ffffff` / `#1c1c1a`): Opaque card panels (`neo-panel`) holding orderbooks, KPI metrics, and holdings tables.
- **Recessed Well** (`#f2f0e8` / `#171715`): Soft inset surface (`neo-well`) for inputs, segmented tracks, and orderbook containers.
- **Ink Ramp** (`#1f1e1c`, `#5a5751`, `#76726a` in Light; `#f5f4f0`, `#b5b1a9`, `#8d8980` in Dark): Primary, secondary, and muted labels tuned for WCAG AA contrast.

### Named Rules
**The Strict Semantic Color Rule.** Emerald, Crimson, and Amber never decorate idle chrome—their presence always denotes market direction, capital state, or execution risk.

**The No Glass-on-Glass Rule.** Never layer translucent `backdrop-filter` chrome on top of another translucent surface or behind tabular numeric data.

## Typography

**UI Sans:** `-apple-system, BlinkMacSystemFont, "SF Pro Text", "Plus Jakarta Sans", "Inter", system-ui, sans-serif` (geometric humanist swap for Stockbit's proprietary `BitSans` paired with Apple optical system sans)
**Tabular Data & Code:** `"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace`

**Character:** Calm sentence-case UI labels paired with strict `tabular-nums` monospace numerals on every quote, spread, lot count, fee, and IDR total so columns never jitter on live ticks.

### Hierarchy
- **Display / KPI Figures** (700, `1.25rem`, `line-height: 1.2`, `letter-spacing: -0.025em`): Portfolio Equity, RDN Cash, Unrealized P&L, and live ticker `lastPrice`.
- **Headline / Panel Titles** (600, `0.875rem`, `line-height: 1.35`, `letter-spacing: -0.02em`): Workspace header titles, dialog titles, and panel headers.
- **Body / Controls** (400–500, `0.75rem`, `line-height: 1.5`, `letter-spacing: 0`): Form labels, table cells, and instructions.
- **Micro Labels & Keycaps** (600, `0.625rem`–`0.6875rem`, `letter-spacing: 0.05em` uppercase on table headers): Table column headers, sidebar group labels (`TRADING`, `OPERATIONS`), and `⌘K` / `1`–`6` keycaps.

## Layout

- **Application Shell:** Two-region desktop layout combining a sticky collapsible Left Sidebar Rail (`258px` expanded / `68px` collapsed via `[` hotkey, converting to a slide-over drawer below `1024px`) with a flexible main column (`max-w-[1640px]`).
- **Floating Header (`56px`):** Slim sticky translucent bar housing workspace title/subtitle (left), centered Dynamic Island Safety Capsule (center), and `⌘K` Command Palette + `Sync RDN` controls (right).
- **Trade Workspace Grid:** 12-column grid (`gap-5`) pairing a sticky `OrderTicket` + 10-level Depth Orderbook (`col-span-5` / `xl:col-span-4`) with the 4-card KPI strip and `PositionMatrix` (`col-span-7` / `xl:col-span-8`).

## Elevation & Depth

Depth combines subtle top-edge specular bevels (`inset 0 1px 0`) with soft ambient shadows rather than flat borders or heavy drop shadows.

### Surface & Shadow Vocabulary
- **Floating Liquid Glass Chrome** (`.glass-rail`, `.glass-capsule`): `backdrop-filter: blur(24px) saturate(180%–190%)`, translucent tint (`74%–82%` opacity), specular top rim, and soft ambient shadow (`0 10px 30px -10px rgba(28, 25, 23, 0.14)` light / `0 14px 36px -10px rgba(0, 0, 0, 0.6)` dark).
- **Elevated Tactile Panel** (`.neo-panel`): Solid card surface with `1px` hairline border, inner top highlight, and `0 1px 3px` (light) / `0 4px 16px -6px` (dark) elevation.
- **Recessed Control Well** (`.neo-well`): Inset shadow (`inset 0 1px 2px`) + bottom rim reflection (`0 1px 0`) grounding text inputs, selects, and segmented switch tracks.
- **Raised Keycap / Pill** (`.neo-raised`): Crisp top highlight + `0 1px 2px` lift that physically depresses (`inset` shadow + `scale(0.97)`) on pointer-down.

## Shapes

- **Cards & Modals:** `16px` (`rounded-2xl`) on primary `Panel` cards, KPI tiles, and `<dialog>` sheets; `24px` (`rounded-3xl`) on the auth unlock card.
- **Interactive Controls & Wells:** `12px` (`rounded-xl`) on inputs, selects, segmented tracks, and medium buttons; `8px` (`rounded-lg`) on compact `xs` buttons and `<kbd>` keycaps.
- **Status Pills & Safety Capsule:** `9999px` (`rounded-full`) on `Badge` chips, quick-ticker pills, theme switcher track, and the Dynamic Island Safety Capsule.

## Components

### Buttons (`Button.tsx`)
- **Shape:** `12px` (`sm`/`md`) or `8px` (`xs`) radius with crisp `1px` border and top specular highlight.
- **Variants:** `buy` (Stockbit Emerald `#00ab6b` white text), `sell` (Crimson `#d93837`/`#f85a59` white text), `primary` (Cobalt `#1d4ed8`), `secondary` (`.neo-raised` neutral), `danger` / `warning` (low-tint semantic pills), and `ghost`.
- **Feedback:** Instant `active:scale-[0.97]` depression in `150ms`.

### Segmented Control (`SegmentedControl.tsx`)
- **Structure:** `.neo-well` track containing a `motion` `layoutId` spring-animated `.neo-raised` active thumb (`type: "spring", bounce: 0, duration: 0.28`).

### Native Modal Dialog (`Dialog.tsx`)
- **Implementation:** Native `<dialog>` opened via `showModal()`, styled with `.glass-capsule`, `overscroll-behavior: contain`, `@starting-style` entrance scale+opacity, and `closedby="any"` + pointer fallback for outside light-dismiss.

### Navigation Rail (`SidebarRail.tsx`) & Dynamic Island (`TopBar.tsx`)
- **Sidebar:** Grouped `Trading` (`1`–`3`) and `Operations` (`4`–`6`) items with `motion` `layoutId` sliding active pill, semantic badges, fleet readiness card, and Light/System/Dark segmented switcher.
- **Dynamic Island Capsule:** Centered morphing pill unifying `DRY-RUN`/`LIVE`, `KILL SWITCH`/`HALTED`, and live `WIB` IDX session telemetry.

## Do's and Don'ts

### Do:
- **Do** use `.neo-panel` opaque surfaces for all numeric tables, orderbooks, and KPI metrics to preserve `≥ 7:1` legibility.
- **Do** preserve `tabular-nums` and monospace fonts for prices, lots, P&L percentages, spreads, and timestamps.
- **Do** respect `@media (prefers-reduced-motion: reduce)` and `@media (prefers-reduced-transparency: reduce)` in all custom animations and glass layers.
- **Do** enforce 2-step confirmation (`ConfirmButton`) or typed confirmation (`ENABLE LIVE TRADING`) on destructive or real-money actions.

### Don't:
- **Don't** stack translucent `.glass-capsule` panels on top of `.glass-rail` or use `backdrop-filter` behind dense data tables.
- **Don't** use `text-white` on neutral or subtle surfaces—reserve white text strictly for solid `bg-buy-solid`, `bg-sell`, and `bg-accent` fills.
- **Don't** hardcode `class="dark"` or bypass `<meta name="color-scheme">` / `light-dark()` tokens when adding new UI.
