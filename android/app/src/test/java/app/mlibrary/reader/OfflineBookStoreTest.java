package app.mlibrary.reader;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;
import static org.junit.Assert.*;

public class OfflineBookStoreTest {
    @Rule public TemporaryFolder temp = new TemporaryFolder();

    private OfflineBookStore restart() throws IOException {
        return new OfflineBookStore(temp.getRoot(), directory -> {});
    }

    private String stage(OfflineBookStore store, String id, String header, byte... bytes) throws IOException {
        String token = store.begin(id, bytes.length, header);
        store.append(token, 0, bytes);
        return token;
    }

    private void check(OfflineBookStore store, String id, String header, byte... bytes) throws IOException {
        OfflineBookStore.Book book = store.get(id);
        assertEquals(id, book.id());
        assertEquals(header, book.metadata());
        assertEquals(temp.getRoot(), book.file().getParentFile());
        assertArrayEquals(bytes, Files.readAllBytes(book.file().toPath()));
    }

    @Test public void interruptedReplacementKeepsPublishedGenerationAndCleansStaging() throws Exception {
        OfflineBookStore store = restart();
        String id = "archive:../unsafe/الكتاب", header = "Crème\nالكتاب";
        byte[] first = {1, 2, 3};
        store.finish(stage(store, id, header, first));
        String replacement = store.begin(id, 5, "new");
        store.append(replacement, 0, new byte[]{4, 5});
        stage(store, "new book", "other", first);
        OfflineBookStore reopened = restart();
        check(reopened, id, header, first);
        assertEquals(List.of(id), reopened.list());
        assertNull(reopened.get("new book"));
        assertEquals(2, temp.getRoot().list().length);
    }

    @Test public void directorySyncFailuresExposeExactlyOneWholeVersion() throws Exception {
        byte[] old = {1}, replacement = {4, 5};
        OfflineBookStore original = restart();
        original.finish(stage(original, "book", "old", old));
        for (int failAt : new int[]{1, 2}) {
            AtomicInteger calls = new AtomicInteger();
            OfflineBookStore store = new OfflineBookStore(temp.getRoot(), directory -> {
                if (calls.incrementAndGet() == failAt) throw new IOException("Shutdown");
            });
            String token = stage(store, "book", "replacement", replacement);
            assertThrows(IOException.class, () -> store.finish(token));
            store.abort(token);
            if (failAt == 1) check(restart(), "book", "old", old);
            else check(restart(), "book", "replacement", replacement);
            assertEquals(2, temp.getRoot().list().length);
        }
    }

    @Test public void offsetAndLengthErrorsCannotPublishPartialBooks() throws Exception {
        OfflineBookStore store = restart();
        String token = store.begin("book", 3, "metadata");
        store.append(token, 0, new byte[]{7});
        assertThrows(IOException.class, () -> store.append(token, 0, new byte[]{7}));
        assertThrows(IOException.class, () -> store.append(token, 2, new byte[]{7}));
        assertThrows(IOException.class, () -> store.append(token, 1, new byte[]{1, 2, 3}));
        assertThrows(IOException.class, () -> store.finish(token));
        assertNull(store.get("book"));
        store.append(token, 1, new byte[]{8, 9});
        store.finish(token);
        String large = store.begin("book", 1L << 33, "large");
        store.append(large, 0, new byte[]{1});
        assertThrows(IOException.class, () -> store.finish(large));
        store.abort(large);
        check(restart(), "book", "metadata", new byte[]{7, 8, 9});
    }

    @Test public void olderTransfersCannotOverwriteNewerCommitOrUndoDeletion() throws Exception {
        OfflineBookStore store = restart();
        byte[] first = {1}, second = {2};
        String older = stage(store, "book", "old", first);
        String independent = stage(store, "elsewhere", "independent", first);
        store.finish(stage(store, "book", "latest", second));
        assertThrows(IOException.class, () -> store.finish(older));
        check(store, "book", "latest", second);
        String late = stage(store, "book", "late", first);
        store.remove("book");
        assertThrows(IOException.class, () -> store.finish(late));
        store.finish(independent);
        assertEquals(List.of("elsewhere"), restart().list());
    }

    @Test public void unreadableManifestPreservesBytesAndIsolatesDamage() throws Exception {
        OfflineBookStore store = restart();
        store.finish(stage(store, "unknown", "old", new byte[]{1}));
        File file = store.get("unknown").file();
        File manifest = temp.getRoot().listFiles(f -> f.getName().endsWith(".meta"))[0];
        Files.write(manifest.toPath(), new byte[]{0});
        store.finish(stage(store, "healthy", "good", new byte[]{2}));
        OfflineBookStore reopened = restart();
        assertEquals(List.of("healthy"), reopened.list());
        assertThrows(IOException.class, () -> reopened.get("unknown"));
        assertTrue(file.isFile());
        reopened.finish(stage(reopened, "unknown", "repaired", new byte[]{3}));
        check(restart(), "unknown", "repaired", new byte[]{3});
    }
}
