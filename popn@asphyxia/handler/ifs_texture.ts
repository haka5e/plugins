// Node built-ins, declared here because the developer mode (--dev) type-checks plugins without Node's
// type definitions. The declarations are local to this file.
declare const require: any;
declare const Buffer: any;
declare type Buffer = any;
declare const process: any;
declare const BigInt: any;
const crypto = require('crypto');
declare const setImmediate: any;
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

type KNode = {
  name: string;
  type: number;
  attrs: Record<string, string>;
  values: Array<number | string>;
  valueOffset?: number;
  children: KNode[];
  parent?: KNode;
};

type KFormat = { size: number; count: number; signed?: boolean; float?: boolean };

const SIX_BIT = '0123456789:ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz';
const K_FORMATS: Record<number, KFormat> = {
  1: { size: 0, count: 0 }, 2: { size: 1, count: 1, signed: true }, 3: { size: 1, count: 1 },
  4: { size: 2, count: 1, signed: true }, 5: { size: 2, count: 1 }, 6: { size: 4, count: 1, signed: true }, 7: { size: 4, count: 1 },
  8: { size: 8, count: 1, signed: true }, 9: { size: 8, count: 1 }, 10: { size: 1, count: -1 }, 11: { size: 1, count: -1 },
  12: { size: 4, count: 1 }, 13: { size: 4, count: 1 }, 14: { size: 4, count: 1, float: true }, 15: { size: 8, count: 1, float: true },
  16: { size: 1, count: 2, signed: true }, 17: { size: 1, count: 2 }, 18: { size: 2, count: 2, signed: true }, 19: { size: 2, count: 2 },
  20: { size: 4, count: 2, signed: true }, 21: { size: 4, count: 2 }, 22: { size: 8, count: 2, signed: true }, 23: { size: 8, count: 2 },
  24: { size: 4, count: 2, float: true }, 25: { size: 8, count: 2, float: true },
  26: { size: 1, count: 3, signed: true }, 27: { size: 1, count: 3 }, 28: { size: 2, count: 3, signed: true }, 29: { size: 2, count: 3 },
  30: { size: 4, count: 3, signed: true }, 31: { size: 4, count: 3 }, 32: { size: 8, count: 3, signed: true }, 33: { size: 8, count: 3 },
  34: { size: 4, count: 3, float: true }, 35: { size: 8, count: 3, float: true },
  36: { size: 1, count: 4, signed: true }, 37: { size: 1, count: 4 }, 38: { size: 2, count: 4, signed: true }, 39: { size: 2, count: 4 },
  40: { size: 4, count: 4, signed: true }, 41: { size: 4, count: 4 }, 42: { size: 8, count: 4, signed: true }, 43: { size: 8, count: 4 },
  44: { size: 4, count: 4, float: true }, 45: { size: 8, count: 4, float: true },
  48: { size: 1, count: 16, signed: true }, 49: { size: 1, count: 16 }, 50: { size: 2, count: 8, signed: true }, 51: { size: 2, count: 8 },
  52: { size: 1, count: 1, signed: true }, 53: { size: 1, count: 2, signed: true }, 54: { size: 1, count: 3, signed: true },
  55: { size: 1, count: 4, signed: true }, 56: { size: 1, count: 16, signed: true },
};

const align4 = (value: number): number => (value + 3) & ~3;

const readKBin = (input: Buffer): KNode => {
  if (input.length < 12 || input[0] !== 0xa0 || (input[1] !== 0x42 && input[1] !== 0x45)) throw new Error('Invalid binary XML');
  const compressed = input[1] === 0x42;
  let nodeOffset = 8;
  const nodeEnd = input.readUInt32BE(4) + 8;
  let dataOffset = nodeEnd + 4;
  let byteOffset = nodeEnd;
  let wordOffset = nodeEnd;
  const root: KNode = { name: '$root', type: 1, attrs: {}, values: [], children: [] };
  let current = root;

  const readName = (): string => {
    if (!compressed) {
      const length = (input[nodeOffset++] & ~64) + 1;
      const value = input.toString('latin1', nodeOffset, nodeOffset + length);
      nodeOffset += length;
      return value;
    }
    const length = input[nodeOffset++];
    const byteLength = Math.ceil(length * 6 / 8);
    let bits = BigInt(0);
    for (let index = 0; index < byteLength; index++) bits = (bits << BigInt(8)) | BigInt(input[nodeOffset++]);
    const padding = (8 - (length * 6 % 8)) % 8;
    bits >>= BigInt(padding);
    const chars = new Array<string>(length);
    for (let index = length - 1; index >= 0; index--) { chars[index] = SIX_BIT[Number(bits & BigInt(63))]; bits >>= BigInt(6); }
    return chars.join('');
  };
  const readNumber = (offset: number, format: KFormat): number => {
    if (format.float) return format.size === 4 ? input.readFloatBE(offset) : input.readDoubleBE(offset);
    if (format.size === 1) return format.signed ? input.readInt8(offset) : input.readUInt8(offset);
    if (format.size === 2) return format.signed ? input.readInt16BE(offset) : input.readUInt16BE(offset);
    if (format.size === 4) return format.signed ? input.readInt32BE(offset) : input.readUInt32BE(offset);
    const value = format.signed ? input.readBigInt64BE(offset) : input.readBigUInt64BE(offset);
    return Number(value);
  };
  const readValues = (format: KFormat, count: number, array: boolean): { values: number[]; offset: number } => {
    const result: number[] = [];
    let offset: number;
    if (array || format.size * count > 2) {
      offset = dataOffset;
      for (let index = 0; index < count; index++) result.push(readNumber(offset + index * format.size, format));
      dataOffset = align4(offset + count * format.size);
      return { values: result, offset };
    }
    if (format.size === 1) {
      if (byteOffset % 4 === 0) byteOffset = dataOffset;
      offset = byteOffset;
      byteOffset += count;
    } else {
      if (wordOffset % 4 === 0) wordOffset = dataOffset;
      offset = wordOffset;
      wordOffset += format.size * count;
    }
    for (let index = 0; index < count; index++) result.push(readNumber(offset + index * format.size, format));
    const trailing = Math.max(byteOffset, wordOffset);
    if (dataOffset < trailing) dataOffset = align4(trailing);
    return { values: result, offset };
  };
  const readString = (): string => {
    const size = input.readInt32BE(dataOffset);
    const start = dataOffset + 4;
    dataOffset = align4(start + size);
    return input.toString('utf8', start, start + Math.max(0, size - 1)).replace(/\0+$/, '');
  };

  while (nodeOffset < nodeEnd) {
    while (nodeOffset < nodeEnd && input[nodeOffset] === 0) nodeOffset++;
    if (nodeOffset >= nodeEnd) break;
    const rawType = input[nodeOffset++];
    const array = (rawType & 64) !== 0;
    const type = rawType & ~64;
    if (type === 190) { if (current.parent) current = current.parent; continue; }
    if (type === 191) break;
    const name = readName();
    if (type === 46) { current.attrs[name] = readString(); continue; }
    const format = K_FORMATS[type];
    if (!format) throw new Error(`Unsupported binary XML node type ${type}`);
    const node: KNode = { name, type, attrs: {}, values: [], children: [], parent: current };
    current.children.push(node);
    current = node;
    if (type === 1) continue;
    let count = format.count;
    let isArray = array;
    if (count === -1) { count = input.readUInt32BE(dataOffset); dataOffset += 4; isArray = true; }
    else if (array) { count *= input.readUInt32BE(dataOffset) / (format.size * format.count); dataOffset += 4; }
    const decoded = readValues(format, count, isArray);
    node.values = decoded.values;
    node.valueOffset = decoded.offset;
  }
  if (root.children.length !== 1) throw new Error('Binary XML has no root node');
  return root.children[0];
};

const fixedName = (name: string): string => {
  let result = name.replace(/_E/g, '.').replace(/__/g, '_');
  if (/^_\d/.test(result)) result = result.slice(1);
  return result;
};

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; }
  return table;
})();
const crc32 = (data: Buffer): number => {
  let crc = 0xffffffff;
  for (const byte of data) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
};
const pngChunk = (name: string, data: Buffer): Buffer => {
  const type = Buffer.from(name, 'ascii');
  const header = Buffer.alloc(8); header.writeUInt32BE(data.length, 0); type.copy(header, 4);
  const checksum = Buffer.alloc(4); checksum.writeUInt32BE(crc32(Buffer.concat([type, data])), 0);
  return Buffer.concat([header, data, checksum]);
};
const encodePng = (width: number, height: number, rgba: Buffer): Buffer => {
  const scanlines = Buffer.alloc(height * (width * 4 + 1));
  for (let y = 0; y < height; y++) rgba.copy(scanlines, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), pngChunk('IHDR', ihdr), pngChunk('IDAT', zlib.deflateSync(scanlines)), pngChunk('IEND', Buffer.alloc(0))]);
};

const decodePng = (input: Buffer, expectedWidth: number, expectedHeight: number): { width: number; height: number; rgba: Buffer } => {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (input.length < 33 || !input.subarray(0, 8).equals(signature)) throw new Error('The cropped image is not a valid PNG.');
  let width = 0;
  let height = 0;
  let ended = false;
  const idat: Buffer[] = [];
  for (let offset = 8; offset + 12 <= input.length;) {
    const size = input.readUInt32BE(offset);
    const type = input.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + size;
    if (dataEnd + 4 > input.length) throw new Error('The cropped PNG is truncated.');
    const chunkData = input.subarray(dataStart, dataEnd);
    const expectedCrc = input.readUInt32BE(dataEnd);
    if (crc32(Buffer.concat([Buffer.from(type, 'ascii'), chunkData])) !== expectedCrc) throw new Error('The cropped PNG checksum is invalid.');
    if (type === 'IHDR') {
      if (size !== 13 || width !== 0 || height !== 0) throw new Error('The cropped PNG header is invalid.');
      width = chunkData.readUInt32BE(0);
      height = chunkData.readUInt32BE(4);
      if (width !== expectedWidth || height !== expectedHeight) throw new Error('The cropped image has an invalid pixel size.');
      if (chunkData[8] !== 8 || chunkData[9] !== 6 || chunkData[10] !== 0 || chunkData[11] !== 0 || chunkData[12] !== 0) {
        throw new Error('The cropped PNG must use 8-bit RGBA pixels without interlacing.');
      }
    } else if (type === 'IDAT') {
      if (width === 0 || height === 0) throw new Error('The cropped PNG chunk order is invalid.');
      idat.push(Buffer.from(chunkData));
    } else if (type === 'IEND') {
      if (size !== 0 || dataEnd + 4 !== input.length) throw new Error('The cropped PNG ending is invalid.');
      ended = true;
    }
    offset = dataEnd + 4;
    if (type === 'IEND') break;
  }
  if (!ended || width <= 0 || height <= 0 || idat.length === 0) throw new Error('The cropped PNG has no image data.');
  const stride = width * 4;
  const expectedSize = height * (stride + 1);
  const filtered = zlib.inflateSync(Buffer.concat(idat), { maxOutputLength: expectedSize } as any);
  if (filtered.length !== expectedSize) throw new Error('The cropped PNG pixel data is invalid.');
  const rgba = Buffer.alloc(width * height * 4);
  const paeth = (a: number, b: number, c: number): number => {
    const estimate = a + b - c;
    const da = Math.abs(estimate - a), db = Math.abs(estimate - b), dc = Math.abs(estimate - c);
    return da <= db && da <= dc ? a : db <= dc ? b : c;
  };
  for (let y = 0; y < height; y++) {
    const filter = filtered[y * (stride + 1)];
    const source = y * (stride + 1) + 1;
    const target = y * stride;
    for (let x = 0; x < stride; x++) {
      const value = filtered[source + x];
      const left = x >= 4 ? rgba[target + x - 4] : 0;
      const above = y > 0 ? rgba[target + x - stride] : 0;
      const upperLeft = y > 0 && x >= 4 ? rgba[target + x - stride - 4] : 0;
      if (filter === 0) rgba[target + x] = value;
      else if (filter === 1) rgba[target + x] = (value + left) & 0xff;
      else if (filter === 2) rgba[target + x] = (value + above) & 0xff;
      else if (filter === 3) rgba[target + x] = (value + Math.floor((left + above) / 2)) & 0xff;
      else if (filter === 4) rgba[target + x] = (value + paeth(left, above, upperLeft)) & 0xff;
      else throw new Error(`Unsupported PNG row filter ${filter}.`);
    }
  }
  return { width, height, rgba };
};

const decompressAvslz = (input: Buffer): Buffer => {
  const output: number[] = [];
  let offset = 0;
  while (offset < input.length) {
    const flag = input[offset++];
    for (let bit = 0; bit < 8; bit++) {
      if ((flag >> bit) & 1) { if (offset >= input.length) throw new Error('Truncated AVSLZ literal'); output.push(input[offset++]); continue; }
      if (offset + 1 >= input.length) throw new Error('Truncated AVSLZ reference');
      const word = input.readUInt16BE(offset); offset += 2;
      const position = word >> 4;
      let length = (word & 15) + 3;
      if (position === 0) return Buffer.from(output);
      if (position > output.length) { const zeros = Math.min(position - output.length, length); for (let index = 0; index < zeros; index++) output.push(0); length -= zeros; }
      for (let index = 0; index < length; index++) output.push(output[output.length - position]);
    }
  }
  throw new Error('AVSLZ stream has no terminator');
};

const color565 = (value: number): [number, number, number] => [Math.round(((value >> 11) & 31) * 255 / 31), Math.round(((value >> 5) & 63) * 255 / 63), Math.round((value & 31) * 255 / 31)];
const decodeDxtColors = (data: Buffer, offset: number, forceFour: boolean): Array<[number, number, number, number]> => {
  const first = data.readUInt16LE(offset), second = data.readUInt16LE(offset + 2);
  const a = color565(first), b = color565(second);
  const colors: Array<[number, number, number, number]> = [[...a, 255], [...b, 255]];
  if (first > second || forceFour) colors.push([Math.round((2 * a[0] + b[0]) / 3), Math.round((2 * a[1] + b[1]) / 3), Math.round((2 * a[2] + b[2]) / 3), 255], [Math.round((a[0] + 2 * b[0]) / 3), Math.round((a[1] + 2 * b[1]) / 3), Math.round((a[2] + 2 * b[2]) / 3), 255]);
  else colors.push([Math.round((a[0] + b[0]) / 2), Math.round((a[1] + b[1]) / 2), Math.round((a[2] + b[2]) / 2), 255], [0, 0, 0, 0]);
  return colors;
};
const decodeDxt = (raw: Buffer, width: number, height: number, dxt5: boolean): Buffer => {
  const data = Buffer.from(raw);
  for (let index = 0; index + 1 < data.length; index += 2) { const byte = data[index]; data[index] = data[index + 1]; data[index + 1] = byte; }
  const rgba = Buffer.alloc(width * height * 4);
  const blockSize = dxt5 ? 16 : 8;
  let offset = 0;
  for (let by = 0; by < height; by += 4) for (let bx = 0; bx < width; bx += 4) {
    if (offset + blockSize > data.length) return rgba;
    let alpha: number[] = new Array(16).fill(255);
    let colorOffset = offset;
    if (dxt5) {
      const a0 = data[offset], a1 = data[offset + 1];
      const palette = [a0, a1];
      if (a0 > a1) for (let i = 1; i <= 6; i++) palette.push(Math.round(((7 - i) * a0 + i * a1) / 7));
      else { for (let i = 1; i <= 4; i++) palette.push(Math.round(((5 - i) * a0 + i * a1) / 5)); palette.push(0, 255); }
      let bits = BigInt(0); for (let i = 0; i < 6; i++) bits |= BigInt(data[offset + 2 + i]) << BigInt(i * 8);
      alpha = alpha.map((_value, i) => palette[Number((bits >> BigInt(i * 3)) & BigInt(7))]);
      colorOffset += 8;
    }
    const colors = decodeDxtColors(data, colorOffset, dxt5);
    const indices = data.readUInt32LE(colorOffset + 4);
    for (let py = 0; py < 4; py++) for (let px = 0; px < 4; px++) {
      const x = bx + px, y = by + py; if (x >= width || y >= height) continue;
      const pixel = py * 4 + px, color = colors[(indices >>> (pixel * 2)) & 3], target = (y * width + x) * 4;
      rgba[target] = color[0]; rgba[target + 1] = color[1]; rgba[target + 2] = color[2]; rgba[target + 3] = dxt5 ? alpha[pixel] : color[3];
    }
    offset += blockSize;
  }
  return rgba;
};

const decodePixels = (format: string, data: Buffer, width: number, height: number): Buffer => {
  const pixels = width * height;
  if (format === 'argb8888rev') {
    const rgba = Buffer.alloc(pixels * 4);
    for (let index = 0; index < pixels; index++) { const source = index * 4; rgba[source] = data[source + 2] || 0; rgba[source + 1] = data[source + 1] || 0; rgba[source + 2] = data[source] || 0; rgba[source + 3] = data[source + 3] || 0; }
    return rgba;
  }
  if (format === 'argb4444') {
    const rgba = Buffer.alloc(pixels * 4);
    for (let index = 0; index < pixels; index++) { const word = index * 2 + 1 < data.length ? data.readUInt16BE(index * 2) : 0; const target = index * 4; rgba[target] = (word & 15) * 17; rgba[target + 1] = ((word >> 8) & 15) * 17; rgba[target + 2] = ((word >> 12) & 15) * 17; rgba[target + 3] = ((word >> 4) & 15) * 17; }
    return rgba;
  }
  if (format === 'dxt1') return decodeDxt(data, width, height, false);
  if (format === 'dxt5') return decodeDxt(data, width, height, true);
  throw new Error(`Unsupported IFS texture format ${format}`);
};

const findChild = (node: KNode, name: string): KNode | undefined => node.children.find((child) => fixedName(child.name) === name);
const walk = function* (node: KNode): IterableIterator<KNode> { yield node; for (const child of node.children) yield* walk(child); };

const validateIfsIntegrity = (input: Buffer, manifestData: Buffer, manifest: KNode, manifestEnd: number): KNode[] => {
  const manifestHash = crypto.createHash('md5').update(manifestData).digest();
  if (!input.subarray(20, 36).equals(manifestHash)) throw new Error('IFS manifest checksum is invalid.');
  const info = findChild(manifest, '_info_');
  const dataSize = info && findChild(info, 'size');
  const dataHash = info && findChild(info, 'md5');
  if (!dataSize || !dataHash || dataHash.values.length !== 16) throw new Error('IFS integrity fields were not found.');
  const data = input.subarray(manifestEnd);
  if (Number(dataSize.values[0]) !== data.length) throw new Error('IFS data size is invalid.');
  const expectedDataHash = Buffer.from(dataHash.values.map(Number));
  if (!crypto.createHash('md5').update(data).digest().equals(expectedDataHash)) throw new Error('IFS data checksum is invalid.');
  const fileNodes = [...walk(manifest)].filter((node) => node.values.length === 3 && node.valueOffset !== undefined);
  for (const node of fileNodes) {
    const offset = Number(node.values[0]);
    const size = Number(node.values[1]);
    if (!Number.isInteger(offset) || !Number.isInteger(size) || offset < 0 || size < 0 || offset + size > data.length) {
      throw new Error(`IFS entry ${fixedName(node.name)} has invalid bounds.`);
    }
  }
  return fileNodes;
};

const align16 = (value: number): number => (value + 15) & ~15;
const writeNodeNumber = (buffer: Buffer, node: KNode, index: number, value: number): void => {
  const format = K_FORMATS[node.type];
  if (!format || node.valueOffset === undefined || format.float) throw new Error(`Unsupported IFS manifest value ${node.name}`);
  const offset = node.valueOffset + index * format.size;
  if (format.size === 1) format.signed ? buffer.writeInt8(value, offset) : buffer.writeUInt8(value, offset);
  else if (format.size === 2) format.signed ? buffer.writeInt16BE(value, offset) : buffer.writeUInt16BE(value, offset);
  else if (format.size === 4) format.signed ? buffer.writeInt32BE(value, offset) : buffer.writeUInt32BE(value, offset);
  else throw new Error(`Unsupported IFS manifest number size ${format.size}`);
  node.values[index] = value;
};

const compressAvslzLiterals = (input: Buffer): Buffer => {
  const completeGroups = Math.floor(input.length / 8);
  const remainder = input.length % 8;
  const compressed = Buffer.alloc(completeGroups * 9 + (remainder ? remainder + 3 : 3));
  let source = 0;
  let target = 0;
  for (let group = 0; group < completeGroups; group++) {
    compressed[target++] = 0xff;
    input.copy(compressed, target, source, source + 8);
    source += 8;
    target += 8;
  }
  compressed[target++] = remainder ? (1 << remainder) - 1 : 0;
  if (remainder) {
    input.copy(compressed, target, source);
    target += remainder;
  }
  compressed.writeUInt16BE(0, target);
  return compressed;
};

const encodeArgb8888Rev = (rgba: Buffer): Buffer => {
  const output = Buffer.allocUnsafe(rgba.length);
  for (let offset = 0; offset < rgba.length; offset += 4) {
    output[offset] = rgba[offset + 2];
    output[offset + 1] = rgba[offset + 1];
    output[offset + 2] = rgba[offset];
    output[offset + 3] = rgba[offset + 3];
  }
  return output;
};

export const replaceIfsTexture = (
  source: string,
  destination: string,
  imageName: string,
  width: number,
  height: number,
  png: Buffer,
): Buffer => {
  const sourcePath = path.resolve(source);
  const destinationPath = path.resolve(destination);
  if ((process.platform === 'win32' ? sourcePath.toLowerCase() : sourcePath) === (process.platform === 'win32' ? destinationPath.toLowerCase() : destinationPath)) {
    throw new Error('Refusing to overwrite the source IFS directly.');
  }
  const decoded = decodePng(png, width, height);
  const rgba = decoded.rgba;
  const input = fs.readFileSync(source);
  if (input.length < 36 || input.readUInt32BE(0) !== 0x6cad8f89 || input.readUInt16BE(4) < 2) {
    throw new Error('Unsupported or invalid IFS file.');
  }
  const manifestEnd = input.readUInt32BE(16);
  if (manifestEnd <= 36 || manifestEnd > input.length) throw new Error('Invalid IFS manifest size.');
  const manifestData = Buffer.from(input.subarray(36, manifestEnd));
  const manifest = readKBin(manifestData);
  const fileNodes = validateIfsIntegrity(input, manifestData, manifest, manifestEnd);
  const tex = findChild(manifest, 'tex');
  if (!tex) throw new Error('IFS texture folder was not found.');

  const files = new Map<string, KNode>();
  for (const node of tex.children) if (node.values.length >= 2) files.set(fixedName(node.name), node);
  const textureListNode = [...files.entries()].find(([name]) => name.endsWith('.xml'))?.[1];
  if (!textureListNode) throw new Error('IFS texture list was not found.');
  const textureListOffset = Number(textureListNode.values[0]);
  const textureListSize = Number(textureListNode.values[1]);
  const textureList = readKBin(input.subarray(manifestEnd + textureListOffset, manifestEnd + textureListOffset + textureListSize));

  let format = '';
  let compress = textureList.attrs.compress || '';
  let actualWidth = 0;
  let actualHeight = 0;
  for (const texture of textureList.children) {
    const image = texture.children.find((node) => node.name === 'image' && node.attrs.name === imageName);
    if (!image) continue;
    const imgrect = findChild(image, 'imgrect')?.values.map(Number);
    if (!imgrect || imgrect.length < 4) throw new Error('IFS texture dimensions were not found.');
    format = texture.attrs.format || '';
    actualWidth = Math.floor((imgrect[1] - imgrect[0]) / 2);
    actualHeight = Math.floor((imgrect[3] - imgrect[2]) / 2);
    break;
  }
  if (actualWidth !== width || actualHeight !== height) throw new Error(`IFS texture size is ${actualWidth} x ${actualHeight}, not ${width} x ${height}.`);
  if (format !== 'argb8888rev') throw new Error(`Unsupported writable IFS texture format ${format || 'unknown'}.`);

  const packedName = crypto.createHash('md5').update(Buffer.from(imageName, 'utf8')).digest('hex');
  const targetNode = files.get(packedName) || files.get(`_${packedName}`);
  if (!targetNode) throw new Error(`IFS texture ${imageName} was not found.`);
  const targetOffset = Number(targetNode.values[0]);
  const targetSize = Number(targetNode.values[1]);
  const raw = encodeArgb8888Rev(rgba);
  let packed = raw;
  if (compress === 'avslz') {
    const compressed = compressAvslzLiterals(raw);
    const header = Buffer.alloc(8);
    header.writeUInt32BE(raw.length, 0);
    header.writeUInt32BE(compressed.length, 4);
    packed = Buffer.concat([header, compressed]);
  } else if (compress) {
    throw new Error(`Unsupported IFS texture compression ${compress}.`);
  }

  const originalData = input.subarray(manifestEnd);
  const nextOffset = fileNodes
    .map((node) => Number(node.values[0]))
    .filter((offset) => offset > targetOffset)
    .sort((a, b) => a - b)[0] ?? align16(targetOffset + targetSize);
  if (targetOffset < 0 || targetSize < 0 || nextOffset < targetOffset + targetSize || nextOffset > originalData.length) {
    throw new Error('IFS texture entry has invalid bounds.');
  }
  const padding = Buffer.alloc(align16(packed.length) - packed.length);
  const replacement = Buffer.concat([packed, padding]);
  const oldSpan = nextOffset - targetOffset;
  const delta = replacement.length - oldSpan;
  const data = Buffer.concat([
    originalData.subarray(0, targetOffset),
    replacement,
    originalData.subarray(nextOffset),
  ]);

  writeNodeNumber(manifestData, targetNode, 1, packed.length);
  for (const node of fileNodes) {
    const offset = Number(node.values[0]);
    if (node !== targetNode && offset >= nextOffset) writeNodeNumber(manifestData, node, 0, offset + delta);
  }
  const info = findChild(manifest, '_info_');
  const dataSize = info && findChild(info, 'size');
  const dataHash = info && findChild(info, 'md5');
  if (!dataSize || !dataHash || dataHash.valueOffset === undefined || dataHash.values.length !== 16) {
    throw new Error('IFS integrity fields were not found.');
  }
  writeNodeNumber(manifestData, dataSize, 0, data.length);
  crypto.createHash('md5').update(data).digest().copy(manifestData, dataHash.valueOffset);

  const header = Buffer.from(input.subarray(0, 36));
  crypto.createHash('md5').update(manifestData).digest().copy(header, 20);
  fs.writeFileSync(destination, Buffer.concat([header, manifestData, data]));
  return encodePng(width, height, rgba);
};

export const extractIfsTextures = (source: string, outputRoot: string): string[] =>
  extractIfsTexturesFromBuffer(fs.readFileSync(source), path.basename(source, path.extname(source)), outputRoot);

/** As extractIfsTextures, for an IFS already in memory (`stem` names the output folder: <stem>_ifs). */
export const extractIfsTexturesFromBuffer = (input: Buffer, stem: string, outputRoot: string): string[] => {
  if (stem.includes('/') || stem.includes('\\') || stem.includes('\0')) throw new Error('IFS name contains an invalid path.');
  if (input.length < 36 || input.readUInt32BE(0) !== 0x6cad8f89 || input.readUInt16BE(4) < 2) throw new Error('Unsupported or invalid IFS file');
  const manifestEnd = input.readUInt32BE(16);
  if (manifestEnd <= 36 || manifestEnd > input.length) throw new Error('Invalid IFS manifest size');
  const manifestData = input.subarray(36, manifestEnd);
  const manifest = readKBin(manifestData);
  validateIfsIntegrity(input, manifestData, manifest, manifestEnd);
  const tex = findChild(manifest, 'tex');
  if (!tex) return [];
  const files = new Map<string, { offset: number; size: number }>();
  for (const entry of tex.children) if (entry.values.length >= 2) files.set(fixedName(entry.name), { offset: Number(entry.values[0]), size: Number(entry.values[1]) });
  const textureListEntry = [...files.entries()].find(([name]) => name.endsWith('.xml'));
  if (!textureListEntry) throw new Error('IFS texture list was not found');
  const textureListData = input.subarray(manifestEnd + textureListEntry[1].offset, manifestEnd + textureListEntry[1].offset + textureListEntry[1].size);
  const textureList = readKBin(textureListData);
  const compress = textureList.attrs.compress || '';
  const outputDirectory = path.join(outputRoot, `${stem}_ifs`);
  fs.mkdirSync(outputDirectory, { recursive: true });
  const outputs: string[] = [];
  for (const texture of textureList.children) {
    const format = texture.attrs.format;
    for (const image of texture.children.filter((node) => node.name === 'image')) {
      const imageName = image.attrs.name;
      const manifestName = crypto.createHash('md5').update(Buffer.from(imageName, 'utf8')).digest('hex');
      const entry = files.get(manifestName) || files.get(`_${manifestName}`);
      const imgrect = findChild(image, 'imgrect')?.values.map(Number);
      if (!entry || !imageName || !imgrect || imgrect.length < 4) continue;
      if (imageName.includes('/') || imageName.includes('\\') || imageName.includes('\0')) throw new Error('IFS texture name contains an invalid path.');
      let data = input.subarray(manifestEnd + entry.offset, manifestEnd + entry.offset + entry.size);
      if (compress === 'avslz') {
        if (data.length < 8) throw new Error(`Invalid AVSLZ texture ${imageName}`);
        const uncompressed = data.readUInt32BE(0), compressed = data.readUInt32BE(4);
        if (uncompressed > 64 * 1024 * 1024) throw new Error(`AVSLZ texture ${imageName} is too large.`);
        if (data.length === compressed + 8) { data = decompressAvslz(data.subarray(8)); if (data.length !== uncompressed) throw new Error(`AVSLZ size mismatch for ${imageName}`); }
        else data = Buffer.concat([data.subarray(8), data.subarray(0, 8)]);
      }
      const width = Math.floor((imgrect[1] - imgrect[0]) / 2), height = Math.floor((imgrect[3] - imgrect[2]) / 2);
      if (width <= 0 || height <= 0 || width > 8192 || height > 8192 || width * height > 16 * 1024 * 1024) throw new Error(`IFS texture ${imageName} has invalid dimensions.`);
      const output = path.resolve(outputDirectory, `${imageName}.png`);
      if (!output.startsWith(`${path.resolve(outputDirectory)}${path.sep}`)) throw new Error('IFS texture output path is invalid.');
      fs.writeFileSync(output, encodePng(width, height, decodePixels(format, data, width, height)));
      outputs.push(output);
    }
  }
  return outputs;
};

export interface IfsEntry {
  name: string;
  /** absolute offset in the archive file */
  offset: number;
  size: number;
}

/**
 * Lists the files of an IFS archive from its manifest only, without reading the data. Large archives
 * (the song banners, kc_jka.ifs, are 254 MB; the result screen characters, ha_chara_23_jka.ifs, 1 GB) hold
 * one small IFS per song or character, so a single one can be taken out without reading the rest.
 */
export const listIfsEntries = (source: string): IfsEntry[] => {
  const fd = fs.openSync(source, 'r');
  try {
    const head = Buffer.alloc(36);
    if (fs.readSync(fd, head, 0, 36, 0) !== 36 || head.readUInt32BE(0) !== 0x6cad8f89) throw new Error('Unsupported or invalid IFS file');
    const manifestEnd = head.readUInt32BE(16);
    const total = fs.fstatSync(fd).size;
    if (manifestEnd <= 36 || manifestEnd > total || manifestEnd > 64 * 1024 * 1024) throw new Error('Invalid IFS manifest size');
    const manifestData = Buffer.alloc(manifestEnd - 36);
    fs.readSync(fd, manifestData, 0, manifestData.length, 36);
    const manifest = readKBin(manifestData);
    const entries: IfsEntry[] = [];
    for (const node of walk(manifest)) {
      if (node.values.length !== 3 || node.valueOffset === undefined) continue;
      const offset = manifestEnd + Number(node.values[0]), size = Number(node.values[1]);
      if (!Number.isInteger(offset) || !Number.isInteger(size) || size < 0 || offset + size > total) continue;
      entries.push({ name: fixedName(node.name), offset, size });
    }
    return entries;
  } finally {
    fs.closeSync(fd);
  }
};

/** Lets the server answer other requests (WebUI, the game) before going on with a long job. */
export const yieldToServer = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

/** As forEachIfsEntry, giving the server a turn after every file. */
export const forEachIfsEntryAsync = async (source: string, want: (name: string) => boolean, visit: (name: string, data: Buffer) => void): Promise<number> => {
  const entries = listIfsEntries(source).filter((entry) => entry.size > 0 && entry.size <= 256 * 1024 * 1024 && want(entry.name));
  const fd = fs.openSync(source, 'r');
  try {
    for (const entry of entries) {
      const data = Buffer.alloc(entry.size);
      fs.readSync(fd, data, 0, entry.size, entry.offset);
      visit(entry.name, data);
      await yieldToServer();
    }
  } finally {
    fs.closeSync(fd);
  }
  return entries.length;
};

/**
 * Reads the files of an archive that `want` picks, one at a time, reading the manifest once (the song banner
 * archive holds about 2,400 small IFS files). `visit` gets each file's name and data.
 */
export const forEachIfsEntry = (source: string, want: (name: string) => boolean, visit: (name: string, data: Buffer) => void): number => {
  const entries = listIfsEntries(source).filter((entry) => entry.size > 0 && entry.size <= 256 * 1024 * 1024 && want(entry.name));
  const fd = fs.openSync(source, 'r');
  try {
    for (const entry of entries) {
      const data = Buffer.alloc(entry.size);
      fs.readSync(fd, data, 0, entry.size, entry.offset);
      visit(entry.name, data);
    }
  } finally {
    fs.closeSync(fd);
  }
  return entries.length;
};
