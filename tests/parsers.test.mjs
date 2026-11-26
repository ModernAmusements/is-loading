import test from 'node:test';
import assert from 'node:assert/strict';

import {
  parseUSB,
  parseIORegUSB,
  parseThunderbolt,
  parseBluetooth,
  parseAudio,
  parseBattery,
  parseExternalDisks,
  parseMountTypes,
  parseDf,
} from '../lib/collect.mjs';

test('parseUSB walks buses and flags powered devices as loading', () => {
  const result = parseUSB({
    SPUSBDataType: [
      {
        _name: 'USB 3.1 Bus',
        _items: [
          {
            _name: 'USB 3.1 Hub',
            manufacturer: 'Apple Inc.',
            current: '0 mA',
            _items: [
              { _name: 'SanDisk Extreme', vendor_id: '0x0781', current: '896 mA', speed: 'Up to 5 Gb/s' },
            ],
          },
          { _name: 'Keyboard', current: '0 mA' },
        ],
      },
    ],
  });

  assert.deepEqual(result.buses, ['USB 3.1 Bus']);
  assert.equal(result.devices.length, 3);
  const disk = result.devices.find((device) => device.name === 'SanDisk Extreme');
  assert.equal(disk.loading, true);
  assert.equal(disk.current, 896);
  assert.equal(disk.bus, 'USB 3.1 Bus');
  assert.equal(result.devices.find((device) => device.name === 'Keyboard').loading, false);
});

test('parseIORegUSB catches HID-only devices that system_profiler misses', () => {
  const devices = parseIORegUSB(`+-o WH-1000XM3@00100000  <class IOUSBHostDevice, registered, matched, active, busy 0 (39 ms), retain 26>
  | {
  |   "sessionID" = 27704604494
  |   "idProduct" = 3283
  |   "UsbPowerSinkAllocation" = 500
  |   "USB Product Name" = "WH-1000XM3"
  |   "USB Vendor Name" = "SONY"
  |   "idVendor" = 1356
  |   "Device Speed" = 1
  | }
  | 
  | +-o AppleUSBHostCompositeDevice  <class AppleUSBHostCompositeDevice, !registered, active>
      |   "bInterfaceClass" = 3
`);
  assert.equal(devices.length, 1);
  assert.equal(devices[0].name, 'WH-1000XM3');
  assert.equal(devices[0].current, 500);
  assert.equal(devices[0].loading, true);
  assert.deepEqual(devices[0].interfaces, ['HID']);
});

test('parseThunderbolt ignores empty receptacles', () => {
  const result = parseThunderbolt({
    SPThunderboltDataType: [
      {
        _name: 'thunderboltusb4_bus_1',
        receptacle_1_tag: { device_name_key: 'Dock', current_speed_key: 'Up to 40 Gb/s' },
        receptacle_2_tag: { receptacle_status_key: 'receptacle_no_devices_connected' },
      },
    ],
  });

  assert.equal(result.length, 1);
  assert.equal(result[0].name, 'Dock');
  assert.equal(result[0].loading, true);
});

test('parseBluetooth distinguishes connected headphones from paired-only ones', () => {
  const result = parseBluetooth({
    SPBluetoothDataType: [{
      device_connected: [{
        'Sony Headphones': {
          device_minorType: 'Headset',
          device_address: 'CC:98:8B:C1:7D:89',
          device_batteryLevel: '80%',
        },
      }],
      device_not_connected: [{
        'NC HeadPhones ST Bose': { device_minorType: 'Headphones', device_address: '28:11:A5:72:1E:45' },
      }],
    }],
  });

  assert.equal(result.length, 2);
  assert.equal(result[0].name, 'Sony Headphones');
  assert.equal(result[0].connected, true);
  assert.equal(result[0].loading, true);
  assert.equal(result[0].battery, '80%');
  assert.equal(result[1].name, 'NC HeadPhones ST Bose');
  assert.equal(result[1].loading, false);
});

test('parseAudio flags an active non-builtin device as loading', () => {
  const result = parseAudio({
    SPAudioDataType: [{ _items: [
      { _name: 'MacBook Pro-Lautsprecher', coreaudio_device_transport: 'coreaudio_device_type_builtin', coreaudio_default_audio_output_device: 'spaudio_yes' },
      { _name: 'Sony Headphones', coreaudio_device_transport: 'coreaudio_device_type_bluetooth', coreaudio_default_audio_output_device: 'spaudio_yes' },
    ] }],
  });

  assert.equal(result.length, 2);
  assert.equal(result[0].loading, false);
  assert.equal(result[1].loading, true);
  assert.equal(result[1].transport, 'bluetooth');
});

test('parseBattery reads charging, discharging and AC-only states', () => {
  const charging = parseBattery("Now drawing from 'AC Power'\n -InternalBattery-0 (id=1)\t82%; charging; 1:26 remaining present: true");
  assert.equal(charging.loading, true);
  assert.equal(charging.percent, 82);
  assert.equal(charging.remaining, '1:26');

  const discharging = parseBattery("Now drawing from 'Battery Power'\n -InternalBattery-0 (id=1)\t40%; discharging; 4:10 remaining present: true");
  assert.equal(discharging.loading, false);

  const desktop = parseBattery("Now drawing from 'AC Power'\n");
  assert.equal(desktop.hasBattery, false);
  assert.equal(desktop.loading, true);
});

test('parseExternalDisks finds external and removable disks only', () => {
  const ids = parseExternalDisks([
    '/dev/disk0 (internal, physical):',
    '/dev/disk4 (external, physical):',
    '/dev/disk5 (removable, physical):',
  ].join('\n'));
  assert.deepEqual([...ids], ['disk4', 'disk5']);
});

test('parseMountTypes and parseDf handle spaces in volume names', () => {
  const types = parseMountTypes('/dev/disk4s2 on /Volumes/My Drive (exfat, local, nodev)');
  assert.equal(types.get('/Volumes/My Drive'), 'exfat');

  const rows = parseDf('Filesystem 1024-blocks Used Available Capacity Mounted on\n/dev/disk4s2 500000000 100000000 400000000 20% /Volumes/My Drive');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].mount, '/Volumes/My Drive');
  assert.equal(rows[0].capacity, 20);
});
