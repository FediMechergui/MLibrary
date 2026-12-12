package app.mlibrary.reader;

import org.junit.Test;
import static org.junit.Assert.*;
import java.io.*;
import java.nio.charset.StandardCharsets;

public class BookDownloadRulesTest {
    @Test public void mobiDownloadsRequirePalmBookSignatureAndPreserveNames() throws Exception {
        byte[] mobi = new byte[100];
        System.arraycopy("BOOKMOBI".getBytes(StandardCharsets.US_ASCII), 0, mobi, 60, 8);
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        assertEquals(mobi.length, BookDownloadRules.copy(new ByteArrayInputStream(mobi), output, "book.mobi", mobi.length, bytes -> {}));
        assertArrayEquals(mobi, output.toByteArray());
        assertEquals("book.mobi", BookDownloadRules.name("book.mobi", "application/octet-stream"));
        assertEquals("Downloaded book.mobi", BookDownloadRules.name(null, "application/x-mobipocket-ebook"));
        assertEquals("Downloaded book.azw3", BookDownloadRules.name(null, "application/x-mobi8-ebook"));
        rejected("invalid", "<html>Verification required</html>".getBytes(StandardCharsets.UTF_8), "book.mobi", -1);
        rejected("invalid", new byte[100], "book.azw3", -1);
    }
    @Test public void annaSlowServersAllowProviderHostsAndKeepOnlyPublicBookAttribution() {
        String hash = "8336332bf5877e3adbfb60ac70720cd5";
        for (String host : new String[]{"wbsg8v.xyz", "momot.rs", "b4mcx2ml.net", "asuycdg6.org"}) {
            assertTrue(BookDownloadRules.publisherDownload("https://" + host + "/download/book.pdf", "annas"));
            assertFalse(BookDownloadRules.publisherDownload("https://" + host + ".evil.test/download/book.pdf", "annas"));
            assertFalse(BookDownloadRules.publisherDownload("http://" + host + "/download/book.pdf", "annas"));
            assertFalse(BookDownloadRules.publisherDownload("https://user:private@" + host + "/book.pdf", "annas"));
            assertFalse(BookDownloadRules.publisherDownload("https://" + host + "/book.pdf", "libgen"));
        }
        assertEquals("https://fr.annas-archive.gl/md5/" + hash, BookDownloadRules.sourcePage("https://fr.annas-archive.gl/slow_download/" + hash + "/0/2?token=temporary"));
        assertFalse(BookDownloadRules.publisherDownload("https://127.0.0.1/book.pdf", "annas"));
    }
    @Test public void libgenUsesObservedMirrorsAndRetainsOnlyThePublicHash() {
        String hash = "a422afa97f6e6728f67a2fc566c5e600";
        assertEquals("libgen", BookDownloadRules.publisher("https://libgen.la/file.php?md5=" + hash));
        assertTrue(BookDownloadRules.publisherDownload("https://cdn3.booksdl.lc/get.php?md5=" + hash + "&key=PUBLICLINK", "libgen"));
        assertFalse(BookDownloadRules.publisherDownload("https://cdn3.booksdl.lc.evil.test/get.php", "libgen"));
        assertFalse(BookDownloadRules.publisherDownload("https://cdn3.booksdl.lc/account", "libgen"));
        assertEquals("https://libgen.gl/file.php?md5=" + hash, BookDownloadRules.sourcePage("https://libgen.gl/get.php?md5=" + hash + "&key=temporary"));
    }
    @Test public void openAccessBrowserCanImportOapenButNeverUnlistedPublishers() {
        assertEquals("openaccess", BookDownloadRules.publisher("https://directory.doabooks.org/handle/20.500.12854/184783"));
        assertTrue(BookDownloadRules.publisherDownload("https://library.oapen.org/bitstream/20.500.12657/100945/1/book.pdf", "openaccess"));
        assertFalse(BookDownloadRules.publisherDownload("https://library.oapen.org.evil.test/book.pdf", "openaccess"));
        assertFalse(BookDownloadRules.publisherDownload("https://other-publisher.test/book.pdf", "openaccess"));
        assertEquals("https://library.oapen.org/handle/20.500.12657/100945", BookDownloadRules.sourcePage("https://library.oapen.org/handle/20.500.12657/100945?session=private"));
    }
    @Test public void publisherBrowserUsesFixedHostsAndStripsPrivateQueryParameters() {
        assertEquals("annas", BookDownloadRules.publisher("https://annas-archive.gd/search?q=history"));
        assertTrue(BookDownloadRules.publisherDownload("https://files.unglue.it/ebf/abcd.epub", "unglue"));
        assertFalse(BookDownloadRules.publisherDownload("https://www.fadedpage.com/link.php?file=20140519.epub", "annas"));
        for (String url : new String[]{"https://annas-archive.gd.evil.test/book", "https://user:secret@annas-archive.gd/book", "http://annas-archive.gd/book", "https://127.0.0.1/book.epub", "file:///private/book"}) assertEquals("", BookDownloadRules.publisher(url));
        assertEquals("https://annas-archive.gd/md5/abc", BookDownloadRules.sourcePage("https://annas-archive.gd/md5/abc?key=secret"));
        assertEquals("https://www.fadedpage.com/showbook.php?pid=201410E7", BookDownloadRules.sourcePage("https://www.fadedpage.com/showbook.php?pid=201410E7"));
    }
    @Test public void browserAndDownloadsStayOnPublisher() {
        assertTrue(BookDownloadRules.qdlPage("https://www.qdl.qa/en/archive/81055/vdc_100023807156.0x000001"));
        assertTrue(BookDownloadRules.qdlPdf("https://www.qdl.qa/download/pdf/81055_vdc_100023807156.0x000001_en.pdf"));
        for (String url : new String[]{"http://www.qdl.qa/en", "https://www.qdl.qa.evil.test/a", "https://evil.test@www.qdl.qa/en", "https://www.qdl.qa:8443/en", "javascript:alert(1)", "file:///data/private", "intent://qdl.qa", "https://www.qdl.qa\\@evil.test/a"}) assertFalse(url, BookDownloadRules.qdlPage(url));
        for (String url : new String[]{"https://www.qdl.qa/en", "https://www.qdl.qa/download/pdf/81055_../secret_en.pdf", "https://www.qdl.qa/download/pdf/81055_%2e%2e_en.pdf", "https://iiif.qdl.qa/download/pdf/81055_test_en.pdf"}) assertFalse(url, BookDownloadRules.qdlPdf(url));
    }
    @Test public void shortReadsPreserveCompleteSignatureAndBytes() throws Exception {
        byte[] pdf = "%PDF-1.7\nfixture".getBytes(StandardCharsets.UTF_8);
        InputStream input = new ByteArrayInputStream(pdf) { @Override public synchronized int read(byte[] b, int off, int len) { return super.read(b, off, Math.min(2, len)); } };
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        assertEquals(pdf.length, BookDownloadRules.copy(input, output, "book.pdf", pdf.length, bytes -> {}));
        assertArrayEquals(pdf, output.toByteArray());
    }
    private void rejected(String code, byte[] data, String filename, long length) throws Exception {
        try { BookDownloadRules.copy(new ByteArrayInputStream(data), new ByteArrayOutputStream(), filename, length, bytes -> {}); fail("accepted " + code); }
        catch (IOException error) { assertEquals(code, error.getMessage()); }
    }
    @Test public void challengeAndTruncatedResponsesNeverBecomeBooks() throws Exception {
        rejected("invalid", "<html>Just a moment...</html>".getBytes(StandardCharsets.UTF_8), "book.pdf", -1);
        rejected("incomplete", "%PDF-1.7".getBytes(StandardCharsets.UTF_8), "book.pdf", 100);
        rejected("incomplete", new byte[0], "book.pdf", -1);
        rejected("invalid", "PKxx".getBytes(StandardCharsets.UTF_8), "book.epub", -1);
    }
    @Test public void largeFilesStreamWithKnownAndUnknownLengths() throws Exception {
        final long size = 60L * 1024 * 1024 + 17;
        for (long expected : new long[]{size, -1}) {
            InputStream input = new InputStream() {
                long left = size;
                @Override public int read() { if (left == 0) return -1; left--; return 65; }
                @Override public int read(byte[] bytes, int offset, int length) {
                    if (left == 0) return -1;
                    int count = (int) Math.min(left, length);
                    java.util.Arrays.fill(bytes, offset, offset + count, (byte) 65);
                    left -= count;
                    return count;
                }
            };
            final long[] progress = {0};
            assertEquals(size, BookDownloadRules.copy(input, OutputStream.nullOutputStream(), "book.txt", expected, bytes -> progress[0] = bytes));
            assertEquals(size, progress[0]);
        }
        rejected("incomplete", "%PDF-1.7".getBytes(StandardCharsets.UTF_8), "book.pdf", size);
    }
    @Test public void cancellationStopsStream() throws Exception {
        try { BookDownloadRules.copy(new ByteArrayInputStream(new byte[100000]), OutputStream.nullOutputStream(), "book.txt", -1, bytes -> { throw new IOException("cancelled"); }); fail("ignored cancellation"); }
        catch (IOException error) { assertEquals("cancelled", error.getMessage()); }
    }
    @Test public void filenamesCannotEscapeStagingDirectory() throws Exception {
        assertEquals("book.pdf", BookDownloadRules.name("../../book.pdf", "application/pdf"));
        assertEquals("book.epub", BookDownloadRules.name("C:\\folder\\book.epub", "application/epub+zip"));
        assertEquals("Downloaded book.pdf", BookDownloadRules.name(null, "application/pdf"));
        try { BookDownloadRules.name("program.apk", "application/vnd.android.package-archive"); fail("accepted executable"); }
        catch (IOException error) { assertEquals("unsupported", error.getMessage()); }
    }
    @Test public void attributionNeverPersistsSessionParameters() {
        assertEquals("memory", BookDownloadRules.publisher("https://library.memoryoftheworld.org/"));
        assertEquals("", BookDownloadRules.publisher("https://library.memoryoftheworld.org.evil.test/"));
        assertEquals("https://library.memoryoftheworld.org/#/book/976737d4-071b-5469-8323-f63e02102152", BookDownloadRules.sourcePage("https://library.memoryoftheworld.org/?token=private#/book/976737d4-071b-5469-8323-f63e02102152"));
        assertEquals("https://www.qdl.qa/en/archive/book", BookDownloadRules.sourcePage("https://qdl.qa/en/archive/book?token=private#fragment"));
        assertEquals("", BookDownloadRules.sourcePage("https://other.test/book"));
    }
}
