#!/usr/bin/env node
/** is-loading — see what is plugged in, what is loading, and how the Mac is doing. */

import { collectAll } from '../lib/collect.mjs';
import { render, renderJson } from '../lib/render.mjs';
import { createTheme } from '../lib/theme.mjs';

const VERSION = '0.1.0';

// Piping into `head` should exit quietly instead of throwing EPIPE.
process.stdout.on('error', (error) => {
  if (error.code === 'EPIPE') process.exit(0);
  throw error;
});

function help(color) {
  const t = createTheme({ color });
  return [
    `${t.orange('◆')} ${t.bold('IS LOADING')}  ${t.dim(`v${VERSION}`)}`,
    '',
    t.dim('Check plugged-in devices, loading state and system vitals on macOS.'),
    '',
    t.orange('USAGE'),
    '  is-loading [options]',
    '',
    t.orange('OPTIONS'),
    '  --once, -1          single snapshot (live is the default)',
    '  --watch, -w         live refresh (default)',
    '  --json              machine-readable snapshot (implies --once)',
    '  --interval <sec>    refresh rate in live mode (default 2)',
    '  --no-color          strip ANSI colour',
    '  --version, -v       print version',
    '  --help, -h          show this help',
    '',
    t.orange('EXAMPLES'),
    '  is-loading',
    '  is-loading --watch --interval 3',
    '  is-loading --json > snapshot.json',
    '',
  ].join('\n');
}

function parseArgs(argv) {
  const options = {
    json: false,
    watch: true,
    watchExplicit: false,
    interval: 2,
    color: Boolean(process.stdout.isTTY) || Boolean(process.env.FORCE_COLOR),
    help: false,
    version: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--version' || arg === '-v') options.version = true;
    else if (arg === '--json') options.json = true;
    else if (arg === '--once' || arg === '-1') options.watch = false;
    else if (arg === '--watch' || arg === '-w') {
      options.watch = true;
      options.watchExplicit = true;
    }
    else if (arg === '--no-color' || arg === '--plain') options.color = false;
    else if (arg === '--interval' || arg.startsWith('--interval=')) {
      const value = arg.includes('=') ? arg.split('=')[1] : argv[++i];
      const seconds = Number(value);
      if (!Number.isFinite(seconds) || seconds < 0.5) {
        throw new Error(`Invalid --interval value: ${value}`);
      }
      options.interval = seconds;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  if (options.json && !options.watchExplicit) options.watch = false;
  return options;
}

async function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`is-loading: ${error.message}\n\n${help(false)}`);
    process.exitCode = 1;
    return;
  }

  if (options.help) {
    process.stdout.write(help(options.color));
    return;
  }
  if (options.version) {
    process.stdout.write(`${VERSION}\n`);
    return;
  }
  if (process.platform !== 'darwin') {
    process.stderr.write('is-loading: built for macOS — hardware collectors may return no data here.\n');
  }

  let previous = null;
  function withRates(data) {
    const current = data.overview?.network?.counters;
    const prior = previous?.overview?.network?.counters;
    const elapsed = previous
      ? (Date.parse(data.generatedAt) - Date.parse(previous.generatedAt)) / 1000
      : 0;
    data.networkRate = current && prior && elapsed > 0
      ? {
          rx: Math.max(0, (current.rx - prior.rx) / elapsed),
          tx: Math.max(0, (current.tx - prior.tx) / elapsed),
        }
      : { rx: 0, tx: 0 };
    previous = data;
    return data;
  }

  const draw = (data) => render(data, {
    color: options.color,
    width: process.stdout.columns || 110,
    height: process.stdout.rows || 36,
    live: options.watch,
  });

  if (options.watch) {
    // Alternate screen buffer: repaint in place, leave no scrollback spam.
    process.stdout.write('\x1b[?1049h\x1b[?25l');
    let busy = false;

    const refresh = async () => {
      if (busy) return;
      busy = true;
      try {
        const data = withRates(await collectAll());
        const output = options.json ? renderJson(data) : draw(data);
        process.stdout.write(`\x1b[H\x1b[2J${output}`);
      } catch (error) {
        process.stdout.write(`\x1b[H\x1b[2J${error.message}\n`);
      } finally {
        busy = false;
      }
    };

    await refresh();
    const timer = setInterval(refresh, options.interval * 1000);
    process.on('SIGWINCH', refresh);
    const stop = () => {
      clearInterval(timer);
      process.stdout.write('\x1b[?25h\x1b[?1049l');
      process.exit(0);
    };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
    return;
  }

  const data = withRates(await collectAll());
  process.stdout.write(options.json ? renderJson(data) : draw(data));
}

await main();
