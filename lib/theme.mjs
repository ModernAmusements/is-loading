/**
 * is-loading design tokens.
 *
 * Bootstrapped from the MA_WEBSITE design system:
 * Neo Grotesque-style mono, hairline rules, uppercase micro labels,
 * and brand orange (#ff6600) as the only accent colour.
 */

const RESET = '\x1b[0m';
const BOLD = '\x1b[1m';
const DIM = '\x1b[2m';
const ORANGE = '\x1b[38;2;255;102;0m';
const GREEN = '\x1b[38;2;122;220;170m';
const RED = '\x1b[38;2;255;106;106m';
const YELLOW = '\x1b[38;2;255;190;80m';

const ANSI = /\x1b\[[0-9;]*m/g;

export function visibleLength(value) {
  return String(value).replace(ANSI, '').length;
}

export function pad(value, length) {
  const text = String(value);
  return text + ' '.repeat(Math.max(0, length - visibleLength(text)));
}

/** @returns {{ orange: Function, dim: Function, bold: Function, good: Function, warn: Function, bad: Function, bar: Function, rule: Function }} */
export function createTheme({ color = true } = {}) {
  const enabled = color && !process.env.NO_COLOR;
  const paint = (code) => (value) => (enabled ? `${code}${value}${RESET}` : String(value));

  const orange = paint(ORANGE);
  const dim = paint(DIM);
  const bold = paint(BOLD);
  const good = paint(GREEN);
  const warn = paint(YELLOW);
  const bad = paint(RED);

  function bar(percent, width = 14) {
    const value = Math.max(0, Math.min(100, Number(percent) || 0));
    const filled = Math.round((value / 100) * width);
    const full = '■'.repeat(filled);
    const empty = '·'.repeat(width - filled);
    return `${orange(full)}${dim(empty)}`;
  }

  function rule(width = 58, char = '─') {
    return dim(char.repeat(width));
  }

  return { orange, dim, bold, good, warn, bad, bar, rule, enabled };
}

export const MARK = {
  on: '●',
  off: '○',
  warn: '▲',
};
