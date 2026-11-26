/** btop-style live dashboard: full-width panels that scale with the terminal. */

import { createTheme, visibleLength } from './theme.mjs';
import { MA_MARK, MARK_WIDTH, BRAND_NAME } from './brand.mjs';

function fit(value, width) {
  const text = String(value ?? '');
  if (visibleLength(text) <= width) return text;

  const ansi = /\x1b\[[0-9;]*m/g;
  let output = '';
  let visible = 0;
  let index = 0;
  const limit = Math.max(0, width - 1);
  while (index < text.length && visible < limit) {
    ansi.lastIndex = 0;
    const match = ansi.exec(text.slice(index));
    if (match && match.index === 0) {
      output += match[0];
      index += match[0].length;
      continue;
    }
    output += text[index];
    visible += 1;
    index += 1;
  }
  if (ansi.test(text)) output += '\x1b[0m';
  return `${output}…`;
}

function fill(value, width) {
  const text = fit(value, width);
  return text + ' '.repeat(Math.max(0, width - visibleLength(text)));
}

function panel(title, lines, width, t) {
  const inner = width - 2;
  const head = title ? `╭─ ${title} ` : '╭─';
  const out = [t.dim(`${head}${'─'.repeat(Math.max(0, width - visibleLength(head) - 1))}╮`)];
  for (const line of lines) out.push(`${t.dim('│')}${fill(line, inner)}${t.dim('│')}`);
  out.push(t.dim(`╰${'─'.repeat(inner)}╯`));
  return out;
}

function meter(label, percent, value, meta, width, t) {
  const barWidth = Math.max(6, Math.min(14, width - 36));
  const safe = Math.max(0, Math.min(100, Number(percent) || 0));
  return `${t.dim(fill(label, 7))} ${t.bar(safe, barWidth)} ${t.orange(fill(`${safe}%`, 4))}  ${t.dim(fill(meta ?? '', Math.max(0, width - barWidth - 21)))}`;
}

function rate(bytesPerSecond) {
  if (!Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) return '0 B/s';
  const units = ['B/s', 'KB/s', 'MB/s', 'GB/s'];
  let value = bytesPerSecond;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unit]}`;
}

function padTo(value, width) {
  return value + ' '.repeat(Math.max(0, width - visibleLength(value)));
}

export function render(data, { color = true, width = 100, height = 34, live = true } = {}) {
  const t = createTheme({ color });
  const W = Math.max(64, Math.min(220, width));
  const stacked = W < 80;
  const leftW = stacked ? W : Math.floor((W - 3) * 0.56);
  const rightW = stacked ? W : W - 3 - leftW;

  const summary = data.summary ?? {};
  const power = data.power ?? {};
  const health = data.powerHealth ?? {};
  const overview = data.overview ?? {};
  const system = overview.system ?? overview;
  const clock = new Date(data.generatedAt).toLocaleTimeString();

  const metaLine = [
    overview.name,
    overview.osVersion && `macOS ${overview.osVersion}`,
    overview.chip,
    overview.memoryLabel,
  ].filter(Boolean).join(' · ').toUpperCase();

  const titleWidth = Math.max(0, W - 2 - MARK_WIDTH - 2);
  const titleLines = [
    `${t.orange('◆')} ${t.bold('IS LOADING')}  ${t.dim(BRAND_NAME)}`,
    t.dim(fit(metaLine, titleWidth)),
    `${t.dim('DEVICES')} ${t.orange(String(summary.devices ?? 0).padStart(2, '0'))}`
      + `  ${t.dim('LOADING')} ${t.orange(String(summary.loadingDevices ?? 0).padStart(2, '0'))}`
      + `  ${t.dim('BT')} ${t.orange(`${String(summary.bluetoothConnected ?? 0).padStart(2, '0')}/${String(summary.pairedBluetooth ?? 0).padStart(2, '0')}`)}`
      + `  ${t.dim('VOL')} ${t.orange(String(summary.volumes ?? 0).padStart(2, '0'))}`,
    t.dim(`${clock}  ·  ${live ? 'LIVE  ·  CTRL-C TO QUIT' : 'SNAPSHOT'}`),
  ].map((line) => fit(line, titleWidth));

  const headerLines = [];
  for (let row = 0; row < MA_MARK.length; row += 1) {
    const logo = t.orange(MA_MARK[row] ?? '');
    headerLines.push(`${padTo(logo, MARK_WIDTH + 2)}${titleLines[row] ?? ''}`);
  }

  /* ----------------------------------------------------------- devices */
  const deviceLines = [];
  const devices = [...(data.devices ?? [])].sort((a, b) => Number(b.loading) - Number(a.loading));
  const deviceInner = leftW - 2;
  const nameW = Math.max(12, Math.min(22, deviceInner - 26));
  const detailW = Math.max(10, deviceInner - nameW - 16);

  if (!devices.length) {
    deviceLines.push(t.dim('No USB, Thunderbolt or connected Bluetooth devices.'));
  } else {
    for (const device of devices) {
      const details = [
        device.speed,
        device.current && `${device.current} mA`,
        device.connected && 'CONNECTED',
        device.type,
      ].filter(Boolean).join(' · ');
      const badge = device.loading ? t.orange('[ LOADED ]') : t.dim('[ IDLE ]');
      deviceLines.push(
        `${device.loading ? t.orange('●') : t.dim('○')}  ${t.bold(fill(device.name, nameW))}`
        + ` ${t.dim(fill(details, detailW))}  ${badge}`,
      );
      const sub = [
        device.vendor,
        device.vendorId && `VID ${String(device.vendorId).replace(/^0x/, '')}`,
        device.productId && `PID ${String(device.productId).replace(/^0x/, '')}`,
        device.serial && `S/N ${device.serial}`,
        device.interfaces?.length && `IF ${device.interfaces.join('/')}`,
        device.bus && `on ${device.bus}`,
        device.source === 'ioreg' && 'via ioreg',
      ].filter(Boolean).join(' · ');
      if (sub) deviceLines.push(`   ${t.dim(fit(sub, deviceInner - 3))}`);
    }
  }

  /* --------------------------------------------------------- bluetooth */
  const btLines = [];
  const paired = [...(data.bluetooth ?? [])].sort((a, b) => {
    if (a.connected !== b.connected) return Number(b.connected) - Number(a.connected);
    const headset = (device) => (/head|earbud|airpod/i.test(`${device.type ?? ''} ${device.name}`) ? 0 : 1);
    return headset(a) - headset(b);
  });
  if (!paired.length) {
    btLines.push(t.dim('No paired Bluetooth devices.'));
  } else {
    for (const device of paired) {
      const meta = device.connected
        ? `CONNECTED${device.battery ? ` ${device.battery}` : ''}`
        : 'NOT CONNECTED';
      btLines.push(
        `${device.connected ? t.orange('●') : t.dim('○')}  ${fill(device.name, nameW)}`
        + ` ${t.dim(fill(meta, detailW))}  ${device.connected ? t.orange('LOADED') : t.dim('IDLE')}`,
      );
    }
  }

  /* ----------------------------------------------------------- volumes */
  const volumeLines = [];
  const volumes = data.volumes ?? [];
  if (!volumes.length) {
    volumeLines.push(t.dim('No external volumes mounted.'));
  } else {
    for (const volume of volumes) {
      const sizeMeta = `${volume.usedGB.toFixed(0)}/${volume.totalGB.toFixed(0)} GB ${volume.fs.toUpperCase()}`;
      volumeLines.push(
        `${t.orange('●')}  ${fill(volume.name, nameW)}`
        + ` ${t.bar(volume.capacity, 10)} ${t.orange(fill(`${volume.capacity}%`, 4))}`
        + ` ${t.dim(fit(sizeMeta, Math.max(8, deviceInner - nameW - 21)))}`,
      );
    }
  }

  /* ------------------------------------------------------------ system */
  const memory = system.memory ?? {};
  const disk = system.disk ?? {};
  const network = system.network ?? {};
  const networkRate = data.networkRate ?? {};
  const memPct = memory.totalGB ? Math.round((1 - memory.freeGB / memory.totalGB) * 100) : 0;
  const systemInner = rightW - 2;
  const metaW = Math.max(12, systemInner - 34);
  const systemLines = [
    meter('CPU', system.cpu ?? 0, null, `load ${(system.load ?? []).join('/')}`, systemInner, t),
    meter('MEM', memPct, null, `${(memory.totalGB - memory.freeGB).toFixed(0)}/${memory.totalGB.toFixed(0)} GB`, systemInner, t),
    meter('DISK', disk.capacity ?? 0, null, `${disk.usedGB?.toFixed?.(0) ?? '--'}/${disk.totalGB?.toFixed?.(0) ?? '--'} GB`, systemInner, t),
    `${t.dim(fill('NET', 7))} ${t.orange('↓')} ${t.orange(fill(rate(networkRate.rx), 9))}`
      + ` ${t.orange('↑')} ${t.orange(fill(rate(networkRate.tx), 9))}`
      + ` ${t.dim(fit(`${network.port ?? 'offline'} ${network.ip ?? ''}`, metaW))}`,
    `${t.dim(fill('PROC', 7))} ${t.orange(String(system.processes ?? '--'))}`
      + `   ${t.dim('UPTIME')} ${t.orange(system.uptime ?? '--')}`,
  ];

  /* ------------------------------------------------------------- power */
  const powerLines = [
    `${power.loading ? t.orange('●') : t.dim('○')}  ${t.orange(fill(power.hasBattery ? `BATTERY ${power.percent ?? '--'}%` : 'AC POWER', 16))}`
      + ` ${t.dim(fill(`${(power.state ?? (power.loading ? 'charging' : 'offline')).toUpperCase()}${power.remaining ? ` · ${power.remaining} LEFT` : ''}`, Math.max(10, systemInner - 20)))}`,
    `${t.dim(fill('SOURCE', 7))} ${t.dim(power.source ?? 'Unknown')}`,
    health.cycleCount != null
      ? `${t.dim(fill('HEALTH', 7))} ${t.dim(`${health.condition ?? '--'} · ${health.cycleCount} cycles · max ${health.maxCapacity ?? '--'}`)}`
      : '',
    `${t.dim(fill('LOW PWR', 7))} ${t.dim(health.lowPowerMode ? 'ON' : 'OFF')}`,
  ].filter(Boolean);

  /* ------------------------------------------------------------- audio */
  const audioLines = (data.audio ?? [])
    .filter((device) => !/virtual/i.test(device.transport ?? ''))
    .map((device) => {
      const flags = [
        device.transport?.toUpperCase(),
        device.isDefaultOutput && 'OUTPUT',
        device.isDefaultInput && 'INPUT',
        device.isSystemDefault && 'SYSTEM',
      ].filter(Boolean).join(' · ');
      return `${device.loading ? t.orange('●') : t.dim('○')}  ${fill(device.name, 26)} ${t.dim(fit(flags, Math.max(8, systemInner - 30)))}`;
    });
  if (!audioLines.length) audioLines.push(t.dim('No audio devices detected.'));

  /* -------------------------------------------------------- extra info */
  const extraLines = [
    `${t.dim(fill('WIRED', 7))} ${t.dim(`USB ${summary.devices ?? 0} · BT ${summary.bluetoothConnected ?? 0}/${summary.pairedBluetooth ?? 0} · VOL ${summary.volumes ?? 0}`)}`,
    `${t.dim(fill('MEM DET', 7))} ${t.dim(`wired ${memory.wiredGB?.toFixed?.(1) ?? '--'} GB · compr ${memory.compressedGB?.toFixed?.(1) ?? '--'} GB · swap ${memory.swapMB ?? 0} MB`)}`,
    `${t.dim(fill('MACHINE', 7))} ${t.dim(fit(`${overview.model ?? '--'} · ${process.version} · ${data.platform}`, Math.max(10, systemInner - 10)))}`,
  ];

  /* ------------------------------------------------------- fit to height */
  const allPanels = [
    { title: 'PLUGGED IN', lines: deviceLines, w: leftW, order: 1 },
    { title: 'BLUETOOTH', lines: btLines, w: leftW, order: 3 },
    { title: 'VOLUMES', lines: volumeLines, w: leftW, order: 5 },
    { title: 'SYSTEM', lines: systemLines, w: rightW, order: 2 },
    { title: 'POWER', lines: powerLines, w: rightW, order: 4 },
    { title: 'AUDIO', lines: audioLines, w: rightW, order: 6 },
    { title: 'DETAILS', lines: extraLines, w: rightW, order: 7 },
  ];

  const available = Math.max(8, height - (MA_MARK.length + 2) - 3);
  function trimColumn(entries) {
    const fixed = entries.length * 2 + (entries.length - 1);
    let budget = Math.max(entries.length, available - fixed);
    for (const entry of [...entries].sort((a, b) => a.order - b.order)) {
      const keep = Math.min(entry.lines.length, Math.max(1, budget));
      entry.lines = entry.lines.slice(0, keep);
      budget -= keep;
    }
  }

  const leftTitles = ['PLUGGED IN', 'BLUETOOTH', 'VOLUMES'];
  const ordered = [...allPanels].sort((a, b) => a.order - b.order);
  if (stacked) {
    let count = ordered.length;
    while (count > 3) {
      const rows = ordered.slice(0, count).reduce((total, entry) => total + entry.lines.length + 2, 0) + count - 1;
      if (rows <= available) break;
      ordered[count - 1].hidden = true;
      count -= 1;
    }
    trimColumn(ordered.filter((entry) => !entry.hidden));
  } else {
    trimColumn(allPanels.filter((entry) => leftTitles.includes(entry.title)));
    trimColumn(allPanels.filter((entry) => !leftTitles.includes(entry.title)));
  }

  const rendered = new Map(allPanels.map((entry) => [entry.title, panel(entry.title, entry.lines, entry.w, t)]));
  const stack = (entries) => entries.flatMap((entry, index) => (
    index === 0 ? rendered.get(entry.title) : ['', ...rendered.get(entry.title)]
  ));
  const visible = (titles) => allPanels.filter((entry) => titles.includes(entry.title) && !entry.hidden);
  const left = stack(visible(leftTitles));
  const right = stack(visible(['SYSTEM', 'POWER', 'AUDIO', 'DETAILS']));

  const out = panel(BRAND_NAME, headerLines, W, t);
  if (stacked) {
    out.push(...left, '');
    out.push(...right);
  } else {
    const rows = Math.max(left.length, right.length);
    for (let i = 0; i < rows; i += 1) {
      out.push(`${padTo(left[i] ?? '', leftW)} ${right[i] ?? ''}`);
    }
  }
  out.push('');
  out.push(t.dim(`╰${'─'.repeat(Math.max(0, W - 2))}╯`));
  out.push(t.dim(fit(`  ${BRAND_NAME}  ·  IS-LOADING  ·  ${live ? 'CTRL-C QUIT  ·  --once FOR SNAPSHOT' : 'RUN npm start FOR LIVE VIEW'}`, W)));

  return `${out.join('\n')}\n`;
}

export function renderJson(data) {
  return `${JSON.stringify(data, null, 2)}\n`;
}
