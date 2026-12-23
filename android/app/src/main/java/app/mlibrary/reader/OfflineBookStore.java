package app.mlibrary.reader;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.*;

/**
 * One writer queue per app process. Each save owns a new file until an atomic
 * manifest replacement publishes it. Nothing ever truncates the previous book.
 */
final class OfflineBookStore {
    interface DirectorySync { void sync(File directory) throws IOException; }
    record Book(String id, String metadata, long size, File file) {}

    private final File directory;
    private final DirectorySync sync;
    private final Map<String, Book> pending = new LinkedHashMap<>();

    OfflineBookStore(File directory, DirectorySync sync) throws IOException {
        this.directory = directory;
        this.sync = sync;
        if (!directory.isDirectory()) {
            Files.createDirectories(directory.toPath());
            sync.sync(directory.getParentFile());
        }
        // Run once before accepting writes. Keep every generation if we cannot
        // establish which one is current, e.g. after a transient read error.
        for (File file : files()) {
            String name = file.getName();
            if (name.endsWith(".part")) file.delete();
            if (!name.matches("[a-zA-Z0-9_-]{43}\\.[0-9a-f-]{36}\\.book")) continue;
            try {
                Book book = read(name.substring(0, 43));
                if (book == null || !book.file().equals(file)) file.delete();
            } catch (IOException uncertain) { /* Never discard a potentially recoverable copy. */ }
        }
    }

    private File[] files() throws IOException {
        File[] result = directory.listFiles();
        if (result == null) throw new IOException("Could not list offline books");
        return result;
    }

    private static String key(String id) throws IOException {
        if (id == null || id.trim().isEmpty() || id.length() > 4096 ||
            id.indexOf('\0') >= 0 || !StandardCharsets.UTF_8.newEncoder().canEncode(id))
            throw new IOException("Invalid book ID");
        try {
            byte[] hash = MessageDigest.getInstance("SHA-256").digest(id.getBytes(StandardCharsets.UTF_8));
            return Base64.getUrlEncoder().withoutPadding().encodeToString(hash);
        } catch (NoSuchAlgorithmException unavailable) { throw new IOException(unavailable); }
    }

    private File manifest(String key) { return new File(directory, key + ".meta"); }

    private Book read(String key) throws IOException {
        File pointer = manifest(key);
        Properties values = new Properties();
        try (InputStream in = Files.newInputStream(pointer.toPath())) {
            values.load(in);
        } catch (java.nio.file.NoSuchFileException absent) {
            return null;
        } catch (IllegalArgumentException corrupt) {
            throw new IOException("Unreadable offline manifest", corrupt);
        }
        String id = values.getProperty("id"), token = values.getProperty("token", "");
        String metadata = values.getProperty("metadata", "");
        if (!key(id).equals(key) || !token.matches("[a-f0-9-]{36}") || metadata.isEmpty())
            throw new IOException("Invalid offline manifest");
        File file = new File(directory, key + "." + token + ".book");
        long size = file.length();
        if (!file.isFile() || size <= 0 || !Long.toString(size).equals(values.getProperty("size")))
            throw new IOException("Incomplete offline book");
        return new Book(id, metadata, size, file);
    }

    Book get(String id) throws IOException { return read(key(id)); }

    List<String> list() throws IOException {
        List<String> ids = new ArrayList<>();
        for (File file : files()) {
            String name = file.getName();
            if (!name.endsWith(".meta")) continue;
            try {
                Book book = read(name.substring(0, name.length() - 5));
                if (book != null) ids.add(book.id());
            } catch (IOException invalid) { /* Isolate damage to this entry; get surfaces the error. */ }
        }
        return ids;
    }

    String begin(String id, long size, String metadata) throws IOException {
        if (size <= 0 || metadata == null || metadata.isEmpty()) throw new IOException("Invalid book");
        String token = UUID.randomUUID().toString();
        File file = new File(directory, key(id) + "." + token + ".book");
        Files.createFile(file.toPath());
        pending.put(token, new Book(id, metadata, size, file));
        return token;
    }

    private Book writing(String token) throws IOException {
        Book book = pending.get(token);
        if (book == null) throw new IOException("Unknown or superseded book transfer");
        return book;
    }

    void append(String token, long offset, byte[] bytes) throws IOException {
        Book book = writing(token);
        if (offset != book.file().length() || bytes.length == 0 || bytes.length > book.size() - offset)
            throw new IOException("Invalid book chunk");
        try (FileOutputStream out = new FileOutputStream(book.file(), true)) { out.write(bytes); }
    }

    void abort(String token) {
        Book book = pending.remove(token);
        if (book != null) book.file().delete();
    }

    void finish(String token) throws IOException {
        Book book = writing(token);
        if (book.file().length() != book.size()) throw new IOException("Incomplete book transfer");
        String key = key(book.id());
        Book old = null;
        try { old = read(key); } catch (IOException recoverable) { /* Allow a fresh copy to repair this ID. */ }
        try (FileOutputStream out = new FileOutputStream(book.file(), true)) { out.getFD().sync(); }
        Properties values = new Properties();
        values.setProperty("id", book.id());
        values.setProperty("size", Long.toString(book.size()));
        values.setProperty("token", token);
        values.setProperty("metadata", book.metadata());
        File part = new File(directory, key + ".part");
        try {
            try (FileOutputStream out = new FileOutputStream(part)) {
                values.store(out, null);
                out.getFD().sync();
            }
            sync.sync(directory);
            Files.move(part.toPath(), manifest(key).toPath(),
                StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
        } finally { part.delete(); }
        // After publication an abort (including after a failed directory sync)
        // must never unlink the committed file. Retire older writers in order.
        Iterator<Book> writers = pending.values().iterator();
        while (writers.hasNext()) {
            Book item = writers.next();
            if (item == book) { writers.remove(); break; }
            if (item.id().equals(book.id())) { writers.remove(); item.file().delete(); }
        }
        sync.sync(directory);
        if (old != null) old.file().delete();
    }

    void remove(String id) throws IOException {
        String key = key(id);
        pending.values().removeIf(book -> {
            if (!book.id().equals(id)) return false;
            book.file().delete();
            return true;
        });
        Files.deleteIfExists(manifest(key).toPath());
        sync.sync(directory);
        for (File file : files())
            if (file.getName().startsWith(key + ".") && file.getName().endsWith(".book"))
                Files.deleteIfExists(file.toPath());
    }
}
