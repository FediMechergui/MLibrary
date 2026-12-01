/** Encode without creating a synchronous base64 copy of every pixel buffer. */
export function canvasBlob(
  canvas: HTMLCanvasElement,
  type = "image/png",
  quality?: number,
) {
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob ? resolve(blob) : reject(new Error("Could not encode image")),
      type,
      quality,
    ),
  );
}
