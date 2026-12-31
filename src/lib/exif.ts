import { invoke } from "@tauri-apps/api/core";
import heic2any from "heic2any";

/** 从 JPEG 的 EXIF 中读取拍摄时间；读不到时回退到文件修改时间。 */
export async function readImageTime(file: File): Promise<number> {
  if (file.type === "image/jpeg" || /\.jpe?g$/i.test(file.name)) {
    try {
      // 只读取文件头部，避免大图整份载入内存导致卡顿或失败
      const buffer = await file.slice(0, 512 * 1024).arrayBuffer();
      const parsed = readJpegExifTime(buffer);
      if (parsed) return parsed;
    } catch {
      // EXIF 读取失败时使用文件时间
    }
  }
  return file.lastModified || Date.now();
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

  readIfd(ifd0, (tag, entry) => {
    if (tag === 0x8769) exifIfd = start + getU32(entry + 8);
    if (tag === 0x0132) fallback = readAscii(entry);
    if (tag === 0x9003) originalInIfd0 = readAscii(entry);
    if (tag === 0x9004 && !originalInIfd0) originalInIfd0 = readAscii(entry);
  });

  if (exifIfd) {
    let original = "";
    readIfd(exifIfd, (tag, entry) => {
      if (tag === 0x9003) original = readAscii(entry);
      if (!original && tag === 0x9004) original = readAscii(entry);
    });
    if (original) {
      const parsed = parseExifDate(original);
      if (parsed) return parsed;
    }
  }

  const direct = originalInIfd0 || fallback;
  return parseExifDate(direct);
}

function parseExifDate(value: string): number | null {
  const match = value.match(
    /^(\d{4})[:\-](\d{2})[:\-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})/,
  );
  if (!match) return null;
  const [, year, month, day, hour, minute, second] = match;
  const date = new Date(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
    Number(second),
  );
  const ts = date.getTime();
  return Number.isFinite(ts) ? ts : null;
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

async function uploadHeicChunks(file: File): Promise<void> {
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
}

async function decodeHeicNative(
  file: File,
  maxSize: number,
  quality: number,
): Promise<string> {
  await uploadHeicChunks(file);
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
