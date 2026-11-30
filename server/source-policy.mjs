// Per-provider operational settings. Bounds keep requests within the function budget.
const defaults = {
  gutenberg: { timeoutMs: 10000, retries: 1 },
  wikisource: { timeoutMs: 8000, retries: 1 },
  openlibrary: { timeoutMs: 10000, retries: 1 },
  archive: { timeoutMs: 12000, retries: 1 },
  standardebooks: { timeoutMs: 10000, retries: 1 },
  fadedpage: { timeoutMs: 12000, retries: 1 },
  globalgrey: { timeoutMs: 12000, retries: 1 },
  unglue: { timeoutMs: 12000, retries: 1 },
  openiti: { timeoutMs: 12000, retries: 1 },
  hindawi: { timeoutMs: 12000, retries: 0 },
  gallica: { timeoutMs: 10000, retries: 0 },
  doab: { timeoutMs: 12000, retries: 1 },
  oapen: { timeoutMs: 12000, retries: 0 },
  qdl: { timeoutMs: 8000, retries: 0 },
  annas: { timeoutMs: 8000, retries: 0 },
  memory: { timeoutMs: 10000, retries: 1 },
  libgen: { timeoutMs: 10000, retries: 0 },
};
export function sourcePolicy(source) {
  let overrides = {};
  try {
    overrides = JSON.parse(process.env.SOURCE_POLICIES || "{}")[source] || {};
  } catch {
    /* Invalid operator settings use tested defaults. */
  }
  const base = defaults[source] || { timeoutMs: 8000, retries: 0 };
  return {
    timeoutMs: Number.isInteger(overrides.timeoutMs)
      ? Math.max(2000, Math.min(15000, overrides.timeoutMs))
      : base.timeoutMs,
    retries: Number.isInteger(overrides.retries)
      ? Math.max(0, Math.min(1, overrides.retries))
      : base.retries,
  };
}
export function sourceFromUrl(value) {
  const host = new URL(value).hostname;
  const domain = (name) => host === name || host.endsWith(`.${name}`);
  for (const [name, source] of Object.entries({
    "fadedpage.com": "fadedpage",
    "globalgreyebooks.com": "globalgrey",
    "unglue.it": "unglue",
    "hindawi.org": "hindawi",
    "safahat.org": "hindawi",
    "oapen.org": "oapen",
    "doabooks.org": "doab",
    "bnf.fr": "gallica",
    "qdl.qa": "qdl",
    "openiti.org": "openiti",
    "annas-archive.gd": "annas",
    "annas-archive.gl": "annas",
    "annas-archive.pk": "annas",
    "library.memoryoftheworld.org": "memory",
    "libgen.la": "libgen",
    "libgen.gl": "libgen",
    "booksdl.lc": "libgen",
  }))
    if (domain(name)) return source;
  if (host === "standardebooks.org") return "standardebooks";
  return host.endsWith(".wikisource.org")
    ? "wikisource"
    : domain("gutenberg.org")
      ? "gutenberg"
      : host === "openlibrary.org"
        ? "openlibrary"
        : host === "archive.org" || host.endsWith(".archive.org")
          ? "archive"
          : "directory";
}
export function diagnose(error) {
  if (error.code === "not-imported")
    return {
      code: "not-imported",
      message:
        "This Gallica edition is not in the imported collection. Search the available Gallica texts here, or import your downloaded copy.",
    };
  const status =
    error.status || Number(/Source returned (\d+)/.exec(error.message)?.[1]);
  if (status === 401 || status === 403)
    return {
      code: "access",
      message:
        "The source requires access approval or a browser verification. Choose another edition or import your copy.",
    };
  if (status === 429)
    return {
      code: "rate-limit",
      message:
        "The source is limiting requests. Wait a little before retrying, or choose another source.",
    };
  if (status === 404)
    return {
      code: "missing",
      message:
        "This file is no longer available at the source. Try another format or edition.",
    };
  if ([502, 503, 504].includes(status))
    return {
      code: "maintenance",
      message:
        "The source is temporarily unavailable or under maintenance. Your saved books still work. Try another edition or return later.",
    };
  if (["TimeoutError", "AbortError"].includes(error.name))
    return {
      code: "timeout",
      message:
        "The source took too long to respond. Retry, choose a smaller format, or use another edition.",
    };
  if (error instanceof TypeError)
    return {
      code: "connection",
      message: "The source connection failed. Check your connection and retry.",
    };
  return {
    code: "source",
    message: error.message || "The source is temporarily unavailable.",
  };
}
