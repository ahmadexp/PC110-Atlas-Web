// Import user media in memory. Archive paths are labels, never filesystem paths.
const MiB = 1024 * 1024;
export const MAX_ZIP = 64 * MiB;
const MAX_DISK = 32 * MiB;
const decoder = new TextDecoder();
const crcTable = Uint32Array.from({length: 256}, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});
export function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
export function validateFont(bytes) {
  if (bytes.length !== MiB) throw new Error('The Japanese font ROM must be exactly 1 MiB.');
  if (bytes[0] !== 0x55 || bytes[1] !== 0xaa || decoder.decode(bytes.subarray(14, 18)) !== 'FONT') {
    throw new Error('The Japanese font ROM is missing its IBM FONT header.');
  }
}
export function validateDisk(bytes) {
  if (bytes.length < 512 || bytes.length > MAX_DISK || bytes.length % 512) {
    throw new Error('Select a raw disk of whole 512-byte sectors, up to 32 MiB.');
  }
  const header = decoder.decode(bytes.subarray(0, 8));
  const footer = decoder.decode(bytes.subarray(bytes.length - 512, bytes.length - 504));
  if ((bytes[0] === 0x51 && bytes[1] === 0x46 && bytes[2] === 0x49 && bytes[3] === 0xfb) ||
      /^(vhdxfile|KDMV|COWD|conectix)/.test(header) || footer === 'conectix') {
    throw new Error('Convert the disk container to raw IMG before importing it.');
  }
}
function readDirectory(buffer) {
  if (buffer.byteLength > MAX_ZIP) throw new Error('ZIP files can be up to 64 MiB in this browser edition.');
  const bytes = new Uint8Array(buffer), view = new DataView(buffer);
  const requireRange = (offset, length, end = bytes.length) => {
    if (offset < 0 || length < 0 || offset + length > end) throw new Error('The ZIP is truncated or has invalid offsets.');
  };
  let end = -1;
  for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 65557); at--) {
    if (view.getUint32(at, true) === 0x06054b50 && at + 22 + view.getUint16(at + 20, true) === bytes.length) { end = at; break; }
  }
  if (end < 0) throw new Error('Choose a complete ZIP archive, not a renamed disk or split download.');
  const count = view.getUint16(end + 10, true), size = view.getUint32(end + 12, true), start = view.getUint32(end + 16, true);
  if (count === 0xffff || size === 0xffffffff || start === 0xffffffff) throw new Error('ZIP64 is not supported. Use a standard ZIP with a disk up to 32 MiB.');
  if (view.getUint16(end + 4, true) || view.getUint16(end + 6, true) || view.getUint16(end + 8, true) !== count) throw new Error('Split ZIP archives are not supported.');
  if (count > 1024) throw new Error('The ZIP contains more than 1,024 entries.');
  requireRange(start, size, end);
  const entries = [];
  let cursor = start;
  for (let i = 0; i < count; i++) {
    requireRange(cursor, 46, start + size);
    if (view.getUint32(cursor, true) !== 0x02014b50) throw new Error('The ZIP directory is damaged.');
    const nameSize = view.getUint16(cursor + 28, true), extra = view.getUint16(cursor + 30, true), comment = view.getUint16(cursor + 32, true);
    requireRange(cursor + 46, nameSize + extra + comment, start + size);
    const rawName = bytes.slice(cursor + 46, cursor + 46 + nameSize);
    const path = decoder.decode(rawName).replaceAll('\\', '/');
    const parts = path.split('/'), name = parts.at(-1).toLowerCase();
    if (!path || path.length > 1024 || path.startsWith('/') || parts.some(p => p === '..' || /[:\0]/.test(p))) throw new Error('The ZIP contains an unsafe path.');
    const entry = {path, name, rawName, flags: view.getUint16(cursor + 8, true), method: view.getUint16(cursor + 10, true),
      crc: view.getUint32(cursor + 16, true), packed: view.getUint32(cursor + 20, true), size: view.getUint32(cursor + 24, true),
      offset: view.getUint32(cursor + 42, true), mode: view.getUint32(cursor + 38, true) >>> 16};
    if (view.getUint16(cursor + 34, true)) throw new Error('Split ZIP archives are not supported.');
    if ([entry.size, entry.packed, entry.offset].includes(0xffffffff)) throw new Error('ZIP64 entries are not supported by this edition.');
    if (!path.endsWith('/') && !parts.some(p => p.startsWith('.') || p.toLowerCase() === '__macosx')) entries.push(entry);
    cursor += 46 + nameSize + extra + comment;
  }
  if (cursor !== start + size) throw new Error('The ZIP directory length is invalid.');
  return {entries, bytes, view, start, requireRange};
}
async function extract(archive, entry, limit) {
  const {bytes, view, start, requireRange} = archive;
  if (!entry.size || entry.size > limit) throw new Error(`${entry.path} exceeds its media limit (${limit / MiB} MiB) or is empty.`);
  if (entry.flags & 0x41) throw new Error('Password-protected ZIP entries are not supported.');
  if ((entry.mode & 0xf000) === 0xa000) throw new Error('ZIP media must be regular files, not symbolic links.');
  if (![0, 8].includes(entry.method)) throw new Error('Use ZIP Store or Deflate compression for media.');
  requireRange(entry.offset, 30, start);
  const at = entry.offset;
  if (view.getUint32(at, true) !== 0x04034b50 || view.getUint16(at + 6, true) !== entry.flags || view.getUint16(at + 8, true) !== entry.method) throw new Error('The ZIP entry header does not match its directory.');
  const nameSize = view.getUint16(at + 26, true), extra = view.getUint16(at + 28, true);
  requireRange(at + 30, nameSize + extra + entry.packed, start);
  if (nameSize !== entry.rawName.length || !entry.rawName.every((byte, i) => bytes[at + 30 + i] === byte)) throw new Error('The ZIP entry names do not match.');
  if (!(entry.flags & 8) && (view.getUint32(at + 14, true) !== entry.crc || view.getUint32(at + 18, true) !== entry.packed || view.getUint32(at + 22, true) !== entry.size)) throw new Error('The ZIP entry sizes or checksum headers do not match.');
  const packed = bytes.subarray(at + 30 + nameSize + extra, at + 30 + nameSize + extra + entry.packed);
  let result;
  if (entry.method === 0) {
    if (entry.packed !== entry.size) throw new Error('The stored ZIP entry has inconsistent sizes.');
    result = packed.slice();
  } else {
    if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot decompress ZIP files. Extract the media locally, then select the files individually.');
    let stream;
    try { stream = new DecompressionStream('deflate-raw'); }
    catch { throw new Error('This browser cannot decompress ZIP files. Extract them locally or update your browser.'); }
    const reader = new Blob([packed]).stream().pipeThrough(stream).getReader();
    result = new Uint8Array(entry.size);
    let length = 0;
    try {
      while (true) {
        const {done, value} = await reader.read();
        if (done) break;
        if (length + value.length > result.length) throw new Error('The ZIP expands beyond its declared size.');
        result.set(value, length); length += value.length;
      }
      if (length !== entry.size) throw new Error('The ZIP entry is incomplete.');
    } catch (error) { await reader.cancel().catch(() => {}); throw error; }
    finally { reader.releaseLock(); }
  }
  if (crc32(result) !== entry.crc) throw new Error(`ZIP checksum failed for ${entry.path}.`);
  return {name: entry.path.split('/').at(-1), bytes: result};
}
export async function readMediaZIP(buffer, diskOnly = false) {
  const archive = readDirectory(buffer), selected = {}, fallbackDisks = [];
  const biosNames = ['pc110_bios.bin', 'pc110-bios.rom', 'bios.bin', 'bios.rom'];
  const fontNames = ['msm538032e@sop44.bin', 'pc110-font.rom', 'font.rom', 'font.bin'];
  const diskNames = ['personaware.img', 'hdd-1.img'];
  const ignoredNames = ['secondhdd.img', 'hdd-2.img'];
  for (const entry of archive.entries) {
    let kind = biosNames.includes(entry.name) ? 'bios' : fontNames.includes(entry.name) ? 'font' : diskNames.includes(entry.name) ? 'disk' : null;
    if (diskOnly && kind !== 'disk') kind = null;
    if (kind) {
      if (selected[kind]) throw new Error(`The ZIP contains more than one ${kind} file. Keep one per media slot.`);
      selected[kind] = entry;
    } else if (/\.(img|ima|dsk)$/.test(entry.name) && !ignoredNames.includes(entry.name)) fallbackDisks.push(entry);
  }
  if (!selected.disk && fallbackDisks.length === 1) selected.disk = fallbackDisks[0];
  else if (!selected.disk && fallbackDisks.length > 1) throw new Error('The ZIP contains multiple disks. Name the boot disk Personaware.img or extract and select one disk.');
  if (!Object.keys(selected).length || (diskOnly && !selected.disk)) throw new Error('No supported media found. Use pc110_bios.bin, MSM538032E@SOP44.BIN, and a raw IMG disk. ZIPs of DOS files must first be converted to a bootable raw disk.');
  const result = {};
  for (const [kind, entry] of Object.entries(selected)) {
    const file = await extract(archive, entry, kind === 'disk' ? MAX_DISK : MiB);
    if (kind === 'bios' && file.bytes.length < 65536) throw new Error('Select a BIOS ROM between 64 KiB and 1 MiB.');
    if (kind === 'font') validateFont(file.bytes);
    if (kind === 'disk') validateDisk(file.bytes);
    result[kind] = file;
  }
  return {files: result, ignored: archive.entries.length - Object.keys(result).length};
}
