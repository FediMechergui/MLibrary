const MAX_PIXELS = 40_000_000;
function dimensions(width: number, height: number) {
  if (!width || !height || width * height > MAX_PIXELS)
    throw new Error("dimensions");
}
export async function decodeCover(file: File) {
  if (!file.size || file.size > 20 * 1024 * 1024) throw new Error("size");
  const signature = new Uint8Array(await file.slice(0, 32).arrayBuffer());
  const brand = new TextDecoder().decode(signature);
  let source: CanvasImageSource,
    width: number,
    height: number,
    close = () => {};
  if (
    /\.(heic|heif)$/i.test(file.name) ||
    /ftyp(?:heic|heix|hevc|hevx|mif1|msf1)/.test(brand)
  ) {
    const { heicTo } = await import("heic-to/csp");
    const bitmap = (await heicTo({
      blob: file,
      type: "bitmap",
    })) as ImageBitmap;
    source = bitmap;
    width = bitmap.width;
    height = bitmap.height;
    close = () => bitmap.close();
  } else if (
    (signature[0] === 73 && signature[1] === 73 && signature[2] === 42) ||
    (signature[0] === 77 && signature[1] === 77 && signature[3] === 42)
  ) {
    const { default: UTIF } = await import("utif");
    const data = await file.arrayBuffer(),
      ifd = UTIF.decode(data)[0];
    if (!ifd) throw new Error("format");
    width = Number(ifd.t256?.[0]);
    height = Number(ifd.t257?.[0]);
    dimensions(width, height);
    UTIF.decodeImage(data, ifd);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    canvas
      .getContext("2d")!
      .putImageData(
        new ImageData(new Uint8ClampedArray(UTIF.toRGBA8(ifd)), width, height),
        0,
        0,
      );
    source = canvas;
    close = () => {
      canvas.width = canvas.height = 0;
    };
  } else {
    const url = URL.createObjectURL(file),
      img = new Image();
    try {
      img.src = url;
      await img.decode();
      width = img.naturalWidth;
      height = img.naturalHeight;
      source = img;
      close = () => {
        img.src = "";
        URL.revokeObjectURL(url);
      };
    } catch (error) {
      URL.revokeObjectURL(url);
      throw error;
    }
  }
  try {
    dimensions(width, height);
  } catch (error) {
    close();
    throw error;
  }
  return { source, width, height, close };
}
export type DecodedCover = Awaited<ReturnType<typeof decodeCover>>;
export function renderCover(
  image: DecodedCover,
  fit: boolean,
  zoom: number,
  x: number,
  y: number,
) {
  const canvas = document.createElement("canvas");
  canvas.width = 480;
  canvas.height = 720;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, 480, 720);
  const scale =
    (fit ? Math.min : Math.max)(480 / image.width, 720 / image.height) *
    (fit ? 1 : zoom);
  const width = image.width * scale,
    height = image.height * scale;
  ctx.drawImage(
    image.source,
    (480 - width) * (fit ? 0.5 : x),
    (720 - height) * (fit ? 0.5 : y),
    width,
    height,
  );
  // Keep custom covers small enough for the existing local library and backups.
  for (const quality of [0.88, 0.72, 0.55, 0.35, 0.2]) {
    const value = canvas.toDataURL("image/jpeg", quality);
    if (value.length <= 160_000) return value;
  }
  throw new Error("size");
}
