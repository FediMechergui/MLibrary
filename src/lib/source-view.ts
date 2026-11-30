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
      "unglue.it",
      "fadedpage.com",
      "globalgreyebooks.com",
      "library.memoryoftheworld.org",
      "libgen.la",
      "libgen.gl",
      "annas-archive.gd",
      "annas-archive.gl",
      "annas-archive.pk",
    ];
    return u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      !u.port &&
      hosts.some(
        (host) => u.hostname === host || u.hostname.endsWith(`.${host}`),
      )
      ? u.href
      : null;
  } catch {
    return null;
  }
}
export function annaSlowLinks(value: string) {
  const safe = trustedSourceUrl(value);
  if (!safe) return null;
  const url = new URL(safe);
  if (!/^(?:[a-z0-9-]+\.)*annas-archive\.(gd|gl|pk)$/.test(url.hostname))
    return null;
  const match = url.pathname.match(
    /^\/(?:md5\/([a-f0-9]{32})|slow_download\/([a-f0-9]{32})\/\d+\/\d+)\/?$/,
  );
  if (!match) return null;
  const id = match[1] || match[2];
  // Provider indices 0 and 2 are HTTPS free slow servers. Odd indices use HTTP.
  return {
    primary: `${url.origin}/slow_download/${id}/0/0`,
    alternate: `${url.origin}/slow_download/${id}/0/2`,
    book: `${url.origin}/md5/${id}`,
  };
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
      "library.memoryoftheworld.org",
      "libgen.la",
      "libgen.gl",
      "annas-archive.gd",
      "annas-archive.gl",
      "annas-archive.pk",
    ].includes(new URL(safe).hostname) ||
    /^(?:[a-z0-9-]+\.)*annas-archive\.(gd|gl|pk)$/.test(new URL(safe).hostname)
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
