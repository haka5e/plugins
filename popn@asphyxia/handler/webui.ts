// Node built-ins, declared here because the developer mode (--dev) type-checks plugins without Node's
// type definitions. The declarations are local to this file.
declare const require: any;
declare const Buffer: any;
declare type Buffer = any;
declare const process: any;
declare const BigInt: any;
const fs = require('fs');
const path = require('path');
const os = require('os');
const https = require('https');
const { createHash } = require('crypto');
import { extractIfsTextures, replaceIfsTexture, yieldToServer } from './ifs_texture';
import { preparePictures as preparePlayShare } from './playshare';
import { saveProfileFields } from './options';

type DecorationAsset = { id: number; image: string; label: string };
type MusicCatalogEntry = { id: number; title: string; genre: string; artist: string; chara1?: number; chara2?: number; levels?: number[] };
type CharacterCatalogEntry = { id: number; name: string; folder?: string; icon?: string; image?: string; iconImage?: string };
type CustomIfsKind = 'touch_th' | 'lane_cover';
type CustomIfsDefinition = {
  label: string;
  folder: string;
  prefix: string;
  profileField: 'touch_th' | 'lane_cover';
  customId: number;
  width: number;
  height: number;
};
type CustomIfsRegistryEntry = {
  kind: CustomIfsKind;
  id: number;
  label: string;
  image: string;
  updatedAt: string;
  game?: string;
  originalHash?: string;
  installedHash?: string;
};
type CustomIfsRegistry = { version: 1; assets: Record<string, CustomIfsRegistryEntry> };

const CUSTOM_IFS_DEFINITIONS: Record<CustomIfsKind, CustomIfsDefinition> = {
  touch_th: {
    label: 'Custom Touch Panel',
    folder: 'touch_th',
    prefix: 'touch_th',
    profileField: 'touch_th',
    customId: 1,
    width: 1282,
    height: 802,
  },
  lane_cover: {
    label: 'Custom Lane Cover',
    folder: 'cover',
    prefix: 'cover',
    profileField: 'lane_cover',
    customId: 1,
    width: 706,
    height: 874,
  },
};
const CUSTOM_IFS_TEMP_PREFIX = path.join(os.tmpdir(), 'popn-custom-ifs-');

const assetUpdateLogBuffer: string[] = [];
const appendAssetUpdateLog = (message: string): void => {
  assetUpdateLogBuffer.push(message);
  if (assetUpdateLogBuffer.length > 500) assetUpdateLogBuffer.splice(0, assetUpdateLogBuffer.length - 500);
};

/**
 * The asset update runs in the background (it takes minutes): starting it answers at once, and the page asks for
 * the log and whether it is still running. Between files it gives the server a turn, so the game and the other
 * WebUI pages keep being answered while it runs.
 */
let assetJob: { running: boolean, startedAt: number, finishedAt?: number, result?: any } = { running: false, startedAt: 0 };

export const getPopnAssetUpdateLog = async (_data: any, send?: WebUISend) => send?.json({
  logs: assetUpdateLogBuffer,
  running: assetJob.running,
  startedAt: assetJob.startedAt,
  finishedAt: assetJob.finishedAt,
  result: assetJob.result ? _.omit(assetJob.result, 'logs') : undefined,
});

export const syncPopnDecorationAssets = async (_data: any, send?: WebUISend) => {
  if (assetJob.running) return send?.json({ status: 'running', startedAt: assetJob.startedAt });
  assetJob = { running: true, startedAt: Date.now() };
  send?.json({ status: 'started', startedAt: assetJob.startedAt });
  runAssetUpdate()
    .then((result) => { assetJob = { ...assetJob, running: false, finishedAt: Date.now(), result }; })
    .catch((error) => {
      appendAssetUpdateLog(`ERROR: ${String(error)}`);
      assetJob = { ...assetJob, running: false, finishedAt: Date.now(), result: { status: 'error' } };
    });
};

const getAssetRoot = (): string => path.resolve('plugins', 'popn@asphyxia', 'webui', 'asset');
const resolveAssetPath = (relative: string): string | null => {
  const root = getAssetRoot();
  const resolved = path.resolve(root, relative);
  return resolved.startsWith(`${root}${path.sep}`) ? resolved : null;
};
const directorySize = (directory: string): number => {
  if (!fs.existsSync(directory)) return 0;
  let total = 0;
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const target = path.join(directory, entry.name);
    total += entry.isDirectory() ? directorySize(target) : entry.isFile() ? fs.statSync(target).size : 0;
  }
  return total;
};
export const getPopnAssetStorage = async (_data: any, send?: WebUISend) => send?.json({ bytes: directorySize(getAssetRoot()) });
export const clearPopnGeneratedAssets = async (_data: any, send?: WebUISend) => {
  if (assetJob.running) return send?.json({ status: 'error', logs: ['The asset update is running. Try again when it is done.'] });
  const root = getAssetRoot();
  for (const name of ['catalog', 'deco', 'deco_seal_preview', 'deco_seat_preview', 'touch_theme', 'lane_cover', 'stage_back', 'highlight', 'official_box', 'official_preview', 'official_playdata']) {
    const target = path.join(root, name);
    if (fs.existsSync(target)) fs.rmSync(target, { recursive: true, force: true });
  }
  assetUpdateLogBuffer.length = 0;
  appendAssetUpdateLog('Generated asset cache cleared.');
  send?.json({ status: 'ok', bytes: directorySize(root), logs: assetUpdateLogBuffer });
};

const decodeShiftJis = (bytes: Buffer): string => {
  try {
    return U.DecodeString(bytes, 'shift_jis');
  } catch {}
  try {
    return new TextDecoder('shift_jis').decode(bytes);
  } catch {
    return bytes.toString('latin1');
  }
};

const isCompletePng = (data: Buffer): boolean => {
  if (data.length < 20 || !data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return false;
  let offset = 8;
  while (offset + 12 <= data.length) {
    const size = data.readUInt32BE(offset);
    const end = offset + 12 + size;
    if (end > data.length) return false;
    if (data.toString('ascii', offset + 4, offset + 8) === 'IEND') return size === 0 && end === data.length;
    offset = end;
  }
  return false;
};

const downloadFile = async (url: string, output: string, redirects = 0): Promise<void> => {
  if (redirects > 4) throw new Error(`Too many redirects for ${url}`);
  await new Promise<void>((resolve, reject) => {
    const temporary = `${output}.download-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    let settled = false;
    const finish = (error?: unknown) => {
      if (settled) return;
      settled = true;
      try { if (fs.existsSync(temporary)) fs.rmSync(temporary, { force: true }); } catch {}
      if (error) reject(error);
      else resolve();
    };
    const request = https.get(url, (response) => {
      const status = response.statusCode || 0;
      if (status >= 300 && status < 400 && response.headers.location) {
        response.resume();
        const next = new URL(response.headers.location, url).toString();
        downloadFile(next, output, redirects + 1).then(() => finish(), finish);
        return;
      }
      if (status !== 200) {
        response.resume();
        finish(new Error(`HTTP ${status} for ${url}`));
        return;
      }
      const stream = fs.createWriteStream(temporary);
      response.pipe(stream);
      response.on('aborted', () => finish(new Error(`Download interrupted for ${url}`)));
      response.on('error', finish);
      stream.on('finish', () => stream.close(() => {
        try {
          const downloaded = fs.readFileSync(temporary);
          if (output.toLowerCase().endsWith('.png') && !isCompletePng(downloaded)) {
            throw new Error(`Invalid PNG from ${url}`);
          }
          installFileAtomically(temporary, output);
          finish();
        } catch (error) { finish(error); }
      }));
      stream.on('error', finish);
    });
    request.setTimeout(20000, () => request.destroy(new Error(`Timed out downloading ${url}`)));
    request.on('error', finish);
  });
};

const officialBoxThumbnailRanges: Record<string, Array<[number, number]>> = {
  stage_bk: [[1, 21]],
  hi_light: [[1, 21]],
  touch_th: [[4, 32]],
  cover: [[4, 32]],
  deco_sh: [[1, 22]],
  deco_se: [[1, 75], [77, 82]],
};
const officialBoxVolumes = Array.from({ length: 11 }, (_value, index) => index);
const assetId = (id: number): string => id.toString().padStart(4, '0');
const downloadOfficialBoxThumbnails = async (assetRoot: string, log: (message: string) => void): Promise<number> => {
  const outputRoot = path.join(assetRoot, 'official_box');
  fs.mkdirSync(outputRoot, { recursive: true });
  const decorationFormatMarker = path.join(outputRoot, '.deco-numbering-v2');
  if (!fs.existsSync(decorationFormatMarker)) {
    for (const name of fs.readdirSync(outputRoot)) {
      if (/^deco_s[eh]_\d{4}\.png$/i.test(name)) fs.rmSync(path.join(outputRoot, name), { force: true });
    }
    fs.writeFileSync(decorationFormatMarker, 'v2');
  }
  const touchFormatMarker = path.join(outputRoot, '.touch-numbering-v2');
  if (!fs.existsSync(touchFormatMarker)) {
    for (const name of fs.readdirSync(outputRoot)) {
      if (/^touch_th_\d{4}\.png$/i.test(name)) fs.rmSync(path.join(outputRoot, name), { force: true });
    }
    fs.writeFileSync(touchFormatMarker, 'v2');
  }
  const pending: Array<{ type: string; id: number }> = [];
  let cached = 0;
  for (const [type, ranges] of Object.entries(officialBoxThumbnailRanges)) {
    for (const [from, to] of ranges) for (let id = from; id <= to; id++) {
      const output = path.join(outputRoot, `${type}_${assetId(id)}.png`);
      if (fs.existsSync(output) && isCompletePng(fs.readFileSync(output))) cached++;
      else pending.push({ type, id });
    }
  }
  log(`Official item thumbnails: ${cached} cached, ${pending.length} to fetch.`);
  let downloaded = 0;
  let unavailable = 0;
  let cursor = 0;
  const worker = async () => {
    while (cursor < pending.length) {
      const entry = pending[cursor++];
      const output = path.join(outputRoot, `${entry.type}_${assetId(entry.id)}.png`);
      let success = false;
      for (const volume of officialBoxVolumes) {
        // Stage, highlight and lane-cover list files are zero-based (game
        // stage_bk0001 is list_stage_bk0000.png). Decoration and touch-panel
        // list files already use the game's one-based IDs.
        const remoteId = ['deco_sh', 'deco_se', 'touch_th'].includes(entry.type) ? entry.id : entry.id - 1;
        const url = `https://eacache.s.konaminet.jp/game/popn/popn29/images/p/box/vol${volume}/list_${entry.type}${assetId(remoteId)}.png`;
        try {
          await downloadFile(url, output);
          success = true;
          downloaded++;
          log(`Official thumbnail: ${entry.type} ${assetId(entry.id)} (vol${volume})`);
          break;
        } catch { /* An item belongs to one volume; 404s are expected probes. */ }
      }
      if (!success) {
        unavailable++;
        log(`WARN: official thumbnail unavailable: ${entry.type} ${assetId(entry.id)}.`);
      }
    }
  };
  await Promise.all(Array.from({ length: 6 }, () => worker()));
  log(`Official item thumbnails: ${downloaded} downloaded, ${cached} cached, ${unavailable} not published.`);
  return downloaded + cached;
};

const listPngFiles = (dir: string): string[] => {
  if (!fs.existsSync(dir)) return [];
  const files: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const entryPath = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...listPngFiles(entryPath));
    else if (entry.isFile() && entry.name.toLowerCase().endsWith('.png')) files.push(entryPath);
  }
  return files;
};

const decodeXmlText = (file: string): string => {
  const bytes = fs.readFileSync(file);
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return bytes.toString('utf8');
  return decodeShiftJis(bytes);
};

const unescapeXml = (value: string): string => value
  .replace(/&#x([0-9a-f]+);/gi, (_match, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
  .replace(/&#(\d+);/g, (_match, decimal) => String.fromCodePoint(Number.parseInt(decimal, 10)))
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  .trim();

const tagText = (body: string, tag: string): string => {
  const match = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'i').exec(body);
  return match ? unescapeXml(match[1]) : '';
};

const findCatalogXml = (gameRoot: string, prefixes: string[]): string[] => {
  const roots = [gameRoot, path.join(gameRoot, 'data_mods')];
  const result: string[] = [];
  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.xml')) continue;
      const name = entry.name.toLowerCase();
      if (prefixes.some((prefix) => name.startsWith(prefix))) result.push(path.join(root, entry.name));
    }
  }
  return result;
};

const characterIfsIndex = new Map<string, Map<string, string>>();

const getCharacterIfsIndex = (gameRoot: string): Map<string, string> => {
  const cached = characterIfsIndex.get(gameRoot);
  if (cached) return cached;
  const texRoot = path.join(gameRoot, 'plain_data', 'tex');
  const index = new Map<string, string>();
  if (!fs.existsSync(texRoot)) return index;
  // High Cheers character art normally lives under tex\\29; prefer it over
  // inherited version folders when two characters share a folder name.
  const versionDirs = fs.readdirSync(texRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort((a, b) => (a === '29' ? -1 : b === '29' ? 1 : b.localeCompare(a, undefined, { numeric: true })));
  for (const version of versionDirs) {
    const dir = path.join(texRoot, version);
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.toLowerCase().endsWith('.ifs') && !index.has(entry.name.toLowerCase())) index.set(entry.name.toLowerCase(), path.join(dir, entry.name));
    }
  }
  characterIfsIndex.set(gameRoot, index);
  return index;
};

export const findCharacterIfs = (gameRoot: string, folder: string): string | undefined => {
  if (!folder) return undefined;
  const index = getCharacterIfsIndex(gameRoot);
  const exact = index.get(`${folder}.ifs`.toLowerCase());
  if (exact) return exact;
  const escaped = folder.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const expression = new RegExp(`^${escaped}_.+\\.ifs$`, 'i');
  for (const [name, source] of index) if (expression.test(name)) return source;
  return undefined;
};

const parseMusicCatalog = (files: string[]): MusicCatalogEntry[] => {
  const entries = new Map<number, MusicCatalogEntry>();
  for (const file of files) {
    const xml = decodeXmlText(file);
    const pattern = /<music\s+[^>]*\bid\s*=\s*["']?(\d+)["']?[^>]*>([\s\S]*?)<\/music>/gi;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(xml)) !== null) {
      const id = Number(match[1]);
      const body = match[2];
      if (!Number.isInteger(id)) continue;
      const title = tagText(body, 'title') || tagText(body, 'fw_title');
      if (!title) continue;
      entries.set(id, {
        id,
        title,
        genre: tagText(body, 'genre') || tagText(body, 'fw_genre'),
        artist: tagText(body, 'artist') || tagText(body, 'fw_artist'),
        chara1: Number.parseInt(tagText(body, 'chara1'), 10) || undefined,
        chara2: Number.parseInt(tagText(body, 'chara2'), 10) || undefined,
      });
    }
  }
  return [...entries.values()].sort((a, b) => a.id - b.id);
};

const parseCharacterCatalog = (files: string[]): CharacterCatalogEntry[] => {
  const entries = new Map<number, CharacterCatalogEntry>();
  for (const file of files) {
    const xml = decodeXmlText(file);
    const pattern = /<chara\s+[^>]*\bid\s*=\s*["']?(\d+)["']?[^>]*>([\s\S]*?)<\/chara>/gi;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(xml)) !== null) {
      const id = Number(match[1]);
      const body = match[2];
      if (!Number.isInteger(id)) continue;
      const name = tagText(body, 'disp_name') || tagText(body, 'chara_id') || tagText(body, 'sort_name');
      entries.set(id, { id, name: name || `CHARACTER ${id}`, folder: tagText(body, 'folder') || undefined, icon: tagText(body, 'icon1') || undefined });
    }
  }
  return [...entries.values()].sort((a, b) => a.id - b.id);
};

type PeSection = { rva: number; size: number; raw: number };

export const extractM39CharacterCatalog = (gameRoot: string): CharacterCatalogEntry[] => {
  const dllPath = path.join(gameRoot, 'modules', 'popn.dll');
  if (!fs.existsSync(dllPath)) return [];
  const dll = fs.readFileSync(dllPath);
  const peOffset = dll.readUInt32LE(0x3c);
  if (dll.toString('ascii', peOffset, peOffset + 4) !== 'PE\0\0' || dll.readUInt16LE(peOffset + 24) !== 0x20b) return [];
  const optionalOffset = peOffset + 24;
  const imageBase = Number(dll.readBigUInt64LE(optionalOffset + 24));
  const sectionOffset = optionalOffset + dll.readUInt16LE(peOffset + 20);
  const sections: PeSection[] = [];
  for (let index = 0; index < dll.readUInt16LE(peOffset + 6); index++) {
    const offset = sectionOffset + index * 40;
    sections.push({ rva: dll.readUInt32LE(offset + 12), size: Math.max(dll.readUInt32LE(offset + 8), dll.readUInt32LE(offset + 16)), raw: dll.readUInt32LE(offset + 20) });
  }
  const rawToRva = (raw: number): number | undefined => { const section = sections.find((entry) => raw >= entry.raw && raw < entry.raw + entry.size); return section ? section.rva + raw - section.raw : undefined; };
  const rvaToRaw = (rva: number): number | undefined => { const section = sections.find((entry) => rva >= entry.rva && rva < entry.rva + entry.size); return section ? section.raw + rva - section.rva : undefined; };
  const text = (pointer: number): string | undefined => {
    if (pointer < imageBase || pointer >= imageBase + 0x10000000) return undefined;
    const raw = rvaToRaw(pointer - imageBase);
    if (raw === undefined || raw >= dll.length) return undefined;
    const end = dll.indexOf(0, raw);
    if (end < raw || end - raw > 1024) return undefined;
    return decodeShiftJis(dll.subarray(raw, end));
  };
  const anchor = Buffer.from('\0bamb_1a\0', 'ascii');
  const anchorRaw = dll.indexOf(anchor);
  const anchorRva = anchorRaw >= 0 ? rawToRva(anchorRaw + 1) : undefined;
  if (anchorRva === undefined) return [];
  const target = Buffer.alloc(8); target.writeBigUInt64LE(BigInt(imageBase + anchorRva));
  const references: number[] = [];
  for (let offset = dll.indexOf(target); offset >= 0; offset = dll.indexOf(target, offset + 1)) references.push(offset);
  let table: number | undefined;
  let best = -1;
  for (const candidate of references) {
    let score = 0;
    for (let row = 0; row < 32 && candidate + row * 0x80 + 0x70 <= dll.length; row++) {
      const offset = candidate + row * 0x80;
      if (text(Number(dll.readBigUInt64LE(offset))) && text(Number(dll.readBigUInt64LE(offset + 0x48))) && text(Number(dll.readBigUInt64LE(offset + 0x50)))) score++;
    }
    if (score > best) { table = candidate; best = score; }
  }
  if (table === undefined || best < 30) return [];
  const catalog: CharacterCatalogEntry[] = [];
  let emptyRun = 0;
  for (let id = 0; id < 4096; id++) {
    const row = table + id * 0x80;
    if (row + 0x70 > dll.length) break;
    const folder = text(Number(dll.readBigUInt64LE(row)));
    const sortName = text(Number(dll.readBigUInt64LE(row + 0x48)));
    const displayName = text(Number(dll.readBigUInt64LE(row + 0x50)));
    if (!folder || !sortName || !displayName) { emptyRun++; if (id > 100 && emptyRun >= 128) break; continue; }
    emptyRun = 0;
    catalog.push({ id, name: displayName, folder, icon: text(Number(dll.readBigUInt64LE(row + 0x28))) });
  }
  return catalog;
};

export const extractM39MusicCatalog = (gameRoot: string): MusicCatalogEntry[] => {
  const dllPath = path.join(gameRoot, 'modules', 'popn.dll');
  if (!fs.existsSync(dllPath)) return [];
  const dll = fs.readFileSync(dllPath);
  const peOffset = dll.readUInt32LE(0x3c);
  if (dll.toString('ascii', peOffset, peOffset + 4) !== 'PE\0\0' || dll.readUInt16LE(peOffset + 24) !== 0x20b) return [];
  const optionalOffset = peOffset + 24;
  const imageBase = Number(dll.readBigUInt64LE(optionalOffset + 24));
  const sectionOffset = optionalOffset + dll.readUInt16LE(peOffset + 20);
  const sections: PeSection[] = [];
  for (let index = 0; index < dll.readUInt16LE(peOffset + 6); index++) {
    const offset = sectionOffset + index * 40;
    sections.push({ rva: dll.readUInt32LE(offset + 12), size: Math.max(dll.readUInt32LE(offset + 8), dll.readUInt32LE(offset + 16)), raw: dll.readUInt32LE(offset + 20) });
  }
  const rawToRva = (raw: number): number | undefined => {
    const section = sections.find((entry) => raw >= entry.raw && raw < entry.raw + entry.size);
    return section ? section.rva + raw - section.raw : undefined;
  };
  const rvaToRaw = (rva: number): number | undefined => {
    const section = sections.find((entry) => rva >= entry.rva && rva < entry.rva + entry.size);
    return section ? section.raw + rva - section.rva : undefined;
  };
  const stringAtPointer = (pointer: number): string | undefined => {
    if (pointer < imageBase || pointer >= imageBase + 0x10000000) return undefined;
    const raw = rvaToRaw(pointer - imageBase);
    if (raw === undefined || raw >= dll.length) return undefined;
    const end = dll.indexOf(0, raw);
    if (end < raw || end - raw > 1024) return undefined;
    return decodeShiftJis(dll.subarray(raw, end));
  };
  const isStringPointer = (pointer: number): boolean => stringAtPointer(pointer) !== undefined;

  // The x64 M39 DB has seven 64-bit text pointers followed by the legacy
  // chart fields. Locate it from the first POPS entry rather than hard-code a
  // build-specific table offset. The accepted candidate has a 0x138 stride.
  const pops = Buffer.from([0, 0x83, 0x7c, 0x83, 0x62, 0x83, 0x76, 0x83, 0x58, 0]);
  const popsRaw = dll.indexOf(pops);
  const popsRva = popsRaw >= 0 ? rawToRva(popsRaw + 1) : undefined;
  if (popsRva === undefined) return [];
  const target = imageBase + popsRva;
  const targetBytes = Buffer.alloc(8); targetBytes.writeBigUInt64LE(BigInt(target));
  const references: number[] = [];
  for (let offset = dll.indexOf(targetBytes); offset >= 0; offset = dll.indexOf(targetBytes, offset + 1)) references.push(offset);
  let tableStart: number | undefined;
  let bestScore = -1;
  for (const reference of references) {
    for (let pointerIndex = 0; pointerIndex < 7; pointerIndex++) {
      const candidate = reference - pointerIndex * 8;
      if (candidate < 0) continue;
      let score = 0;
      for (let row = 0; row < 20 && candidate + row * 0x138 + 56 <= dll.length; row++) {
        const rowOffset = candidate + row * 0x138;
        if ([0, 1, 2, 3, 4, 5, 6].every((index) => isStringPointer(Number(dll.readBigUInt64LE(rowOffset + index * 8))))) score++;
      }
      if (score > bestScore) { bestScore = score; tableStart = candidate; }
    }
  }
  if (tableStart === undefined || bestScore < 18) return [];

  const catalog: MusicCatalogEntry[] = [];
  for (let id = 0; id < 10000; id++) {
    const row = tableStart + id * 0x138;
    if (row + 64 > dll.length) break;
    const text = [0, 1, 2, 3, 4, 5, 6].map((index) => stringAtPointer(Number(dll.readBigUInt64LE(row + index * 8))));
    if (text.some((value) => value === undefined)) break;
    catalog.push({
      id,
      genre: text[4] || text[0] || '',
      title: text[5] || text[1] || `MUSIC ${id}`,
      artist: text[6] || text[2] || '',
      chara1: dll.readUInt16LE(row + 56) || undefined,
      chara2: dll.readUInt16LE(row + 58) || undefined,
      // chart levels EASY / NORMAL / HYPER / EX (0 = no chart); M39 2026041500: 2337 gives 15, 30, 43, 48
      levels: row + 0x50 <= dll.length ? [0, 1, 2, 3].map((sheet) => dll.readUInt8(row + 0x4c + sheet)) : undefined,
    });
  }
  return catalog;
};

const getCustomIfsRoot = (): string => path.resolve('plugins', 'popn@asphyxia', 'custom_assets');
const getCustomIfsRegistryPath = (): string => path.join(getCustomIfsRoot(), 'registry.json');
const findGameDecoRoot = (gameRoot: string): string | null => [
  path.join(gameRoot, 'tex', 'system', 'deco'),
  path.join(gameRoot, 'plain_data', 'tex', 'system', 'deco'),
].find((candidate) => fs.existsSync(candidate)) || null;

const readCustomIfsRegistry = (): CustomIfsRegistry => {
  try {
    const parsed = JSON.parse(fs.readFileSync(getCustomIfsRegistryPath(), 'utf8'));
    if (parsed && parsed.version === 1 && parsed.assets && typeof parsed.assets === 'object') return parsed;
  } catch {}
  return { version: 1, assets: {} };
};

const writeCustomIfsRegistry = (registry: CustomIfsRegistry): void => {
  const root = getCustomIfsRoot();
  fs.mkdirSync(root, { recursive: true });
  writeFileAtomically(getCustomIfsRegistryPath(), Buffer.from(JSON.stringify(registry, null, 2)));
  const oldCatalog = path.join(getAssetRoot(), 'custom', 'catalog.json');
  try { if (fs.existsSync(oldCatalog)) fs.rmSync(oldCatalog, { force: true }); } catch {}
};

const customIfsGameId = (decoRoot: string): string => createHash('sha256').update(path.resolve(decoRoot)).digest('hex').slice(0, 20);
const customIfsRegistryKey = (kind: CustomIfsKind, decoRoot: string): string => `${kind}:${customIfsGameId(decoRoot)}`;
const fileHash = (file: string): string => createHash('sha256').update(fs.readFileSync(file)).digest('hex');

export const getPopnCustomIfsCatalog = async (_data: any, send?: WebUISend) => {
  const configuredRoot = String(U.GetConfig('popn_m39_root_dir') || '').trim();
  const decoRoot = configuredRoot ? findGameDecoRoot(path.resolve(configuredRoot)) : null;
  if (!decoRoot) return send?.json([]);
  const game = customIfsGameId(decoRoot);
  const entries = Object.entries(readCustomIfsRegistry().assets)
    .filter(([key, entry]) => { const image = resolveAssetPath(entry.image); return key.endsWith(`:${game}`) && image !== null && fs.existsSync(image); })
    .map(([_key, entry]) => ({ kind: entry.kind, id: entry.id, label: entry.label, image: entry.image, updatedAt: entry.updatedAt }))
    .sort((a, b) => a.kind.localeCompare(b.kind) || a.id - b.id);
  return send?.json(entries);
};

function installFileAtomically(source: string, destination: string): void {
  const temporary = `${destination}.asphyxia-new`;
  const backup = `${destination}.asphyxia-backup`;
  if (fs.existsSync(backup)) {
    if (fs.existsSync(destination)) fs.rmSync(backup, { force: true });
    else fs.renameSync(backup, destination);
  }
  fs.copyFileSync(source, temporary);
  try {
    if (fs.existsSync(destination)) fs.renameSync(destination, backup);
    fs.renameSync(temporary, destination);
  } catch (error) {
    if (!fs.existsSync(destination) && fs.existsSync(backup)) fs.renameSync(backup, destination);
    if (fs.existsSync(temporary)) fs.rmSync(temporary, { force: true });
    throw error;
  }
  if (fs.existsSync(backup)) {
    try { fs.rmSync(backup, { force: true }); } catch {}
  }
}

/** A catalog the WebUI pages fetch while the asset update runs: they see the old file or the new one, never half of it. */
function writeJsonAtomically(destination: string, value: any): void {
  writeFileAtomically(destination, Buffer.from(JSON.stringify(value, null, 2)));
}

function writeFileAtomically(destination: string, data: Buffer): void {
  const staging = `${destination}.asphyxia-write-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  fs.writeFileSync(staging, data);
  try { installFileAtomically(staging, destination); }
  finally {
    if (fs.existsSync(staging)) fs.rmSync(staging, { force: true });
  }
}

const validateCustomIfsArchive = (archive: string, stem: string, width: number, height: number): void => {
  const temporary = fs.mkdtempSync(CUSTOM_IFS_TEMP_PREFIX);
  try {
    const image = extractIfsTextures(archive, temporary).find((file) => path.basename(file) === `${stem}.png`);
    if (!image) throw new Error(`IFS texture ${stem} was not found.`);
    const png = fs.readFileSync(image);
    if (png.length < 24 || png.readUInt32BE(16) !== width || png.readUInt32BE(20) !== height) throw new Error('IFS texture dimensions are invalid.');
  } finally {
    try { fs.rmSync(temporary, { recursive: true, force: true }); } catch {}
  }
};

let customIfsBuildInProgress = false;

export const buildPopnCustomIfs = async (data: any, send?: WebUISend) => {
  if (customIfsBuildInProgress) {
    send?.json({ status: 'error', message: 'Another custom IFS build is already running.' });
    return;
  }
  customIfsBuildInProgress = true;
  let buildRoot = '';
  let installedArchiveForRollback = '';
  let archiveRollback = '';
  let archiveChanged = false;
  let previewForRollback = '';
  let previewBefore: Buffer | null = null;
  let previewChanged = false;
  let registryBefore: CustomIfsRegistry | null = null;
  let registryChanged = false;
  let committed = false;
  try {
    const refid = String(data?.refid || '').trim();
    const kind = String(data?.kind || '') as CustomIfsKind;
    const definition = CUSTOM_IFS_DEFINITIONS[kind];
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(refid)) throw new Error('Invalid player reference ID.');
    if (!definition) throw new Error('Unsupported custom IFS type.');

    const encoded = String(data?.image || '');
    const match = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(encoded);
    if (!match) throw new Error('The cropped image data is invalid.');
    const image = Buffer.from(match[1], 'base64');
    if (image.length === 0 || image.length > 10 * 1024 * 1024) throw new Error('The cropped PNG is empty or larger than 10 MB.');

    const configuredRoot = String(U.GetConfig('popn_m39_root_dir') || '').trim();
    const gameRoot = configuredRoot ? path.resolve(configuredRoot) : '';
    const decoRoot = gameRoot ? findGameDecoRoot(gameRoot) : null;
    if (!decoRoot) throw new Error('Configure a valid Game Data Directory first.');

    const registry = readCustomIfsRegistry();
    registryBefore = JSON.parse(JSON.stringify(registry));
    const registryKey = customIfsRegistryKey(kind, decoRoot);
    const id = definition.customId;
    const targetStem = `${definition.prefix}${assetId(id)}`;
    const sourceDirectory = path.join(decoRoot, definition.folder);
    const installedArchive = path.join(sourceDirectory, `${targetStem}.ifs`);
    installedArchiveForRollback = installedArchive;
    const originalBackup = `${installedArchive}.asphyxia-original`;
    if (!fs.existsSync(installedArchive)) throw new Error(`Stock archive ${path.basename(installedArchive)} was not found.`);
    if (!fs.existsSync(originalBackup)) {
      installFileAtomically(installedArchive, originalBackup);
    }
    const installedHash = fileHash(installedArchive);
    const originalHash = fileHash(originalBackup);
    const existingEntry = registry.assets[registryKey];
    if (existingEntry?.originalHash && existingEntry.originalHash !== originalHash) throw new Error('The original IFS backup has changed. Verify the game files before rebuilding.');
    if (existingEntry?.installedHash && installedHash !== existingEntry.installedHash && installedHash !== originalHash) {
      throw new Error('The installed IFS changed outside the plugin. Restore or verify the game files before rebuilding.');
    }
    if (!existingEntry && installedHash !== originalHash) {
      throw new Error('The installed IFS does not match its existing backup. Verify the game files before rebuilding.');
    }

    buildRoot = fs.mkdtempSync(CUSTOM_IFS_TEMP_PREFIX);
    const builtArchive = path.join(buildRoot, `${targetStem}.ifs`);
    const previewImage = replaceIfsTexture(
      originalBackup,
      builtArchive,
      targetStem,
      definition.width,
      definition.height,
      image,
    );
    if (!fs.existsSync(builtArchive) || fs.statSync(builtArchive).size < 64) throw new Error('The IFS builder did not create a valid archive.');
    const verifiedImage = extractIfsTextures(builtArchive, path.join(buildRoot, 'verify'))
      .find((file) => path.basename(file) === `${targetStem}.png`);
    if (!verifiedImage || !fs.readFileSync(verifiedImage).equals(previewImage)) throw new Error('The rebuilt IFS failed texture verification.');
    const builtHash = fileHash(builtArchive);

    archiveRollback = path.join(buildRoot, 'installed-before.ifs');
    fs.copyFileSync(installedArchive, archiveRollback);
    installFileAtomically(builtArchive, installedArchive);
    archiveChanged = true;

    const game = customIfsGameId(decoRoot);
    const previewRelative = `custom/${kind}/${game}_${assetId(id)}.png`;
    const preview = path.join(getAssetRoot(), previewRelative);
    previewForRollback = preview;
    previewBefore = fs.existsSync(preview) ? fs.readFileSync(preview) : null;
    fs.mkdirSync(path.dirname(preview), { recursive: true });
    previewChanged = true;
    writeFileAtomically(preview, previewImage);
    registry.assets[registryKey] = {
      kind,
      id,
      label: `${definition.label} ${assetId(id)}`,
      image: previewRelative,
      updatedAt: new Date().toISOString(),
      game,
      originalHash,
      installedHash: builtHash,
    };
    registryChanged = true;
    writeCustomIfsRegistry(registry);

    await saveProfileFields(refid, { [definition.profileField]: id });
    committed = true;

    appendAssetUpdateLog(`CUSTOM IFS: built ${path.basename(installedArchive)} for ${definition.label}.`);
    send?.json({
      status: 'ok',
      id,
      kind,
      image: previewRelative,
      width: definition.width,
      height: definition.height,
      message: `${definition.label} replaced stock slot ${assetId(id)} and was selected. Restart the game before using it.`,
    });
  } catch (error) {
    let message = error instanceof Error ? error.message : String(error);
    if (!committed) {
      const rollbackErrors: string[] = [];
      if (archiveChanged && archiveRollback && installedArchiveForRollback) {
        try { installFileAtomically(archiveRollback, installedArchiveForRollback); } catch (rollbackError) { rollbackErrors.push(String(rollbackError)); }
      }
      if (previewChanged && previewForRollback) {
        try {
          if (previewBefore) writeFileAtomically(previewForRollback, previewBefore);
          else if (fs.existsSync(previewForRollback)) fs.rmSync(previewForRollback, { force: true });
        } catch (rollbackError) { rollbackErrors.push(String(rollbackError)); }
      }
      if (registryChanged && registryBefore) {
        try { writeCustomIfsRegistry(registryBefore); } catch (rollbackError) { rollbackErrors.push(String(rollbackError)); }
      }
      if (rollbackErrors.length) message += ` Rollback failed: ${rollbackErrors.join('; ')}`;
    }
    appendAssetUpdateLog(`ERROR custom IFS: ${message}`);
    send?.json({ status: 'error', message });
  } finally {
    try {
      if (buildRoot && buildRoot.startsWith(CUSTOM_IFS_TEMP_PREFIX) && fs.existsSync(buildRoot)) fs.rmSync(buildRoot, { recursive: true, force: true });
    } catch {}
    finally { customIfsBuildInProgress = false; }
  }
};

export const restorePopnCustomIfs = async (data: any, send?: WebUISend) => {
  if (customIfsBuildInProgress) {
    send?.json({ status: 'error', message: 'Another custom IFS operation is already running.' });
    return;
  }
  customIfsBuildInProgress = true;
  let workRoot = '';
  let installedArchiveForRollback = '';
  let archiveRollback = '';
  let archiveChanged = false;
  let previewForRollback = '';
  let previewBefore: Buffer | null = null;
  let previewChanged = false;
  let registryBefore: CustomIfsRegistry | null = null;
  let registryChanged = false;
  let committed = false;
  try {
    const refid = String(data?.refid || '').trim();
    const kind = String(data?.kind || '') as CustomIfsKind;
    const definition = CUSTOM_IFS_DEFINITIONS[kind];
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(refid)) throw new Error('Invalid player reference ID.');
    if (!definition) throw new Error('Unsupported custom IFS type.');

    const configuredRoot = String(U.GetConfig('popn_m39_root_dir') || '').trim();
    const gameRoot = configuredRoot ? path.resolve(configuredRoot) : '';
    const decoRoot = gameRoot ? findGameDecoRoot(gameRoot) : null;
    if (!decoRoot) throw new Error('Configure a valid Game Data Directory first.');

    const id = definition.customId;
    const stem = `${definition.prefix}${assetId(id)}`;
    const installedArchive = path.join(decoRoot, definition.folder, `${stem}.ifs`);
    installedArchiveForRollback = installedArchive;
    const originalBackup = `${installedArchive}.asphyxia-original`;
    if (!fs.existsSync(installedArchive)) throw new Error(`${path.basename(installedArchive)} was not found.`);
    if (!fs.existsSync(originalBackup)) throw new Error(`No original backup exists for ${path.basename(installedArchive)}.`);
    validateCustomIfsArchive(originalBackup, stem, definition.width, definition.height);

    const registry = readCustomIfsRegistry();
    registryBefore = JSON.parse(JSON.stringify(registry));
    const registryKey = customIfsRegistryKey(kind, decoRoot);
    const current = registry.assets[registryKey];
    const installedHash = fileHash(installedArchive);
    const originalHash = fileHash(originalBackup);
    if (current?.originalHash && current.originalHash !== originalHash) throw new Error('The original IFS backup has changed. Verify the game files before restoring.');
    if (current?.installedHash && installedHash !== current.installedHash && installedHash !== originalHash) {
      throw new Error('The installed IFS changed outside the plugin. Verify the game files before restoring.');
    }
    if (!current && installedHash !== originalHash) throw new Error('The installed IFS is not tracked by this plugin. Verify the game files before restoring.');

    workRoot = fs.mkdtempSync(CUSTOM_IFS_TEMP_PREFIX);
    archiveRollback = path.join(workRoot, 'installed-before.ifs');
    fs.copyFileSync(installedArchive, archiveRollback);
    installFileAtomically(originalBackup, installedArchive);
    archiveChanged = true;

    if (current) {
      const preview = resolveAssetPath(current.image);
      if (!preview) throw new Error('The custom preview path is invalid.');
      previewForRollback = preview;
      previewBefore = fs.existsSync(preview) ? fs.readFileSync(preview) : null;
      previewChanged = true;
      if (fs.existsSync(preview)) fs.rmSync(preview, { force: true });
      delete registry.assets[registryKey];
    }
    registryChanged = true;
    writeCustomIfsRegistry(registry);

    await saveProfileFields(refid, { [definition.profileField]: 0 });
    committed = true;

    appendAssetUpdateLog(`CUSTOM IFS: restored original ${path.basename(installedArchive)}.`);
    send?.json({
      status: 'ok', kind, id: 0,
      message: `${definition.label} was restored to the original archive. Restart the game before using it.`,
    });
  } catch (error) {
    let message = error instanceof Error ? error.message : String(error);
    if (!committed) {
      const rollbackErrors: string[] = [];
      if (archiveChanged && archiveRollback && installedArchiveForRollback) {
        try { installFileAtomically(archiveRollback, installedArchiveForRollback); } catch (rollbackError) { rollbackErrors.push(String(rollbackError)); }
      }
      if (previewChanged && previewForRollback) {
        try {
          if (previewBefore) writeFileAtomically(previewForRollback, previewBefore);
          else if (fs.existsSync(previewForRollback)) fs.rmSync(previewForRollback, { force: true });
        } catch (rollbackError) { rollbackErrors.push(String(rollbackError)); }
      }
      if (registryChanged && registryBefore) {
        try { writeCustomIfsRegistry(registryBefore); } catch (rollbackError) { rollbackErrors.push(String(rollbackError)); }
      }
      if (rollbackErrors.length) message += ` Rollback failed: ${rollbackErrors.join('; ')}`;
    }
    appendAssetUpdateLog(`ERROR custom IFS restore: ${message}`);
    send?.json({ status: 'error', message });
  } finally {
    try {
      if (workRoot && workRoot.startsWith(CUSTOM_IFS_TEMP_PREFIX) && fs.existsSync(workRoot)) fs.rmSync(workRoot, { recursive: true, force: true });
    } catch {}
    finally { customIfsBuildInProgress = false; }
  }
};
const runAssetUpdate = async (): Promise<any> => {
  assetUpdateLogBuffer.length = 0;
  const log = (message: string) => appendAssetUpdateLog(message);
  const gameRoot = String(U.GetConfig('popn_m39_root_dir') || '').trim();
  const ifsDirectory = [
    path.join(gameRoot, 'tex', 'system', 'deco', 'deco_sh'),
    path.join(gameRoot, 'plain_data', 'tex', 'system', 'deco', 'deco_sh'),
  ].find((candidate) => fs.existsSync(candidate));
  const assetRoot = getAssetRoot();
  const outputRoot = path.join(assetRoot, 'deco');
  if (!gameRoot || !ifsDirectory) {
    log('ERROR: Configure a valid Game Data Directory first.');
    return { status: 'error' };
  }

  log(`Using game data: ${ifsDirectory}`);

  fs.mkdirSync(outputRoot, { recursive: true });

  await downloadOfficialBoxThumbnails(assetRoot, log);

  const officialIconRoot = path.join(assetRoot, 'official_playdata');
  fs.mkdirSync(officialIconRoot, { recursive: true });
  const officialBase = 'https://eacache.s.konaminet.jp/game/popn/popn29/images/p/playdata/';
  const officialIcons = [
    'type.png', 'brightness.png', 'keybeam.png', 'line.png', 'on.png', 'off.png',
    'lane0.png', 'lane1.png',
  ].map((name) => ({ url: officialBase + name, name }));
  officialIcons.push(...Array.from({ length: 7 }, (_, gauge) => ({
    url: `${officialBase}extra/txt_ex_${gauge}.png`,
    name: `txt_ex_${gauge}.png`,
  })));
  const medalBase = 'https://eacache.s.konaminet.jp/game/popn/popn29/images/p/common/medal/';
  officialIcons.push(...[
    'meda_none', 'meda_a', 'meda_b', 'meda_c', 'meda_d', 'meda_e', 'meda_f', 'meda_g', 'meda_h', 'meda_i', 'meda_j', 'meda_k',
    'rank_none', 'rank_e', 'rank_d', 'rank_c', 'rank_b', 'rank_a1', 'rank_a1_plus', 'rank_a2', 'rank_a2_plus', 'rank_a3', 'rank_s', 'rank_s_plus',
  ].map((name) => ({ url: `${medalBase}${name}.png`, name: `medal/${name}.png` })));
  officialIcons.push(...Array.from({ length: 9 }, (_, id) => ({
    url: `https://p.eagate.573.jp/game/popn/popn29/images/p/playdata/popclass${id}.png?0`,
    name: `popclass${id}.png`,
  })));
  let downloadedIcons = 0;
  for (const icon of officialIcons) {
    log(`Status icon: ${icon.name}`);
    try {
      const output = path.join(officialIconRoot, icon.name);
      fs.mkdirSync(path.dirname(output), { recursive: true });
      await downloadFile(icon.url, output);
      downloadedIcons++;
    } catch (error) {
      log(`WARN: official status icon ${icon.name} was not downloaded (${String(error)}).`);
    }
  }
  log(`Official player-data icons: ${downloadedIcons}/${officialIcons.length} cached locally.`);

  const extractIndexedPreview = async (sourceName: string, outputName: string, prefix: string, label: string) => {
    const source = path.join(path.dirname(path.dirname(ifsDirectory)), `${sourceName}.ifs`);
    const output = path.join(assetRoot, outputName);
    fs.mkdirSync(output, { recursive: true });
    log(`${label}: extracting ${sourceName}.ifs`);
    try {
      extractIfsTextures(source, output);
    } catch (error) { log(`ERROR ${sourceName}.ifs: ${String(error)}`); return []; }
    const result = listPngFiles(output).map((image) => ({ image, match: new RegExp(`^${prefix}(\\d{4})\\.png$`).exec(path.basename(image)) }))
      .filter((entry): entry is { image: string; match: RegExpExecArray } => entry.match !== null)
      .map((entry) => ({ id: Number(entry.match[1]), image: `${outputName}/${path.relative(output, entry.image).replace(/\\/g, '/')}`, label: `${label} ${entry.match[1]}` }))
      .sort((a, b) => a.id - b.id);
    writeJsonAtomically(path.join(output, 'catalog.json'), result);
    return result;
  };
  const sealPreviews = await extractIndexedPreview('deco_sh_s', 'deco_seal_preview', 'deco_sh_s', 'SEAL');
  const seatPreviews = await extractIndexedPreview('deco_se_s', 'deco_seat_preview', 'deco_se_s', 'SEAT');
  if (sealPreviews.length) writeJsonAtomically(path.join(outputRoot, 'catalog.json'), sealPreviews);

  const touchDirectory = path.join(path.dirname(ifsDirectory), 'touch_th');
  const touchOutputRoot = path.join(assetRoot, 'touch_theme');
  const touchCatalog: DecorationAsset[] = [];
  if (fs.existsSync(touchDirectory)) {
    fs.mkdirSync(touchOutputRoot, { recursive: true });
    const touchFiles = fs.readdirSync(touchDirectory)
      .map((name) => ({ name, match: /^touch_th(\d{4})\.ifs$/i.exec(name) }))
      .filter((entry): entry is { name: string; match: RegExpExecArray } => entry.match !== null)
      .sort((a, b) => Number(a.match[1]) - Number(b.match[1]));
    for (const { name, match } of touchFiles) {
      await yieldToServer();
      const id = Number(match[1]);
      if (fs.existsSync(path.join(assetRoot, 'official_box', `touch_th_${assetId(id)}.png`))) {
        log(`THEME: ${name} uses official Box thumbnail.`);
        continue;
      }
      const destination = path.join(touchOutputRoot, `${path.basename(name, '.ifs')}_ifs`);
      log(`THEME: extracting ${name}`);
      fs.mkdirSync(destination, { recursive: true });
      try {
        extractIfsTextures(path.join(touchDirectory, name), destination);
      } catch (error) {
        log(`ERROR ${name}: ${String(error)}`);
        continue;
      }
      const images = listPngFiles(destination).filter((image) => !path.basename(image).startsWith('_canvas_')).sort();
      if (images.length > 0) touchCatalog.push({ id, image: `touch_theme/${path.relative(touchOutputRoot, images[0]).replace(/\\/g, '/')}`, label: `THEME ${id.toString().padStart(4, '0')}` });
    }
  }
  writeJsonAtomically(path.join(touchOutputRoot, 'catalog.json'), touchCatalog);
  const extractPlayAssets = async (folder: string, expression: RegExp, outputName: string, label: string) => {
    const sourceDirectory = path.join(path.dirname(ifsDirectory), folder);
    const outputDirectory = path.join(assetRoot, outputName);
    const result: DecorationAsset[] = [];
    if (!fs.existsSync(sourceDirectory)) return result;
    fs.mkdirSync(outputDirectory, { recursive: true });
    for (const name of fs.readdirSync(sourceDirectory)) {
      await yieldToServer();
      const match = expression.exec(name);
      if (!match) continue;
      const id = Number(match[1]);
      if (fs.existsSync(path.join(assetRoot, 'official_box', `${folder}_${assetId(id)}.png`))) {
        log(`${label}: ${name} uses official Box thumbnail.`);
        continue;
      }
      const destination = path.join(outputDirectory, `${path.basename(name, '.ifs')}_ifs`);
      log(`${label}: extracting ${name}`);
      fs.mkdirSync(destination, { recursive: true });
      try {
        extractIfsTextures(path.join(sourceDirectory, name), destination);
      } catch (error) { log(`ERROR ${name}: ${String(error)}`); continue; }
      const images = listPngFiles(destination).filter((image) => !path.basename(image).startsWith('_canvas_')).sort();
      if (images.length) result.push({ id, image: `${outputName}/${path.relative(outputDirectory, images[0]).replace(/\\/g, '/')}`, label: `${label} ${id}` });
    }
    result.sort((a, b) => a.id - b.id);
    writeJsonAtomically(path.join(outputDirectory, 'catalog.json'), result);
    return result;
  };
  const covers = await extractPlayAssets('cover', /^cover(\d{4})\.ifs$/i, 'lane_cover', 'COVER');
  const stages = await extractPlayAssets('stage_bk', /^stage_bk(\d{4})\.ifs$/i, 'stage_back', 'STAGE');
  const highlights = await extractPlayAssets('hi_light', /^hi_light(\d{4})\.ifs$/i, 'highlight', 'HIGHLIGHT');

  const catalogRoot = path.join(assetRoot, 'catalog');
  fs.mkdirSync(catalogRoot, { recursive: true });
  const musicFiles = findCatalogXml(gameRoot, ['musicdb', 'custom_musicdb']);
  const charaFiles = findCatalogXml(gameRoot, ['charadb', 'custom_charadb']);
  const dllMusicCatalog = extractM39MusicCatalog(gameRoot);
  const xmlMusicCatalog = parseMusicCatalog(musicFiles);
  const dllLevels = new Map(dllMusicCatalog.map((entry) => [entry.id, entry.levels]));
  const musicCatalog = [...new Map([...dllMusicCatalog, ...xmlMusicCatalog].map((entry) => [entry.id, { ...entry, levels: entry.levels || dllLevels.get(entry.id) }])).values()].sort((a, b) => a.id - b.id);
  const xmlCharacterCatalog = parseCharacterCatalog(charaFiles);
  const dllCharacterCatalog = extractM39CharacterCatalog(gameRoot);
  const characterCatalog = [...new Map([...dllCharacterCatalog, ...xmlCharacterCatalog].map((entry) => [entry.id, entry])).values()].sort((a, b) => a.id - b.id);
  writeJsonAtomically(path.join(catalogRoot, 'music.json'), musicCatalog);

  // The catalog is complete, but extracting every full-body archive consumes
  // a very large amount of disk and time. Cache art only for characters that
  // are actually selected by a local High Cheers profile.
  const currentCharacterIds = new Set<number>();
  for (const profile of await DB.Find<any>(null, { collection: 'params', version: 'v29' })) {
    const id = Number(profile.params?.chara);
    if (Number.isInteger(id) && id >= 0) currentCharacterIds.add(id);
  }
  const selectedCharacters = characterCatalog.filter((character) => currentCharacterIds.has(character.id));
  log(`Character art: ${selectedCharacters.length}/${characterCatalog.length} currently selected profile character(s).`);

  const characterOutput = path.join(catalogRoot, 'character');
  fs.mkdirSync(characterOutput, { recursive: true });
  const iconImages = new Map<string, string>();
  const iconSource = path.join(gameRoot, 'plain_data', 'tex', 'system', 'icon.ifs');
  if (fs.existsSync(iconSource)) {
    const iconTemporary = path.join(characterOutput, '_icon_ifs');
    fs.mkdirSync(iconTemporary, { recursive: true });
    try {
      extractIfsTextures(iconSource, iconTemporary);
      for (const image of listPngFiles(iconTemporary)) iconImages.set(path.basename(image).toLowerCase(), image);
    } catch (error) { log(`ERROR character icon archive: ${String(error)}`); }
  }
  for (const character of selectedCharacters) {
    await yieldToServer();
    log(`CHARACTER ${character.id}: ${character.name}`);
    const icon = character.icon ? iconImages.get(`${character.icon}.png`.toLowerCase()) : undefined;
    if (icon) {
      const output = path.join(characterOutput, `icon-${character.id}.png`);
      fs.copyFileSync(icon, output);
      character.iconImage = `catalog/character/icon-${character.id}.png`;
    }
    const source = findCharacterIfs(gameRoot, character.folder || '');
    if (!source) continue;
    const temporary = path.join(characterOutput, `_ifs_${character.id}`);
    fs.mkdirSync(temporary, { recursive: true });
    try {
      extractIfsTextures(source, temporary);
      const images = listPngFiles(temporary).filter((image) => !path.basename(image).startsWith('_canvas_'));
      if (images.length) {
        const output = path.join(characterOutput, `${character.id}.png`);
        fs.copyFileSync(images.sort((a, b) => fs.statSync(b).size - fs.statSync(a).size)[0], output);
        character.image = `catalog/character/${character.id}.png`;
      }
    } catch (error) { log(`ERROR character ${character.id} (${path.basename(source)}): ${String(error)}`); }
  }
  // PLAY SHARE cards: song banners, result characters and result screen parts, prepared here once
  const playShare = await preparePlayShare(gameRoot, characterCatalog, log);
  // a character picked after this update has no full art above: it gets its PLAY SHARE result picture
  for (const character of characterCatalog) {
    if (character.image || !/^[\w-]+$/.test(String(character.folder || ''))) continue;
    const picture = [`playshare/ha/${character.folder}.png`, `playshare/pose/${character.folder}-goo.png`]
      .find((relative) => fs.existsSync(path.join(assetRoot, relative)));
    if (picture) character.image = picture;
  }
  writeJsonAtomically(path.join(catalogRoot, 'character.json'), characterCatalog);
  if (dllMusicCatalog.length) log(`Catalog: extracted ${dllMusicCatalog.length} base songs directly from modules\\popn.dll.`);
  else log('ERROR: Could not identify the M39 music table in modules\\popn.dll. No guessed song catalog was written.');
  if (musicFiles.length) log(`Catalog: merged ${xmlMusicCatalog.length} song override entries from ${musicFiles.map((file) => path.basename(file)).join(', ')}.`);
  if (dllCharacterCatalog.length) log(`Catalog: extracted ${dllCharacterCatalog.length} base characters directly from modules\\popn.dll.`);
  else log('ERROR: Could not identify the M39 character table in modules\\popn.dll. No guessed character catalog was written.');
  if (charaFiles.length) log(`Catalog: merged ${xmlCharacterCatalog.length} character override entries from ${charaFiles.map((file) => path.basename(file)).join(', ')}.`);
  log(`Done: ${sealPreviews.length} seal previews, ${seatPreviews.length} seat previews, ${touchCatalog.length} touch themes, ${covers.length + stages.length + highlights.length} play assets.`);
  return ({ status: 'ok', decorations: sealPreviews.length, seats: seatPreviews.length, touchThemes: touchCatalog.length, playAssets: covers.length + stages.length + highlights.length, songs: musicCatalog.length, characters: characterCatalog.length, playShareBanners: playShare.songs, playShareCharacters: playShare.characters });
};
