/** 从 JPEG 的 EXIF 中读取拍摄时间；读不到时回退到文件修改时间。 */
export async function readImageTime(file: File): Promise<number> {
  if (file.type === "image/jpeg" || /\.jpe?g$/i.test(file.name)) {
    try {
      const buffer = await file.arrayBuffer();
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

/** 压缩成适合本机存储与分享的 JPEG data URL。 */
export async function compressImage(file: File, maxSize = 1400): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error("图片读取失败"));
      element.src = url;
    });
    const scale = Math.min(1, maxSize / Math.max(image.width, image.height));
    const width = Math.max(1, Math.round(image.width * scale));
    const height = Math.max(1, Math.round(image.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("无法处理图片");
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(image, 0, 0, width, height);
    return canvas.toDataURL("image/jpeg", 0.82);
  } finally {
    URL.revokeObjectURL(url);
  }
}
