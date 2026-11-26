# IS-LOADING — project context

> Modern Amusements · zero-dependency macOS CLI · live btop-style dashboard.
> This file is the shared context for every agent in `.opencode/agents/`.

## GOAL

Answer one question instantly: **what is plugged in, is it loading/charging, and how is the machine doing?** Everything else is decoration. Prefer a fast, correct, quiet answer over a broad one.

## Stack & hard constraints

- **macOS only.** Node 18+, ESM (`.mjs`), zero runtime dependencies, no build step.
- Every data source is a **read-only macOS command** (`system_profiler`, `ioreg`, `diskutil`, `pmset`, `netstat`, `vm_stat`, `sysctl`, `ps`, `df`, `ipconfig`, `networksetup`, `systemextensionsctl`/`system_profiler` for audio). Never mutate system state.
- **Pure parsers** live beside collectors in `lib/collect.mjs`; collectors only shell out and hand text/JSON to parsers. Unit-test the parsers with fixtures, never with live hardware.
- Brand: neo orange `#ff6600`, hairline rules, uppercase micro labels, MA mark from `assets/ma-logo.svg` (rasterised in `lib/brand.mjs`). Keep the mark upright and orange.
- Live mode is the **default**; `--once` is the snapshot. Live mode uses the alternate screen buffer and repaints in place — never spam scrollback.
- Dashboard scales to `process.stdout.columns/rows`, stacks below 80 columns, repaints on `SIGWINCH`.

## Map

| Path | Role |
| --- | --- |
| `bin/is-loading.mjs` | CLI entry: flags, live loop, alt-screen, EPIPE, network rate deltas |
| `lib/collect.mjs` | Collectors + pure parsers; `collectAll()` assembles the snapshot |
| `lib/render.mjs` | Terminal dashboard panels, meters, widths, fit/trim logic |
| `lib/theme.mjs` | ANSI palette, bar renderer, visible-length helpers |
| `lib/brand.mjs` | MA half-block mark + brand name |
| `assets/ma-logo.svg` | Original brand SVG (source of truth for the mark) |
| `tests/parsers.test.mjs` | Parser unit tests (`node --test`) |
| `README.md` | User-facing usage |

## Domain knowledge (do not re-discover)

- `system_profiler SPUSBDataType -json` **misses HID-only devices**. The Sony WH-1000XM3 is a real USB power sink at 500 mA (VID `1356`, PID `3283`) but only appears in `ioreg -r -c IOUSBHostDevice -l -w0`. Keep `parseIORegUSB()` as the cross-check.
- `Bluetooth` is paired/connected state only; a wired headset charging over USB is a separate device. Do not conflate them.
- Analog 3.5 mm headphones have no device node in macOS; Audio is the only place they can surface.
- "Loading" = USB power draw, mounted volume, active Bluetooth connection, or charging battery.

## Rules

1. **Context first.** `git log --oneline -5` + `git status --short` → this file → targeted `grep` → then act.
2. **Targeted edits.** Never rewrite a file to change one line. Preserve surrounding style.
3. **Proof before claim.** Every change ends with `npm test` and a render smoke test:
   `node -e "Promise.all([import('./lib/collect.mjs'),import('./lib/render.mjs')]).then(async ([c,r])=>{const d=await c.collectAll();process.stdout.write(r.render(d,{color:false,width:96,height:38,live:true}))})"`
4. **No dependencies.** Do not add packages, a transpiler, or a build step. A `package-lock.json` is not needed.
5. **No system writes.** Collectors stay read-only; never pipe into `pmset`, `networksetup`, `diskutil` mutating verbs, etc.
6. **Keep the mark upright and orange.** If the logo looks rotated, check row order in `lib/brand.mjs` against `assets/ma-logo.svg`.
7. **Copy runs from the symlink.** `npm link` points `/opt/homebrew/bin/is-loading` at this folder; a running watcher keeps old code until restarted. Kill stale watchers when verifying a change.

## Verification commands

```bash
npm test                 # parser suite
npm run once -- --no-color   # snapshot, plain
npm run json | head       # raw snapshot
is-loading --version      # linked CLI
```

## Answer format

See `.opencode/agents/ANTWORTFORMAT.md`. Terse, proof-first, no essays.

## Remote

`https://github.com/ModernAmusements/is-loading` · `main` · public. Commit with conventional prefixes (`feat:`, `fix:`, `docs:`, `chore:`) and push.
