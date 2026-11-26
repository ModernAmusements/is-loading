/**
 * Data collectors. Everything is read-only and uses tools shipped with macOS:
 * system_profiler, diskutil, df, mount, pmset, networksetup, ipconfig, route.
 *
 * Pure parsers are exported so they can be unit-tested without a Mac.
 */

import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

async function cmd(file, args = [], timeout = 5000) {
  try {
    const { stdout } = await execFileAsync(file, args, {
      timeout,
      maxBuffer: 32 * 1024 * 1024,
      env: { ...process.env, LC_ALL: 'C' },
    });
    return (stdout ?? '').trim();
  } catch {
    return '';
  }
}

export function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function parseMilliamps(value) {
  const match = String(value ?? '').match(/([\d.]+)\s*mA/i);
  return match ? Number(match[1]) : 0;
}

function parsePercent(value) {
  const match = String(value ?? '').match(/(\d+)%/);
  return match ? Number(match[1]) : null;
}

/* ------------------------------------------------------------------ USB */

export function parseUSB(json) {
  const buses = [];
  const devices = [];

  function walk(items, currentBus) {
    if (!Array.isArray(items)) return;
    for (const item of items) {
      if (!item || typeof item !== 'object') continue;
      const name = item._name ?? 'Unknown device';
      const isBus = /\bbus\b|controller/i.test(name) && Array.isArray(item._items);
      const bus = isBus ? name : currentBus;

      if (isBus) {
        buses.push(name);
      } else {
        const current = parseMilliamps(item.current);
        devices.push({
          kind: 'usb',
          name,
          bus,
          vendor: item.manufacturer ?? null,
          vendorId: item.vendor_id ?? null,
          productId: item.product_id ?? null,
          serial: item.serial_number ?? null,
          speed: item.speed ?? null,
          current,
          loading: current > 0 || Boolean(item.media),
        });
      }
      walk(item._items, bus);
    }
  }

  const roots = json?.SPUSBDataType;
  if (Array.isArray(roots)) walk(roots, null);
  else if (roots && typeof roots === 'object') {
    for (const value of Object.values(roots)) walk(value, null);
  }

  return { buses, devices };
}

const SPEED_NAMES = {
  0: 'Low speed',
  1: 'Full speed',
  2: 'High speed',
  3: 'SuperSpeed',
  4: 'SuperSpeed+',
};

const INTERFACE_NAMES = { 1: 'AUDIO', 2: 'COMM', 3: 'HID', 8: 'STORAGE' };

/**
 * Some HID-only devices (e.g. Sony WH-1000XM3 in wired mode) are missing from
 * system_profiler but still appear in the IORegistry with a power allocation.
 */
export function parseIORegUSB(text) {
  const devices = [];
  for (const chunk of String(text).split(/^\+-o /m).slice(1)) {
    const header = chunk.split('\n')[0] ?? '';
    if (!/\bIOUSBHostDevice\b/.test(header)) continue;

    const name = chunk.match(/"USB Product Name" = "([^"]+)"/)?.[1]
      ?? chunk.match(/"kUSBProductString" = "([^"]+)"/)?.[1]
      ?? header.split('@')[0];
    const vendorId = chunk.match(/"idVendor" = (\d+)/)?.[1] ?? null;
    const productId = chunk.match(/"idProduct" = (\d+)/)?.[1] ?? null;
    const current = Number(chunk.match(/"UsbPowerSinkAllocation" = (\d+)/)?.[1] ?? 0);
    const session = chunk.match(/"sessionID" = (\d+)/)?.[1] ?? null;
    const speedKey = chunk.match(/"(?:USBSpeed|Device Speed)" = (\d+)/)?.[1];
    const interfaces = [...chunk.matchAll(/"bInterfaceClass" = (\d+)/g)].map((match) => Number(match[1]));
    const interfaceNames = [...new Set(interfaces.map((value) => INTERFACE_NAMES[value] ?? `CLASS ${value}`))];

    devices.push({
      kind: 'usb',
      name,
      bus: null,
      source: 'ioreg',
      vendor: chunk.match(/"USB Vendor Name" = "([^"]+)"/)?.[1] ?? null,
      vendorId,
      productId,
      serial: null,
      speed: speedKey ? SPEED_NAMES[speedKey] ?? `USB ${speedKey}` : null,
      current,
      interfaces: interfaceNames,
      loading: /\bactive\b/.test(header) && (current > 0 || interfaces.length > 0 || Boolean(session)),
    });
  }
  return devices;
}

function numericId(value) {
  if (value === null || value === undefined) return null;
  const text = String(value);
  const number = /^0x/i.test(text) ? Number.parseInt(text.slice(2), 16) : Number(text);
  return Number.isFinite(number) ? number : null;
}

function sameDevice(a, b) {
  const vendorA = numericId(a.vendorId);
  const vendorB = numericId(b.vendorId);
  const productA = numericId(a.productId);
  const productB = numericId(b.productId);
  if (vendorA !== null && vendorB !== null && productA !== null && productB !== null) {
    return vendorA === vendorB && productA === productB;
  }
  return a.name === b.name;
}

export async function collectUSB() {
  const [jsonText, ioregText] = await Promise.all([
    cmd('system_profiler', ['SPUSBDataType', '-json'], 9000),
    cmd('ioreg', ['-r', '-c', 'IOUSBHostDevice', '-l', '-w0'], 9000),
  ]);

  const base = parseUSB(parseJson(jsonText));
  const extra = parseIORegUSB(ioregText).filter(
    (device) => !base.devices.some((known) => sameDevice(known, device)),
  );

  return {
    buses: [...new Set([...base.buses, ...extra.map((device) => device.bus)])].filter(Boolean),
    devices: [...base.devices, ...extra],
  };
}

/* ---------------------------------------------------------- Thunderbolt */

export function parseThunderbolt(json) {
  const found = [];
  const roots = json?.SPThunderboltDataType;

  function inspect(node, bus) {
    if (!node || typeof node !== 'object') return;
    const nodeBus = node._name ?? bus ?? null;

    for (const [key, value] of Object.entries(node)) {
      if (/receptacle.*tag/i.test(key) && value && typeof value === 'object') {
        const status = value.receptacle_status_key ?? '';
        if (/no[\s_]devices|empty|nothing/i.test(String(status))) continue;
        found.push({
          kind: 'thunderbolt',
          name: value.device_name_key ?? key.replace(/_/g, ' '),
          bus: nodeBus,
          vendor: value.vendor_name_key ?? null,
          speed: value.current_speed_key ?? null,
          status: status || 'connected',
          loading: true,
        });
      } else if (Array.isArray(value) && !key.startsWith('_')) {
        for (const child of value) inspect(child, nodeBus);
      }
    }
  }

  if (Array.isArray(roots)) for (const node of roots) inspect(node, null);
  else if (roots && typeof roots === 'object') inspect(roots, null);

  return found;
}

export async function collectThunderbolt() {
  const json = parseJson(await cmd('system_profiler', ['SPThunderboltDataType', '-json'], 9000));
  return parseThunderbolt(json);
}

/* ------------------------------------------------------------ Bluetooth */

function normalizeBluetoothEntry(entry, connected) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;

  const flat = Object.keys(entry).some((key) => key.startsWith('device_'));
  const name = flat ? (entry._name ?? entry.device_name ?? 'Unknown device') : Object.keys(entry)[0];
  const data = flat ? entry : entry[name];
  if (!data || typeof data !== 'object') return null;

  const battery = data.device_batteryLevelMain ?? data.device_batteryLevel ?? null;
  return {
    kind: 'bluetooth',
    name,
    connected,
    loading: connected,
    type: data.device_minorType ?? null,
    address: data.device_address ?? null,
    vendorId: data.device_vendorID ?? null,
    productId: data.device_productID ?? null,
    firmware: data.device_firmwareVersion ?? null,
    battery,
  };
}

export function parseBluetooth(json) {
  const roots = json?.SPBluetoothDataType;
  const found = [];

  for (const root of Array.isArray(roots) ? roots : []) {
    for (const [section, entries] of Object.entries(root ?? {})) {
      const connected = /^device_connected$/i.test(section);
      if (!/^device_(connected|not_connected|paired)$/i.test(section) || !Array.isArray(entries)) continue;
      for (const entry of entries) {
        const device = normalizeBluetoothEntry(entry, connected);
        if (device) found.push(device);
      }
    }
  }
  return found;
}

export async function collectBluetooth() {
  const json = parseJson(await cmd('system_profiler', ['SPBluetoothDataType', '-json'], 9000));
  return parseBluetooth(json);
}

/* ---------------------------------------------------------------- Audio */

export function parseAudio(json) {
  const found = [];

  function walk(items) {
    if (!Array.isArray(items)) return;
    for (const item of items) {
      if (!item || typeof item !== 'object') continue;
      if (item._name && item.coreaudio_device_transport) {
        const transport = String(item.coreaudio_device_transport)
          .replace(/^coreaudio_device_type_/, '');
        const isDefaultInput = item.coreaudio_default_audio_input_device === 'spaudio_yes';
        const isDefaultOutput = item.coreaudio_default_audio_output_device === 'spaudio_yes';
        found.push({
          kind: 'audio',
          name: item._name,
          transport,
          manufacturer: item.coreaudio_device_manufacturer ?? null,
          isDefaultInput,
          isDefaultOutput,
          isSystemDefault: Boolean(item._properties) || item.coreaudio_default_audio_system_device === 'spaudio_yes',
          loading: (isDefaultInput || isDefaultOutput) && !/builtin|virtual/.test(transport),
        });
      }
      walk(item._items);
    }
  }

  const roots = json?.SPAudioDataType;
  if (Array.isArray(roots)) for (const root of roots) walk(root._items ?? [root]);
  else if (roots && typeof roots === 'object') walk(roots._items);
  return found;
}

export async function collectAudio() {
  const json = parseJson(await cmd('system_profiler', ['SPAudioDataType', '-json'], 9000));
  return parseAudio(json);
}

/* -------------------------------------------------------------- Volumes */

export function parseExternalDisks(listText) {
  const ids = new Set();
  for (const line of String(listText).split('\n')) {
    const match = line.match(/^\/dev\/(disk\d+)/);
    if (match && /\((external|removable)/i.test(line)) ids.add(match[1]);
  }
  return ids;
}

export function parseMountTypes(mountText) {
  const types = new Map();
  for (const line of String(mountText).split('\n')) {
    const match = line.match(/^(.+?)\s+on\s+(.+?)\s+\(([^,)]+)/);
    if (match) types.set(match[2], match[3]);
  }
  return types;
}

export function parseDf(text) {
  const rows = [];
  for (const line of String(text).split('\n').slice(1)) {
    const cells = line.trim().split(/\s+/);
    if (cells.length < 6) continue;
    const [fs, blocks, used, available, capacity, ...rest] = cells;
    const mount = rest.join(' ');
    rows.push({
      fs,
      totalGB: Number(blocks) / 1024 / 1024,
      usedGB: Number(used) / 1024 / 1024,
      availableGB: Number(available) / 1024 / 1024,
      capacity: parsePercent(capacity) ?? 0,
      mount,
    });
  }
  return rows;
}

export async function collectVolumes() {
  const [listText, dfText, mountText] = await Promise.all([
    cmd('diskutil', ['list']),
    cmd('df', ['-k']),
    cmd('mount'),
  ]);

  const external = parseExternalDisks(listText);
  const types = parseMountTypes(mountText);

  return parseDf(dfText)
    .filter((row) => {
      const match = row.fs.match(/^\/dev\/(disk\d+)/);
      const onExternalDisk = match && [...external].some(
        (disk) => match[1] === disk || match[1].startsWith(`${disk}s`),
      );
      return onExternalDisk || row.mount.startsWith('/Volumes/');
    })
    .map((row) => ({
      kind: 'volume',
      name: row.mount.replace('/Volumes/', '') || row.mount,
      mount: row.mount,
      fs: types.get(row.mount) ?? 'unknown',
      totalGB: row.totalGB,
      usedGB: row.usedGB,
      availableGB: row.availableGB,
      capacity: row.capacity,
      loading: true,
    }));
}

/* ---------------------------------------------------------------- Power */

export function parseBattery(text) {
  const raw = String(text);
  const source = raw.match(/Now drawing from '([^']+)'/i)?.[1] ?? 'Unknown';
  const line = raw.split('\n').find((entry) => /InternalBattery/i.test(entry));
  const hasBattery = Boolean(line);

  const percent = line ? parsePercent(line) : null;
  const state = line?.match(/\b(charging|discharging|charged|full)\b/i)?.[1]?.toLowerCase() ?? null;
  const remaining = line?.match(/(\d+:\d+)/)?.[1] ?? null;
  const onAC = /AC/i.test(source);
  const charging = /^(charging|charged|full)$/i.test(state ?? '');

  return {
    source,
    hasBattery,
    percent,
    state,
    remaining,
    loading: hasBattery ? charging || onAC : onAC,
  };
}

export async function collectPower() {
  return parseBattery(await cmd('pmset', ['-g', 'batt']));
}

export function parsePowerHealth(json) {
  const entries = Array.isArray(json?.SPPowerDataType) ? json.SPPowerDataType : [];
  const battery = entries.find((entry) => entry?._name === 'spbattery_information') ?? {};
  const health = battery.sppower_battery_health_info ?? {};
  const power = entries.find((entry) => entry?._name === 'sppower_information') ?? {};
  const ac = power['AC Power'] ?? {};

  return {
    cycleCount: health.sppower_battery_cycle_count ?? null,
    condition: health.sppower_battery_health ?? null,
    maxCapacity: health.sppower_battery_health_maximum_capacity ?? null,
    lowPowerMode: /^(yes|true)$/i.test(String(ac.LowPowerMode ?? '')),
  };
}

export async function collectPowerHealth() {
  const json = parseJson(await cmd('system_profiler', ['SPPowerDataType', '-json'], 9000));
  return parsePowerHealth(json);
}

export function parseVmStat(text) {
  const pages = {};
  for (const line of String(text).split('\n')) {
    const match = line.match(/^(.+?):\s+(\d+)/);
    if (match) pages[match[1].trim().toLowerCase()] = Number(match[2]);
  }
  const gb = (value) => (value ?? 0) * 16384 / 1024 / 1024 / 1024;
  return {
    wiredGB: gb(pages['pages wired down']),
    compressedGB: gb(pages['pages occupied by compressor']),
    activeGB: gb(pages['pages active']),
    inactiveGB: gb(pages['pages inactive']),
  };
}

export function parseSwap(text) {
  const used = String(text).match(/used\s*=\s*([\d.]+)M/)?.[1];
  return used ? Number(used) : 0;
}

export function parseNetstat(text, iface) {
  const line = String(text).split('\n').find((entry) => {
    const cells = entry.trim().split(/\s+/);
    return cells[0] === iface && /<Link#/.test(cells[2] ?? '');
  });
  if (!line) return null;
  const cells = line.trim().split(/\s+/);
  return { rx: Number(cells[6] ?? 0), tx: Number(cells[9] ?? 0) };
}

/* ------------------------------------------------------------- Overview */

async function cpuUsage() {
  const sample = () => os.cpus().map((cpu) => ({ ...cpu.times }));
  const before = sample();
  await new Promise((resolve) => setTimeout(resolve, 200));
  const after = sample();

  let idle = 0;
  let total = 0;
  for (let i = 0; i < before.length; i += 1) {
    const delta = (key) => Math.max(0, (after[i]?.[key] ?? 0) - (before[i]?.[key] ?? 0));
    const busy = delta('user') + delta('nice') + delta('sys');
    idle += delta('idle');
    total += busy + delta('idle');
  }
  return total > 0 ? Math.round((busyPercent(idle, total))) : 0;
}

function busyPercent(idle, total) {
  return (1 - idle / total) * 100;
}

async function collectNetwork() {
  const routeText = await cmd('route', ['-n', 'get', 'default']);
  const iface = routeText.match(/^\s*interface:\s*(\S+)/m)?.[1] ?? null;
  if (!iface) return { interface: null, port: null, ip: null, ssid: null };

  const portsText = await cmd('networksetup', ['-listallhardwareports']);
  let port = null;
  for (const block of String(portsText).split(/Hardware Port:\s*/).slice(1)) {
    const name = block.split('\n')[0]?.trim();
    const device = block.match(/Device:\s*(\S+)/)?.[1];
    if (device === iface) {
      port = name;
      break;
    }
  }

  const [ip, wifiText, netstatText] = await Promise.all([
    cmd('ipconfig', ['getifaddr', iface]),
    /wi-?fi/i.test(port ?? '') ? cmd('networksetup', ['-getairportnetwork', iface]) : Promise.resolve(''),
    cmd('netstat', ['-ib']),
  ]);

  return {
    interface: iface,
    port,
    ip: ip || null,
    ssid: wifiText.match(/Current Wi-Fi Network:\s*(.+)/)?.[1]?.trim() ?? null,
    counters: parseNetstat(netstatText, iface),
  };
}

function formatUptime(seconds) {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return [days && `${days}d`, hours && `${hours}h`, `${minutes}m`].filter(Boolean).join(' ');
}

async function collectSoftwareVersion() {
  const json = parseJson(await cmd('sw_vers', ['-json']));
  if (json) return json;

  // macOS 26 no longer supports `sw_vers -json` — fall back to plain output.
  const text = await cmd('sw_vers');
  return {
    productName: text.match(/^ProductName:\s*(.+)/m)?.[1]?.trim(),
    productVersion: text.match(/^ProductVersion:\s*(.+)/m)?.[1]?.trim(),
    buildVersion: text.match(/^BuildVersion:\s*(.+)/m)?.[1]?.trim(),
  };
}

export async function collectOverview() {
  const [sw, hwText, network, cpu, diskRows, vmText, swapText, psText] = await Promise.all([
    collectSoftwareVersion(),
    cmd('system_profiler', ['SPHardwareDataType', '-json'], 9000),
    collectNetwork(),
    cpuUsage(),
    cmd('df', ['-k', '/']).then((text) => parseDf(text)),
    cmd('vm_stat'),
    cmd('sysctl', ['vm.swapusage']),
    cmd('ps', ['-A', '-o', 'pid=']),
  ]);

  const hw = parseJson(hwText)?.SPHardwareDataType?.[0] ?? {};
  const disk = diskRows.find((row) => row.mount === '/') ?? diskRows.at(-1);

  return {
    name: hw.machine_name ?? os.hostname(),
    model: hw.machine_model ?? null,
    chip: hw.chip_type ?? hw.cpu_type ?? 'Unknown chip',
    memoryLabel: hw.physical_memory ?? null,
    osVersion: sw.productVersion ?? null,
    build: sw.buildVersion ?? null,
    cpu,
    cpuModel: os.cpus()[0]?.model ?? null,
    load: os.loadavg().map((value) => Number(value.toFixed(2))),
    memory: {
      totalGB: os.totalmem() / 1024 / 1024 / 1024,
      freeGB: os.freemem() / 1024 / 1024 / 1024,
      ...parseVmStat(vmText),
      swapMB: parseSwap(swapText),
    },
    disk: disk
      ? { capacity: disk.capacity, usedGB: disk.usedGB, totalGB: disk.totalGB }
      : null,
    network,
    processes: psText.split('\n').filter(Boolean).length,
    uptime: formatUptime(os.uptime()),
  };
}

/* ----------------------------------------------------------------- Main */

export async function collectAll() {
  const [usb, thunderbolt, bluetooth, audio, volumes, power, powerHealth, overview] = await Promise.all([
    collectUSB(),
    collectThunderbolt(),
    collectBluetooth(),
    collectAudio(),
    collectVolumes(),
    collectPower(),
    collectPowerHealth(),
    collectOverview(),
  ]);

  const devices = [...usb.devices, ...thunderbolt, ...bluetooth.filter((device) => device.connected)];
  return {
    generatedAt: new Date().toISOString(),
    platform: process.platform,
    overview,
    devices,
    usbBuses: usb.buses,
    bluetooth,
    audio,
    volumes,
    power,
    powerHealth,
    summary: {
      devices: devices.length,
      loadingDevices: devices.filter((device) => device.loading).length,
      pairedBluetooth: bluetooth.length,
      bluetoothConnected: bluetooth.filter((device) => device.connected).length,
      volumes: volumes.length,
      powerLoading: power.loading,
    },
  };
}
