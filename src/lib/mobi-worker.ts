import { initMobiFile, initKf8File } from "@lingo-reader/mobi-parser";
import { mobiVersion, withOptionalMetadata } from "./mobi-header";

let book:
  | Awaited<ReturnType<typeof initMobiFile | typeof initKf8File>>
  | undefined;
async function prepare(data: ArrayBuffer) {
  const version = mobiVersion(data);
  book = await (version >= 8 ? initKf8File : initMobiFile)(
    new Uint8Array(withOptionalMetadata(data)),
  );
  const spine = book
    .getSpine()
    .map((c) => ({
      id: c.id,
      start: "start" in c ? c.start : undefined,
      end: "end" in c ? c.end : undefined,
    }));
  if (!spine.length || spine.length > 5000)
    throw new Error("Invalid MOBI chapters");
  let size = 0;
  const chapters = spine.map((c) => {
    const loaded = book!.loadChapter(c.id);
    if (!loaded) throw new Error("Missing MOBI chapter");
    size += loaded.html.length * 2;
    if (size > 50 * 1024 * 1024) throw new Error("MOBI content too large");
    return loaded;
  });
  let cover = "";
  try {
    cover = book.getCoverImage();
  } catch {
    /* Optional legacy cover. */
  }
  return {
    spine,
    chapters,
    metadata: book.getMetadata(),
    toc: book.getToc(),
    cover,
  };
}
export type PreparedMobi = Awaited<ReturnType<typeof prepare>>;
export type MobiTargets = Record<
  string,
  { id: string; selector: string } | undefined
>;
self.onmessage = async ({ data: message }) => {
  try {
    if (message.type === "dispose") {
      book?.destroy();
      return;
    }
    let result;
    if (message.type === "prepare") result = await prepare(message.data);
    else if (message.type === "resolve") {
      const targets: MobiTargets = Object.create(null);
      for (const href of message.hrefs as string[]) {
        try {
          targets[href] = book?.resolveHref(href);
        } catch {
          /* Broken optional link. */
        }
      }
      result = targets;
    }
    self.postMessage({ id: message.id, result });
  } catch (error) {
    self.postMessage({
      id: message.id,
      error: error instanceof Error ? error.message : "MOBI conversion failed",
    });
  }
};
