package app.mlibrary.reader;

import android.net.Uri;
import android.system.ErrnoException;
import android.system.Os;
import android.system.OsConstants;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileDescriptor;
import java.io.IOException;
import java.util.Base64;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name = "OfflineBooks")
public final class OfflineBooksPlugin extends Plugin {
    // Shared across activity recreations so cleanup cannot race an active save.
    private static final ExecutorService IO = Executors.newSingleThreadExecutor();
    private static OfflineBookStore store;

    private static void syncDirectory(File directory) throws IOException {
        try {
            FileDescriptor fd = Os.open(directory.getPath(), OsConstants.O_RDONLY, 0);
            try { Os.fsync(fd); } finally { Os.close(fd); }
        } catch (ErrnoException error) { throw new IOException(error); }
    }

    private interface Operation { JSObject run(OfflineBookStore books) throws Exception; }

    private void execute(PluginCall call, Operation operation) {
        File directory = new File(getContext().getFilesDir(), "offline-books");
        IO.execute(() -> {
            try {
                if (store == null) store = new OfflineBookStore(directory, OfflineBooksPlugin::syncDirectory);
                call.resolve(operation.run(store));
            } catch (Exception error) { call.reject("Could not " + call.getMethodName() + " offline book"); }
        });
    }

    @PluginMethod public void begin(PluginCall call) {
        execute(call, books -> {
            String id = call.getString("id"), metadata = call.getString("metadata");
            JSONObject header = new JSONObject(metadata);
            if (!header.getString("id").equals(id) || !header.getString("type").matches("text|pdf|epub"))
                throw new IOException("Invalid book header");
            String token = books.begin(id, call.getData().getLong("size"), metadata);
            return new JSObject().put("token", token);
        });
    }

    @PluginMethod public void append(PluginCall call) {
        execute(call, books -> {
            books.append(call.getString("token"), call.getData().getLong("offset"),
                Base64.getDecoder().decode(call.getString("data")));
            return null;
        });
    }

    @PluginMethod public void finish(PluginCall call) {
        execute(call, books -> { books.finish(call.getString("token")); return null; });
    }

    @PluginMethod public void abort(PluginCall call) {
        execute(call, books -> { books.abort(call.getString("token")); return null; });
    }

    @PluginMethod public void get(PluginCall call) {
        execute(call, books -> {
            OfflineBookStore.Book book = books.get(call.getString("id"));
            if (book == null) return new JSObject();
            return new JSObject().put("path", Uri.fromFile(book.file()).toString())
                .put("size", book.size()).put("metadata", book.metadata());
        });
    }

    @PluginMethod public void list(PluginCall call) {
        execute(call, books -> new JSObject().put("ids", new JSONArray(books.list())));
    }

    @PluginMethod public void remove(PluginCall call) {
        execute(call, books -> { books.remove(call.getString("id")); return null; });
    }
}
