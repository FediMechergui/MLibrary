package app.mlibrary.reader;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URI;
import java.util.Locale;

/** Rules shared by the native browser and incoming-document receiver. */
public final class BookDownloadRules {
    public static final long MAX_BYTES = 50L * 1024 * 1024;
    public static String publisher(String value) {
        try {
            URI uri = new URI(value);
            if (value.length() > 4096 || !"https".equals(uri.getScheme()) || uri.getUserInfo() != null || uri.getPort() != -1 || uri.getHost() == null) return "";
            String host = uri.getHost();
            if (host.equals("qdl.qa") || host.equals("www.qdl.qa")) return "qdl";
            if (host.equals("unglue.it") || host.equals("files.unglue.it")) return "unglue";
            if (host.equals("www.fadedpage.com")) return "fadedpage";
            if (host.equals("www.globalgreyebooks.com")) return "globalgrey";
            if (host.equals("library.memoryoftheworld.org")) return "memory";
            if (host.equals("libgen.la") || host.equals("libgen.gl")) return "libgen";
            // DOAB records can lead to an OAPEN-hosted public edition.
            if (host.equals("library.oapen.org") || host.equals("directory.doabooks.org")) return "openaccess";
            for (String domain : new String[]{"annas-archive.gd", "annas-archive.gl", "annas-archive.pk"})
                if (host.equals(domain) || host.endsWith("." + domain)) return "annas";
            return "";
        } catch (Exception error) { return ""; }
    }
    public static boolean publisherPage(String value, String source) {
        return source != null && !source.isEmpty() && source.equals(publisher(value));
    }
    public static boolean publisherDownload(String value, String source) {
        if ("qdl".equals(source)) return qdlPdf(value);
        if (publisherPage(value, source)) return true;
        if ("libgen".equals(source)) try {
            URI uri = new URI(value);
            return value.length() <= 4096 && "https".equals(uri.getScheme()) && uri.getUserInfo() == null && uri.getPort() == -1
                && "cdn3.booksdl.lc".equals(uri.getHost()) && "/get.php".equals(uri.getRawPath());
        } catch (Exception ignored) { }
        // HTTPS hosts in the provider's public get_slow_download_domains and
        // get_slowest_download_domains (2026-11-30). Never derive hosts from page content.
        if ("annas".equals(source)) try {
            URI uri = new URI(value);
            return value.length() <= 4096 && "https".equals(uri.getScheme()) && uri.getUserInfo() == null && uri.getPort() == -1
                && ("wbsg8v.xyz".equals(uri.getHost()) || "momot.rs".equals(uri.getHost())
                    || "b4mcx2ml.net".equals(uri.getHost()) || "asuycdg6.org".equals(uri.getHost()));
        } catch (Exception ignored) { }
        return false;
    }
    public static boolean qdlPage(String value) {
        try {
            URI uri = new URI(value);
            return value.length() <= 4096 && "https".equals(uri.getScheme())
                && ("www.qdl.qa".equals(uri.getHost()) || "qdl.qa".equals(uri.getHost()))
                && uri.getUserInfo() == null && uri.getPort() == -1;
        } catch (Exception error) { return false; }
    }
    public static boolean qdlPdf(String value) {
        if (!qdlPage(value)) return false;
        URI uri = URI.create(value);
        return uri.getRawPath().matches("/download/pdf/81055_[A-Za-z0-9_.-]+_(en|ar)\\.pdf")
            && !uri.getRawPath().contains("..");
    }
    public static String sourcePage(String value) {
        if (publisher(value).isEmpty()) return "";
        URI uri = URI.create(value);
        if (qdlPage(value)) return "https://www.qdl.qa" + uri.getRawPath();
        if ("annas".equals(publisher(value))) {
            java.util.regex.Matcher md5 = java.util.regex.Pattern.compile("^/(?:md5/|slow_download/)([a-f0-9]{32})(?:/|$)").matcher(uri.getRawPath());
            if (md5.find()) return "https://" + uri.getHost() + "/md5/" + md5.group(1);
        }
        // Preserve the public Faded Page identifier, never account/download query tokens.
        String query = "fadedpage".equals(publisher(value)) && uri.getRawQuery() != null && uri.getRawQuery().matches("pid=[0-9A-Z]{8}") ? "?" + uri.getRawQuery() : "";
        if ("libgen".equals(publisher(value)) && uri.getRawQuery() != null) {
            java.util.regex.Matcher md5 = java.util.regex.Pattern.compile("(?:^|&)md5=([a-f0-9]{32})(?:&|$)").matcher(uri.getRawQuery());
            if (md5.find()) return "https://" + uri.getHost() + "/file.php?md5=" + md5.group(1);
        }
        String fragment = "memory".equals(publisher(value)) && uri.getRawFragment() != null && uri.getRawFragment().matches("/book/[a-f0-9-]{36}") ? "#" + uri.getRawFragment() : "";
        return "https://" + uri.getHost() + uri.getRawPath() + query + fragment;
    }
    public static String name(String value, String mime) throws IOException {
        String clean = (value == null ? "" : value).replace('\\', '/');
        clean = clean.substring(clean.lastIndexOf('/') + 1).replaceAll("[\\p{Cntrl}]", " ").trim();
        if (clean.length() > 180) clean = clean.substring(clean.length() - 180);
        if (!clean.toLowerCase(Locale.ROOT).matches(".+\\.(pdf|epub|mobi|azw3|txt)")) {
            String ext = "application/pdf".equals(mime) ? "pdf" : "application/epub+zip".equals(mime) ? "epub" : "text/plain".equals(mime) ? "txt"
                : "application/x-mobipocket-ebook".equals(mime) || "application/vnd.amazon.ebook".equals(mime) ? "mobi"
                : "application/x-mobi8-ebook".equals(mime) ? "azw3" : null;
            if (ext == null) throw new IOException("unsupported");
            clean = (clean.isEmpty() ? "Downloaded book" : clean) + "." + ext;
        }
        return clean;
    }
    public interface Progress { void update(long bytes) throws IOException; }
    public static long copy(InputStream input, OutputStream output, String filename, long expected, Progress progress) throws IOException {
        if (expected > MAX_BYTES) throw new IOException("size");
        byte[] buffer = new byte[32768], signature = new byte[68];
        int signatureSize = 0, count; long total = 0;
        while ((count = input.read(buffer)) != -1) {
            total += count;
            if (total > MAX_BYTES) throw new IOException("size");
            for (int i = 0; i < count && signatureSize < signature.length; i++) signature[signatureSize++] = buffer[i];
            output.write(buffer, 0, count);
            progress.update(total);
        }
        if (total == 0 || (expected >= 0 && total != expected)) throw new IOException("incomplete");
        String lower = filename.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".pdf") && !(signatureSize >= 5 && signature[0] == '%' && signature[1] == 'P' && signature[2] == 'D' && signature[3] == 'F' && signature[4] == '-')) throw new IOException("invalid");
        if (lower.endsWith(".epub") && !(signatureSize >= 4 && signature[0] == 'P' && signature[1] == 'K' && signature[2] == 3 && signature[3] == 4)) throw new IOException("invalid");
        if ((lower.endsWith(".mobi") || lower.endsWith(".azw3")) && !(signatureSize == 68 && "BOOKMOBI".equals(new String(signature, 60, 8, java.nio.charset.StandardCharsets.US_ASCII)))) throw new IOException("invalid");
        return total;
    }
    private BookDownloadRules() {}
}
