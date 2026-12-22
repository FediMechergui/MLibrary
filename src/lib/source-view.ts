import { collectionSites } from "../../shared/collections.mjs";
export function trustedSourceUrl(value: string) {
  try {
    const u = new URL(value);
    const hosts = [
      "archive.org",
      "openlibrary.org",
      "gutenberg.org",
      "wikisource.org",
      "safahat.org",
      "gallica.bnf.fr",
      "standardebooks.org",
      "doabooks.org",
      "oapen.org",
      "qdl.qa",
      "openiti.org",
      "unglue.it",
      "fadedpage.com",
      "globalgreyebooks.com",
    ];
    return u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      !u.port &&
      (collectionSites.includes(u.hostname) ||
        hosts.some(
          (host) => u.hostname === host || u.hostname.endsWith(`.${host}`),
        ) ||
        (u.hostname === "github.com" &&
          u.pathname.startsWith("/OpenITI/RELEASE/blob/")))
      ? u.href
      : null;
  } catch {
    return null;
  }
}
export function openLibrarySource(
  url: string,
  language: string,
  showPanel: (url: string) => void,
) {
  const safe = trustedSourceUrl(url);
  if (!safe) return;
  if (window.Capacitor?.isNativePlatform())
    void openNativeSource(safe, language).catch(() => showPanel(safe));
  else showPanel(safe);
}

export async function openNativeSource(url: string, language = "en") {
  const safe = trustedSourceUrl(url);
  if (!safe) throw new Error("Unsupported source address");
  if (["www.qdl.qa", "qdl.qa"].includes(new URL(safe).hostname)) {
    const { BookImport } = await import("./book-import");
    await BookImport.openQdl({ url: safe, language });
    return;
  }
  if (
    [
      "unglue.it",
      "www.fadedpage.com",
      "www.globalgreyebooks.com",
      "library.oapen.org",
      "directory.doabooks.org",
    ].includes(new URL(safe).hostname)
  ) {
    const { BookImport } = await import("./book-import");
    await BookImport.openPublisher({ url: safe, language });
    return;
  }
  const { InAppBrowser, DefaultWebViewOptions } = await import(
    "@capacitor/inappbrowser"
  );
  await InAppBrowser.openInWebView({
    url: safe,
    options: {
      ...DefaultWebViewOptions,
      showToolbar: true,
      showURL: true,
      clearCache: false,
      clearSessionCache: false,
      mediaPlaybackRequiresUserAction: true,
      closeButtonText: "MLibrary",
      android: {
        ...DefaultWebViewOptions.android,
        allowZoom: true,
        hardwareBack: true,
        isIsolated: true,
      },
    },
  });
}
