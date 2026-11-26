# is-loading

A live, btop-style macOS dashboard that answers one question fast: **what is plugged in, what is loading, and how is the machine doing?**

Bootstrapped from the `MA_WEBSITE` project setup — ESM Node tooling, npm scripts, Neo Grotesque-style mono, hairline rules, uppercase micro labels, brand orange `#ff6600`, and the MA mark from `assets/ma-logo.svg`.

## Run it

```bash
npm start                            # live dashboard (default)
npm run once                         # single snapshot
npm link && is-loading               # global command
```

No dependencies, no build step — just Node 18+ on macOS. Panels scale to your terminal width and height, and resize live with the window.

## Options

| Flag | What it does |
| --- | --- |
| `--once`, `-1` | single snapshot instead of live mode |
| `--watch`, `-w` | live mode (already the default) |
| `--interval <sec>` | refresh rate in live mode (default 2) |
| `--json` | machine-readable snapshot (implies `--once`) |
| `--no-color` | plain output (also respects `NO_COLOR`) |
| `--version`, `-v` | print version |
| `--help`, `-h` | show help |

## Dashboard

- **Header** — MA mark, machine/chip/macOS, live counters (devices, loading, paired Bluetooth, volumes), clock.
- **Plugged in** — USB, Thunderbolt/USB4 and USB devices found via the IORegistry, with vendor, VID/PID, serial, speed, current draw, USB interfaces and power state. `LOADED` when drawing power or exposing media.
- **Bluetooth** — paired devices with connection state, battery level and address. Headphones are sorted first.
- **Volumes** — external/removable disks with filesystem, usage bar and mount point.
- **System** — CPU %, load averages, memory %, wired/compressed/swap, disk %, live network RX/TX rates, process count and uptime.
- **Power** — battery %, charging state, time remaining, AC source, cycle count, health, max capacity and low-power mode.
- **Audio** — Core Audio devices with transport and default input/output flags.

All commands are read-only and use tools that ship with macOS (`system_profiler`, `ioreg`, `diskutil`, `df`, `pmset`, `netstat`, `vm_stat`, etc.).

## Notes

- "Loading" covers all senses: USB power draw, Bluetooth connection, mounted volumes, charging battery.
- HID-only USB devices (e.g. a Sony WH-1000XM3 in wired mode) can be absent from `system_profiler`; the IORegistry cross-check catches them.
- Analog 3.5 mm headphones have no device entry in macOS — the Audio section is the only place they can appear.
- The logo is stored as the original SVG in `assets/ma-logo.svg` and rendered as pre-rasterised ANSI half-block art, so the CLI stays dependency-free.

## Development

```bash
npm test                            # parser unit tests
npm run json > snapshot.json        # raw data
```

Project context lives in `AGENTS.md`; OpenCode agents are in `.opencode/agents/`
(`master`, `collector-agent`, `renderer-agent`, `test-agent`, `code-review-ag`).
All answers end with the proof block defined in `.opencode/agents/ANTWORTFORMAT.md`.
CI runs the parser suite and a snapshot smoke test on `macos-latest`.
