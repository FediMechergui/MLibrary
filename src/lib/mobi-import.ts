import JSZip from "jszip";
import { prepareMobi } from "./mobi-worker-client";

const LIMIT = 50 * 1024 * 1024;
const xml = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&apos;",
      })[c]!,
  );

/** Produce a self-contained EPUB so MOBI shares the normal reader and annotations. */
export async function mobiToEpub(
  data: ArrayBuffer,
  name: string,
  language: string,
  signal?: AbortSignal,
) {
  const book = await prepareMobi(data, signal);
  try {
    const spine = book.spine;
    if (!spine.length || spine.length > 5000)
      throw new Error("Invalid MOBI chapters");
    const metadata = book.metadata;
    const title = metadata.title || name.replace(/\.[^.]+$/, "");
    const lang =
      metadata.language && metadata.language !== "unknown"
        ? metadata.language
        : language;
    const zip = new JSZip();
    zip.file("mimetype", "application/epub+zip", { compression: "STORE" });
    zip.file(
      "META-INF/container.xml",
      '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    );
    const manifest: string[] = [];
    const resources = new Map<string, string>();
    let size = 0;
    const account = (bytes: number) => {
      size += bytes;
      if (size > LIMIT) throw new Error("MOBI content too large");
    };
    const resource = async (url: string): Promise<string> => {
      // Only fetch resources produced locally by the parser, never remote book URLs.
      if (!url.startsWith("blob:")) return "";
      if (resources.has(url)) return resources.get(url)!;
      if (resources.size >= 10000) throw new Error("Too many MOBI resources");
      const response = await fetch(url);
      if (!response.ok) throw new Error("Missing MOBI resource");
      const blob = await response.blob();
      account(blob.size);
      const mime = blob.type || "application/octet-stream";
      const extension =
        (
          {
            "text/css": "css",
            "image/jpeg": "jpg",
            "image/png": "png",
            "image/gif": "gif",
            "image/svg+xml": "svg",
            "font/woff": "woff",
            "font/ttf": "ttf",
          } as Record<string, string>
        )[mime] || "bin";
      const id = `resource-${resources.size}`;
      const path = `${id}.${extension}`;
      resources.set(url, path);
      zip.file(
        path,
        mime === "text/css"
          ? await css(await blob.text())
          : await blob.arrayBuffer(),
      );
      manifest.push(
        `<item id="${id}" href="${path}" media-type="${xml(mime)}"/>`,
      );
      return path;
    };
    const css = async (value: string) => {
      value = value.replace(/@import\s+[^;]+;?/gi, "");
      const matches = [
        ...value.matchAll(/url\(\s*['"]?([^)'"\s]+)['"]?\s*\)/gi),
      ];
      for (const match of matches)
        value = value.replace(match[0], `url("${await resource(match[1])}")`);
      return value;
    };
    const chapters: {
      id: string;
      path: string;
      doc: Document;
      css: { id: string; href: string }[];
    }[] = [];
    for (const [index, chapter] of spine.entries()) {
      signal?.throwIfAborted();
      const loaded = book.chapters[index];
      if (!loaded) throw new Error("Missing MOBI chapter");
      account(loaded.html.length * 2);
      const doc = new DOMParser().parseFromString(loaded.html, "text/html");
      doc
        .querySelectorAll("script,iframe,object,embed,form,base,meta,link")
        .forEach((el) => el.remove());
      chapters.push({
        id: chapter.id,
        path: `chapter-${index}.xhtml`,
        doc,
        css: loaded.css,
      });
      if (index % 4 === 0) await new Promise((done) => setTimeout(done, 0));
    }
    const links = new Set(
      chapters.flatMap((c) =>
        [...c.doc.querySelectorAll("[href]")].map(
          (el) => el.getAttribute("href")!,
        ),
      ),
    );
    const collect = (items: typeof book.toc) => {
      for (const item of items) {
        links.add(item.href);
        if (item.children) collect(item.children);
      }
    };
    collect(book.toc);
    const targets = await book.resolve([...links]);
    const resolve = (href: string) => {
      try {
        const target = targets[href];
        let chapter = target && chapters.find((c) => c.id === target.id);
        // Legacy files can point into the final chapter, whose end is unspecified.
        if (!chapter && /^filepos:\d+$/.test(href)) {
          const position = Number(href.slice(8));
          const item = spine.find(
            (c) =>
              c.start !== undefined &&
              position >= c.start &&
              (c.end === undefined || position < c.end),
          );
          chapter = item && chapters.find((c) => c.id === item.id);
        }
        if (!chapter) return "";
        const element =
          target?.selector && chapter.doc.querySelector(target.selector);
        if (element) {
          if (!element.id)
            element.id = `anchor-${chapter.doc.querySelectorAll("[id]").length}`;
          return `${chapter.path}#${encodeURIComponent(element.id)}`;
        }
        return chapter.path;
      } catch {
        return "";
      }
    };
    const coverUrl = book.cover;
    const cover = coverUrl ? await resource(coverUrl) : "";
    for (const chapter of chapters) {
      signal?.throwIfAborted();
      const { doc } = chapter;
      for (const element of doc.querySelectorAll("*")) {
        for (const attribute of [...element.attributes]) {
          const key = attribute.name.toLowerCase();
          if (
            key.startsWith("on") ||
            ["srcdoc", "srcset", "formaction"].includes(key)
          )
            element.removeAttribute(attribute.name);
          else if (key === "style")
            element.setAttribute(key, await css(attribute.value));
          else if (
            ["src", "poster", "background", "xlink:href"].includes(key)
          ) {
            const path = await resource(attribute.value);
            if (path) element.setAttribute(attribute.name, path);
            else element.removeAttribute(attribute.name);
          } else if (key === "href") {
            const path = resolve(attribute.value);
            if (path) element.setAttribute("href", path);
            else if (!/^(https?:|#)/i.test(attribute.value))
              element.removeAttribute("href");
          }
        }
      }
      for (const style of doc.querySelectorAll("style"))
        style.textContent = await css(style.textContent || "");
      for (const sheet of chapter.css) {
        const path = await resource(sheet.href);
        if (path) {
          const link = doc.createElement("link");
          link.rel = "stylesheet";
          link.href = path;
          doc.head.append(link);
        }
      }
      doc.documentElement.setAttribute("xmlns", "http://www.w3.org/1999/xhtml");
      doc.documentElement.setAttribute("lang", lang);
      if (lang.startsWith("ar")) doc.documentElement.setAttribute("dir", "rtl");
      doc.title = title;
      manifest.push(
        `<item id="chapter-${chapters.indexOf(chapter)}" href="${chapter.path}" media-type="application/xhtml+xml"/>`,
      );
      await new Promise((done) => setTimeout(done, 0));
    }
    type Toc = { label: string; href: string; children?: Toc[] };
    const toc = (items: Toc[]): string =>
      items
        .map((item) => {
          const href = resolve(item.href);
          const children = item.children?.length
            ? `<ol>${toc(item.children)}</ol>`
            : "";
          return `<li>${href ? `<a href="${xml(href)}">${xml(item.label)}</a>` : `<span>${xml(item.label)}</span>`}${children}</li>`;
        })
        .join("");
    const nav =
      toc(book.toc) ||
      chapters
        .map(
          (c, i) =>
            `<li><a href="${c.path}">${xml(c.doc.querySelector("h1,h2,h3")?.textContent?.trim() || `${i + 1}`)}</a></li>`,
        )
        .join("");
    // TOC resolution may assign anchor IDs, so serialize after resolving every link.
    for (const chapter of chapters)
      zip.file(
        chapter.path,
        new XMLSerializer().serializeToString(chapter.doc),
      );
    zip.file(
      "nav.xhtml",
      `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>${xml(title)}</title></head><body><nav epub:type="toc" id="toc"><ol>${nav}</ol></nav></body></html>`,
    );
    zip.file(
      "book.opf",
      `<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="book-id">${xml(metadata.identifier || name)}</dc:identifier><dc:title>${xml(title)}</dc:title><dc:language>${xml(lang)}</dc:language>${metadata.author.map((author) => `<dc:creator>${xml(author)}</dc:creator>`).join("")}${metadata.subject.map((subject) => `<dc:subject>${xml(subject)}</dc:subject>`).join("")}<dc:description>${xml(metadata.description || "")}</dc:description><dc:rights>${xml(metadata.rights || "")}</dc:rights><meta property="dcterms:modified">2000-01-01T00:00:00Z</meta></metadata><manifest>${manifest.join("")}<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/></manifest><spine${lang.startsWith("ar") ? ' page-progression-direction="rtl"' : ""}>${chapters.map((_, index) => `<itemref idref="chapter-${index}"/>`).join("")}</spine></package>`,
    );
    let coverData: string | null = null;
    if (cover && zip.file(cover)) {
      const entry = zip.file(cover)!;
      const blob = await (await fetch(coverUrl)).blob();
      if (blob.type.startsWith("image/") && blob.size <= 150 * 1024)
        coverData = `data:${blob.type};base64,${await entry.async("base64")}`;
    }
    const buffer = await zip.generateAsync({
      type: "arraybuffer",
      compression: "DEFLATE",
    });
    signal?.throwIfAborted();
    if (buffer.byteLength > LIMIT) throw new Error("MOBI content too large");
    return { data: buffer, cover: coverData };
  } finally {
    book.dispose();
  }
}
