import {
  getDocument,
  GlobalWorkerOptions,
  PDFDataRangeTransport,
} from "pdfjs-dist/legacy/build/pdf.mjs";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import type { Book } from "../types";
import { normalizeBookLanguage } from "./reading-direction";

/** Read PDF metadata through the same local byte ranges used by the reader. */
export async function pdfFileMetadata(
  file: Blob,
  signal?: AbortSignal,
): Promise<Partial<Book>> {
  signal?.throwIfAborted();
  GlobalWorkerOptions.workerSrc = workerUrl;
  const first = new Uint8Array(await file.slice(0, 262144).arrayBuffer());
  signal?.throwIfAborted();
  let active = true;
  class FileRanges extends PDFDataRangeTransport {
    requestDataRange(begin: number, end: number) {
      void file
        .slice(begin, end)
        .arrayBuffer()
        .then(
          (data) => {
            if (active) this.onDataRange(begin, new Uint8Array(data));
          },
          () => {
            void stop().catch(() => {});
          },
        );
    }
    abort() {
      active = false;
    }
  }
  const task = getDocument({
    range: new FileRanges(file.size, first, first.length === file.size),
    disableAutoFetch: true,
    disableStream: true,
    rangeChunkSize: 262144,
  });
  let stopping: Promise<void> | undefined;
  const stop = () => {
    active = false;
    return (stopping ??= task.destroy());
  };
  const abort = () => {
    void stop().catch(() => {});
  };
  const timer = setTimeout(abort, 30000);
  task.onPassword = abort;
  signal?.addEventListener("abort", abort, { once: true });
  try {
    const document = await task.promise;
    const { info, metadata } = await document.getMetadata();
    signal?.throwIfAborted();
    const value = info as Record<string, unknown>;
    const field = (name: string) =>
      typeof value[name] === "string" ? (value[name] as string) : "";
    const xmp = metadata?.get("dc:language");
    return {
      title: field("Title").trim().slice(0, 500) || undefined,
      language:
        normalizeBookLanguage(field("Language")) ||
        (Array.isArray(xmp) ? xmp : [xmp])
          .map(normalizeBookLanguage)
          .find(Boolean),
      authors: field("Author")
        .split(/;|؛/)
        .map((v) => v.trim())
        .filter(Boolean)
        .slice(0, 20),
      description: field("Subject").slice(0, 4000),
      subjects: field("Keywords")
        .split(/[,;؛،]/)
        .map((v) => v.trim())
        .filter(Boolean)
        .slice(0, 30),
    };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
    await stop();
  }
}
