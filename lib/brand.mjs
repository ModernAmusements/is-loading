/**
 * MA brand mark.
 *
 * Rasterised from assets/ma-logo.svg (the exact SVG supplied for the brand)
 * into half-block terminal art. Assets remain in the repo for reference.
 */

export const MA_MARK = [
  '                ▄▄███████     ▄▄███████▄',
  '            ▄▄██████████▀ ▄▄██████████▀▀',
  '        ▄▄██████████▀▀▄▄██████████▀▀',
  '    ▄▄██████████▀▀▄▄██████████▀█▄▄▄▄▄▄▄',
  ' ▄██████████▀▀ ▄██████████▀▀   █████████',
  ' ███████▀▀     ███████▀▀       ████████▀',
];

export const MARK_WIDTH = Math.max(...MA_MARK.map((line) => line.length));
export const BRAND_NAME = 'MODERN AMUSEMENT';
