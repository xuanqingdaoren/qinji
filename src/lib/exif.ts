import { invoke } from "@tauri-apps/api/core";
import heic2any from "heic2any";

/** 读取照片实际拍摄时间：优先 EXIF，其次文件名中的日期时间，最后回退到文件时间。 */
export async function readImageTime(file: File): Promise<number> {
  const name = file.name || "";
  const type = (file.type || "").toLowerCase();
  let heic = false;
  try {
    heic = await isHeicFile(file);
  } catch {
    heic = false;
  }

  if (heic) {
    if (canUseNativeHeic) {
      try {
        const nativeTime = await readHeicTimeNative(file);
        if (nativeTime) return nativeTime;
      } catch {
        // 原生读取失败时继续尝试 JS 解析
      }
    }
    try {
      const parsed = await readHeicExifTime(file);
      if (parsed) return parsed;
    } catch {
      // 继续尝试文件名时间
    }
  } else if (type === "image/jpeg" || /\.jpe?g$/i.test(name)) {
    try {
      // 只读取文件头部，避免大图整份载入内存导致卡顿或失败
      const buffer = await file.slice(0, 512 * 1024).arrayBuffer();
      const parsed = readJpegExifTime(buffer);
      if (parsed) return parsed;
    } catch {
      // EXIF 读取失败时使用文件名或文件时间
    }
  } else if (type === "image/png" || /\.png$/i.test(name)) {
    try {
      const buffer = await file.slice(0, 512 * 1024).arrayBuffer();
      const parsed = readPngExifTime(buffer);
      if (parsed) return parsed;
    } catch {
      // 继续尝试文件名时间
    }
  }

  const fromName = parseFilenameTime(name);
  if (fromName) return fromName;
  return file.lastModified || Date.now();
}

function fourCC(view: DataView, offset: number): string {
  return String.fromCharCode(
    view.getUint8(offset),
    view.getUint8(offset + 1),
    view.getUint8(offset + 2),
    view.getUint8(offset + 3),
  );
}

function readJpegExifTime(buffer: ArrayBuffer): number | null {
  const view = new DataView(buffer);
  if (view.byteLength < 4 || view.getUint16(0, false) !== 0xffd8) return null;

  let offset = 2;
  while (offset + 4 <= view.byteLength) {
    if (view.getUint8(offset) !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = view.getUint8(offset + 1);
    if (marker === 0xd8 || marker === 0xd9) {
      offset += 2;
      continue;
    }
    if (offset + 4 > view.byteLength) break;
    const size = view.getUint16(offset + 2, false);
    if (size < 2) break;

    if (marker === 0xe1 && offset + 10 <= view.byteLength) {
      const header = String.fromCharCode(
        view.getUint8(offset + 4),
        view.getUint8(offset + 5),
        view.getUint8(offset + 6),
        view.getUint8(offset + 7),
      );
      if (header === "Exif") {
        const tiffStart = offset + 10;
        const value = readTiffTime(view, tiffStart);
        if (value) return value;
      }
    }
    offset += 2 + size;
  }
  return null;
}

function readPngExifTime(buffer: ArrayBuffer): number | null {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  if (bytes.length < 8) return null;
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let index = 0; index < signature.length; index += 1) {
    if (bytes[index] !== signature[index]) return null;
  }
  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const length = view.getUint32(offset, false);
    const chunkType = fourCC(view, offset + 4);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > bytes.length) break;
    if (chunkType === "eXIf") {
      let tiffStart = dataStart;
      if (
        length >= 6 &&
        bytes[dataStart] === 0x45 &&
        bytes[dataStart + 1] === 0x78 &&
        bytes[dataStart + 2] === 0x69 &&
        bytes[dataStart + 3] === 0x66
      ) {
        tiffStart = dataStart + 6;
      }
      return readTiffTime(view, tiffStart);
    }
    if (chunkType === "IEND") break;
    offset = dataEnd + 4;
  }
  return null;
}

function readTiffTime(view: DataView, start: number): number | null {
  if (start + 8 > view.byteLength) return null;
  const endian = view.getUint16(start, false);
  if (endian !== 0x4949 && endian !== 0x4d4d) return null;
  const little = endian === 0x4949;

  const getU16 = (offset: number) => view.getUint16(offset, little);
  const getU32 = (offset: number) => view.getUint32(offset, little);

  const ifd0 = start + getU32(start + 4);
  let exifIfd = 0;
  let fallback = "";
  let originalInIfd0 = "";
  let dateTimeOffset = "";
  let originalOffset = "";
  let digitizedOffset = "";
  let dateTimeSubSec = "";
  let originalSubSec = "";
  let digitizedSubSec = "";

  const readAscii = (entryOffset: number): string => {
    const count = getU32(entryOffset + 4);
    const valueOffset = count > 4 ? start + getU32(entryOffset + 8) : entryOffset + 8;
    let text = "";
    for (let index = 0; index < count && valueOffset + index < view.byteLength; index += 1) {
      const code = view.getUint8(valueOffset + index);
      if (code === 0) break;
      text += String.fromCharCode(code);
    }
    return text.trim();
  };

  const readIfd = (ifdStart: number, handle: (tag: number, entry: number) => void) => {
    if (ifdStart + 2 > view.byteLength) return;
    const count = getU16(ifdStart);
    for (let index = 0; index < count; index += 1) {
      const entry = ifdStart + 2 + index * 12;
      if (entry + 12 > view.byteLength) return;
      handle(getU16(entry), entry);
    }
  };

  const readTimeTags = (tag: number, entry: number) => {
    if (tag === 0x0132) fallback = readAscii(entry);
    if (tag === 0x9003) originalInIfd0 = readAscii(entry);
    if (tag === 0x9004 && !originalInIfd0) originalInIfd0 = readAscii(entry);
    if (tag === 0x9010) dateTimeOffset = readAscii(entry);
    if (tag === 0x9011) originalOffset = readAscii(entry);
    if (tag === 0x9012) digitizedOffset = readAscii(entry);
    if (tag === 0x9290) dateTimeSubSec = readAscii(entry);
    if (tag === 0x9291) originalSubSec = readAscii(entry);
    if (tag === 0x9292) digitizedSubSec = readAscii(entry);
  };

  readIfd(ifd0, (tag, entry) => {
    if (tag === 0x8769) exifIfd = start + getU32(entry + 8);
    readTimeTags(tag, entry);
  });

  if (exifIfd) {
    let original = "";
    let digitized = "";
    readIfd(exifIfd, (tag, entry) => {
      if (tag === 0x9003) original = readAscii(entry);
      if (tag === 0x9004) digitized = readAscii(entry);
      readTimeTags(tag, entry);
    });
    if (original) {
      const parsed = parseExifDate(original, originalOffset || digitizedOffset, originalSubSec);
      if (parsed) return parsed;
    }
    if (digitized) {
      const parsed = parseExifDate(digitized, digitizedOffset, digitizedSubSec);
      if (parsed) return parsed;
    }
  }

  const direct = originalInIfd0 || fallback;
  const directOffset = originalInIfd0 ? originalOffset || digitizedOffset : dateTimeOffset;
  const directSubSec = originalInIfd0 ? originalSubSec : dateTimeSubSec;
  return parseExifDate(direct, directOffset, directSubSec);
}

function parseExifDate(value: string, offset?: string, subSec?: string): number | null {
  const match = value.match(
    /^(\d{4})[:\-](\d{2})[:\-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})/,
  );
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  if (
    year < 1900 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour > 23 ||
    minute > 59 ||
    second > 60
  ) {
    return null;
  }
  const check = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  const ms =
    subSec && /^\d+$/.test(subSec.trim())
      ? Number(subSec.trim().slice(0, 3).padEnd(3, "0"))
      : 0;
  const normalizedOffset = offset?.trim().match(/^([+-])(\d{2}):?(\d{2})$/);
  if (normalizedOffset) {
    const sign = normalizedOffset[1] === "-" ? -1 : 1;
    const offsetMinutes = sign * (Number(normalizedOffset[2]) * 60 + Number(normalizedOffset[3]));
    const ts = Date.UTC(year, month - 1, day, hour, minute, second, ms) - offsetMinutes * 60000;
    return Number.isFinite(ts) ? ts : null;
  }
  const date = new Date(year, month - 1, day, hour, minute, second, ms);
  const ts = date.getTime();
  return Number.isFinite(ts) ? ts : null;
}

function parseFilenameTime(name: string): number | null {
  if (!name) return null;
  const patterns = [
    /(20\d{2})[_.\-](\d{2})[_.\-](\d{2})[ _\-T](\d{2})[_.\-:](\d{2})[_.\-:](\d{2})/,
    /(20\d{2})(\d{2})(\d{2})[ _\-](\d{2})(\d{2})(\d{2})/,
  ];
  for (const pattern of patterns) {
    const match = name.match(pattern);
    if (!match) continue;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const hour = Number(match[4]);
    const minute = Number(match[5]);
    const second = Number(match[6]);
    if (
      year < 1900 ||
      month < 1 ||
      month > 12 ||
      day < 1 ||
      day > 31 ||
      hour > 23 ||
      minute > 59 ||
      second > 60
    ) {
      continue;
    }
    const date = new Date(year, month - 1, day, hour, minute, second);
    if (date.getMonth() !== month - 1 || date.getDate() !== day) continue;
    const ts = date.getTime();
    if (Number.isFinite(ts)) return ts;
  }
  return null;
}

interface IsoBox {
  type: string;
  start: number;
  contentStart: number;
  end: number;
}

function readIsoBox(view: DataView, offset: number, limit: number): IsoBox | null {
  if (offset + 8 > limit) return null;
  let size = view.getUint32(offset, false);
  const type = fourCC(view, offset + 4);
  let headerSize = 8;
  if (size === 1) {
    if (offset + 16 > limit) return null;
    const high = view.getUint32(offset + 8, false);
    const low = view.getUint32(offset + 12, false);
    size = high * 4294967296 + low;
    headerSize = 16;
  } else if (size === 0) {
    size = limit - offset;
  }
  if (size < headerSize || offset + size > limit) return null;
  return {
    type,
    start: offset,
    contentStart: offset + headerSize,
    end: offset + size,
  };
}

async function findHeicMeta(
  file: File,
): Promise<{ buffer: ArrayBuffer; meta: IsoBox; metaOffset: number } | null> {
  const fileSize = file.size;
  let offset = 0;
  for (let guard = 0; guard < 32 && offset + 8 <= fileSize; guard += 1) {
    const head = await file.slice(offset, Math.min(fileSize, offset + 16)).arrayBuffer();
    const view = new DataView(head);
    let size = view.getUint32(0, false);
    const type = fourCC(view, 4);
    let headerSize = 8;
    if (size === 1) {
      if (head.byteLength < 16) return null;
      size = view.getUint32(8, false) * 4294967296 + view.getUint32(12, false);
      headerSize = 16;
    } else if (size === 0) {
      size = fileSize - offset;
    }
    if (size < headerSize) return null;
    if (type === "meta") {
      const end = Math.min(fileSize, offset + size);
      if (end - offset > 4 * 1024 * 1024) return null;
      const buffer = await file.slice(offset, end).arrayBuffer();
      const meta = readIsoBox(new DataView(buffer), 0, buffer.byteLength);
      if (!meta) return null;
      return { buffer, meta, metaOffset: offset };
    }
    offset += size;
  }
  return null;
}

interface HeicLocation {
  method: number;
  baseOffset: number;
  extents: Array<{ offset: number; length: number }>;
}

function parseHeicIinf(view: DataView, box: IsoBox, types: Map<number, string>) {
  let pos = box.contentStart;
  if (pos + 4 > box.end) return;
  const version = view.getUint8(pos);
  pos += 4;
  let count = 0;
  if (version === 0) {
    if (pos + 2 > box.end) return;
    count = view.getUint16(pos, false);
    pos += 2;
  } else {
    if (pos + 4 > box.end) return;
    count = view.getUint32(pos, false);
    pos += 4;
  }
  for (let index = 0; index < count && pos + 8 <= box.end; index += 1) {
    const infe = readIsoBox(view, pos, box.end);
    if (!infe) break;
    if (infe.type === "infe") {
      let cursor = infe.contentStart;
      if (cursor + 4 <= infe.end) {
        const infeVersion = view.getUint8(cursor);
        cursor += 4;
        if (infeVersion >= 2) {
          let itemId = 0;
          if (infeVersion === 2) {
            if (cursor + 2 > infe.end) {
              pos = infe.end;
              continue;
            }
            itemId = view.getUint16(cursor, false);
            cursor += 2;
          } else {
            if (cursor + 4 > infe.end) {
              pos = infe.end;
              continue;
            }
            itemId = view.getUint32(cursor, false);
            cursor += 4;
          }
          cursor += 2;
          if (cursor + 4 <= infe.end) {
            types.set(itemId, fourCC(view, cursor));
          }
        }
      }
    }
    pos = infe.end;
  }
}

function parseHeicIloc(view: DataView, box: IsoBox): Map<number, HeicLocation> | null {
  let pos = box.contentStart;
  if (pos + 8 > box.end) return null;
  const version = view.getUint8(pos);
  pos += 4;
  const sizeByte1 = view.getUint8(pos);
  const sizeByte2 = view.getUint8(pos + 1);
  pos += 2;
  const offsetSize = sizeByte1 >> 4;
  const lengthSize = sizeByte1 & 0x0f;
  const baseOffsetSize = sizeByte2 >> 4;
  const indexSize = version === 1 || version === 2 ? sizeByte2 & 0x0f : 0;
  let itemCount = 0;
  if (version < 2) {
    if (pos + 2 > box.end) return null;
    itemCount = view.getUint16(pos, false);
    pos += 2;
  } else {
    if (pos + 4 > box.end) return null;
    itemCount = view.getUint32(pos, false);
    pos += 4;
  }
  const readSized = (size: number): number => {
    if (pos + size > box.end) throw new Error("iloc truncated");
    let value = 0;
    for (let index = 0; index < size; index += 1) {
      value = value * 256 + view.getUint8(pos + index);
    }
    pos += size;
    return value;
  };
  const result = new Map<number, HeicLocation>();
  try {
    for (let index = 0; index < itemCount; index += 1) {
      let itemId = 0;
      if (version < 2) {
        if (pos + 2 > box.end) return null;
        itemId = view.getUint16(pos, false);
        pos += 2;
      } else {
        if (pos + 4 > box.end) return null;
        itemId = view.getUint32(pos, false);
        pos += 4;
      }
      let method = 0;
      if (version === 1 || version === 2) {
        if (pos + 2 > box.end) return null;
        method = view.getUint16(pos, false) & 0x0fff;
        pos += 2;
      }
      if (pos + 2 > box.end) return null;
      pos += 2;
      const baseOffset = readSized(baseOffsetSize);
      if (pos + 2 > box.end) return null;
      const extentCount = view.getUint16(pos, false);
      pos += 2;
      const extents: Array<{ offset: number; length: number }> = [];
      for (let extent = 0; extent < extentCount; extent += 1) {
        if ((version === 1 || version === 2) && indexSize > 0) readSized(indexSize);
        const extentOffset = readSized(offsetSize);
        const extentLength = readSized(lengthSize);
        extents.push({ offset: extentOffset, length: extentLength });
      }
      result.set(itemId, { method, baseOffset, extents });
    }
  } catch {
    return null;
  }
  return result;
}

async function readHeicExifTime(file: File): Promise<number | null> {
  const info = await findHeicMeta(file);
  if (!info) return null;
  const view = new DataView(info.buffer);
  const types = new Map<number, string>();
  let locations: Map<number, HeicLocation> | null = null;
  let idatOffset = -1;
  let child = info.meta.contentStart + 4;
  while (child + 8 <= info.meta.end) {
    const box = readIsoBox(view, child, info.meta.end);
    if (!box) break;
    if (box.type === "iinf") parseHeicIinf(view, box, types);
    else if (box.type === "iloc") locations = parseHeicIloc(view, box);
    else if (box.type === "idat") idatOffset = info.metaOffset + box.contentStart;
    child = box.end;
  }
  if (!locations) return null;
  let exifItemId: number | null = null;
  for (const [id, itemType] of types) {
    if (itemType === "Exif") {
      exifItemId = id;
      break;
    }
  }
  if (exifItemId === null) return null;
  const location = locations.get(exifItemId);
  if (!location || location.extents.length === 0) return null;
  const ranges: Array<{ fileOffset: number; length: number }> = [];
  for (const extent of location.extents) {
    if (location.method === 0) {
      ranges.push({ fileOffset: location.baseOffset + extent.offset, length: extent.length });
    } else if (location.method === 1 && idatOffset >= 0) {
      ranges.push({
        fileOffset: idatOffset + location.baseOffset + extent.offset,
        length: extent.length,
      });
    }
  }
  if (ranges.length === 0) return null;
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (const range of ranges) {
    const start = Math.max(0, range.fileOffset);
    const end = Math.min(file.size, start + range.length);
    if (end <= start) continue;
    const data = new Uint8Array(await file.slice(start, end).arrayBuffer());
    chunks.push(data);
    total += data.length;
    if (total > 1024 * 1024) break;
  }
  if (total < 8) return null;
  const exifBytes = new Uint8Array(total);
  let cursor = 0;
  for (const chunk of chunks) {
    exifBytes.set(chunk, cursor);
    cursor += chunk.length;
  }
  const exifView = new DataView(exifBytes.buffer);
  let tiffStart = 4 + exifView.getUint32(0, false);
  if (
    tiffStart + 8 <= exifBytes.length &&
    (exifView.getUint16(tiffStart, false) === 0x4949 ||
      exifView.getUint16(tiffStart, false) === 0x4d4d)
  ) {
    return readTiffTime(exifView, tiffStart);
  }
  if (exifBytes.length >= 12 && fourCC(exifView, 4) === "Exif") {
    tiffStart = 10;
    return readTiffTime(exifView, tiffStart);
  }
  return null;
}

interface DecodedImage {
  source: CanvasImageSource;
  width: number;
  height: number;
  close?: () => void;
}

function loadHtmlImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const element = new Image();
    element.onload = () => {
      if (!element.naturalWidth || !element.naturalHeight) {
        reject(new Error("图片尺寸无效"));
        return;
      }
      resolve(element);
    };
    element.onerror = () => reject(new Error("图片解码失败"));
    element.src = url;
  });
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("图片读取失败"));
    };
    reader.onerror = () => reject(new Error("图片读取失败"));
    reader.readAsDataURL(file);
  });
}

/** 依次尝试浏览器原生解码、Blob 地址和 Data URL，兼容部分 WebView 下 Blob 加载失败的情况。 */
async function decodeImage(file: File): Promise<{ decoded: DecodedImage; objectUrl: string | null }> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      if (bitmap.width > 0 && bitmap.height > 0) {
        return {
          decoded: {
            source: bitmap,
            width: bitmap.width,
            height: bitmap.height,
            close: () => bitmap.close(),
          },
          objectUrl: null,
        };
      }
      bitmap.close();
    } catch {
      // 回退到 Image 元素解码
    }
  }
  let objectUrl: string | null = null;
  try {
    objectUrl = URL.createObjectURL(file);
    const image = await loadHtmlImage(objectUrl);
    return {
      decoded: {
        source: image,
        width: image.naturalWidth || image.width,
        height: image.naturalHeight || image.height,
      },
      objectUrl,
    };
  } catch {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = null;
  }
  const dataUrl = await fileToDataUrl(file);
  const image = await loadHtmlImage(dataUrl);
  return {
    decoded: {
      source: image,
      width: image.naturalWidth || image.width,
      height: image.naturalHeight || image.height,
    },
    objectUrl: null,
  };
}

const HEIC_BRANDS = ["heic", "heix", "hevc", "hevx", "heim", "heis", "hevm", "hevs", "mif1", "msf1"];

/** 通过扩展名、MIME 或文件头识别 HEIC / HEIF，兼容被改名为 .jpg 的照片。 */
export async function isHeicFile(file: File): Promise<boolean> {
  const type = file.type.toLowerCase();
  if (
    type === "image/heic" ||
    type === "image/heif" ||
    type === "image/heic-sequence" ||
    type === "image/heif-sequence" ||
    /\.(heic|heif)$/i.test(file.name)
  ) {
    return true;
  }
  try {
    const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
    if (head.length < 12) return false;
    const box = String.fromCharCode(head[4], head[5], head[6], head[7]);
    const brand = String.fromCharCode(head[8], head[9], head[10], head[11]);
    return box === "ftyp" && HEIC_BRANDS.includes(brand);
  } catch {
    return false;
  }
}

const canUseNativeHeic =
  typeof window !== "undefined" &&
  "__TAURI_INTERNALS__" in window &&
  typeof navigator !== "undefined" &&
  /Android/i.test(navigator.userAgent);

const nativeHeicCache = new WeakMap<File, Map<string, Promise<string | null>>>();

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        window.clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function bytesToBase64(bytes: Uint8Array): string {
  const partSize = 0x8000;
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += partSize) {
    const part = bytes.subarray(offset, Math.min(bytes.length, offset + partSize));
    binary += String.fromCharCode.apply(null, part as unknown as number[]);
  }
  return btoa(binary);
}

let pendingHeicUpload: File | null = null;

async function uploadHeicChunks(file: File): Promise<void> {
  pendingHeicUpload = null;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const chunkSize = 512 * 1024;
  const total = Math.max(1, Math.ceil(bytes.length / chunkSize));
  for (let index = 0; index < total; index += 1) {
    const chunk = bytes.subarray(
      index * chunkSize,
      Math.min(bytes.length, (index + 1) * chunkSize),
    );
    await invoke<void>("upload_heic_chunk", {
      index,
      total,
      data: bytesToBase64(chunk),
    });
  }
  pendingHeicUpload = file;
}

async function readHeicTimeNative(file: File): Promise<number | null> {
  if (pendingHeicUpload !== file) {
    await uploadHeicChunks(file);
  }
  const result = await invoke<{ timestamp?: number }>("read_heic_time", {});
  const timestamp = Number(result?.timestamp);
  return Number.isFinite(timestamp) && timestamp > 0 ? timestamp : null;
}

async function decodeHeicNative(
  file: File,
  maxSize: number,
  quality: number,
): Promise<string> {
  if (pendingHeicUpload === file) {
    pendingHeicUpload = null;
  } else {
    await uploadHeicChunks(file);
    pendingHeicUpload = null;
  }
  const result = await invoke<{ dataUrl?: string } | string>("decode_heic_native", {
    maxSize: Math.round(maxSize),
    quality: Math.round(quality * 100),
  });
  const dataUrl = typeof result === "string" ? result : result?.dataUrl;
  if (!dataUrl || !dataUrl.startsWith("data:image/") || dataUrl.length < 64) {
    throw new Error("HEIC 图片读取失败");
  }
  return dataUrl;
}

/** Android 上优先使用原生解码并按目标尺寸下采样，失败时返回 null 交给前端兜底。 */
function decodeHeicNativeCached(
  file: File,
  maxSize: number,
  quality: number,
): Promise<string | null> {
  if (!canUseNativeHeic) return Promise.resolve(null);
  const key = `${Math.round(maxSize)}:${Math.round(quality * 100)}`;
  let cache = nativeHeicCache.get(file);
  if (!cache) {
    cache = new Map();
    nativeHeicCache.set(file, cache);
  }
  const cached = cache.get(key);
  if (cached) return cached;
  const task = withTimeout(
    decodeHeicNative(file, maxSize, quality),
    20000,
    "HEIC 图片读取超时",
  ).catch(() => null);
  cache.set(key, task);
  return task;
}

async function convertHeicToJpeg(file: File): Promise<File> {
  const result = await withTimeout(
    heic2any({ blob: file, toType: "image/jpeg", quality: 0.92 }),
    30000,
    "HEIC 图片读取超时，请转换为 JPG 后重试",
  );
  const blob = Array.isArray(result) ? result[0] : result;
  if (!blob) throw new Error("HEIC 图片转换失败");
  return new File([blob], `${file.name.replace(/\.(heic|heif)$/i, "")}.jpg`, {
    type: "image/jpeg",
    lastModified: file.lastModified,
  });
}

/** 压缩成适合本机存储与分享的 JPEG data URL。 */
export async function compressImage(
  file: File,
  maxSize = 1280,
  quality = 0.8,
): Promise<string> {
  let loaded: { decoded: DecodedImage; objectUrl: string | null } | null = null;
  let heic = false;
  try {
    heic = await isHeicFile(file);
    if (heic) {
      const nativeDataUrl = await decodeHeicNativeCached(file, maxSize, quality);
      if (nativeDataUrl) return nativeDataUrl;
    }
    let source = file;
    if (heic) {
      try {
        source = await convertHeicToJpeg(file);
      } catch (conversionError) {
        const reason = conversionError instanceof Error ? conversionError.message : "";
        throw new Error(
          reason.includes("超时")
            ? reason
            : "HEIC 图片读取失败，请尝试转换为 JPG 后重试",
        );
      }
    }
    try {
      loaded = await decodeImage(source);
    } catch (decodeError) {
      if (heic) throw new Error("HEIC 图片读取失败，请尝试转换为 JPG 后重试");
      throw decodeError;
    }
    const { decoded } = loaded;
    const scale = Math.min(1, maxSize / Math.max(decoded.width, decoded.height));
    const width = Math.max(1, Math.round(decoded.width * scale));
    const height = Math.max(1, Math.round(decoded.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("无法处理图片");
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(decoded.source, 0, 0, width, height);
    const result = canvas.toDataURL("image/jpeg", quality);
    if (!result || !result.startsWith("data:image/") || result.length < 64) {
      throw new Error("图片处理失败");
    }
    return result;
  } catch (err) {
    const detail = err instanceof Error ? err.message : "";
    if (detail.includes("HEIC")) {
      throw new Error(detail);
    }
    if (detail.includes("处理") || detail.includes("尺寸") || detail.includes("解码")) {
      throw new Error(`${detail}，请尝试使用 JPG、PNG 或 HEIC 格式的图片`);
    }
    throw new Error("图片读取失败，请尝试使用 JPG、PNG 或 HEIC 格式的图片");
  } finally {
    if (loaded) {
      loaded.decoded.close?.();
      if (loaded.objectUrl) URL.revokeObjectURL(loaded.objectUrl);
    }
  }
}
