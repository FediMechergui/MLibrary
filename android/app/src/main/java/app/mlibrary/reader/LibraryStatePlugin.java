package app.mlibrary.reader;

import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteDatabaseCorruptException;
import android.database.sqlite.SQLiteStatement;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * A single commit covers the shelf, positions, sync clocks and notes. Capacitor
 * runs plugin methods off the UI thread. Keep the disk work on that same queue
 * so a later save cannot overtake an earlier one.
 */
@CapacitorPlugin(name = "LibraryState")
public final class LibraryStatePlugin extends Plugin {
    // Cover and quote art can exceed Android's CursorWindow size.
    private static final int PART = 128 * 1024;
    private SQLiteDatabase database;

    private SQLiteDatabase open() throws IOException {
        if (database != null && database.isOpen()) return database;
        SQLiteDatabase db = SQLiteDatabase.openDatabase(
            getContext().getDatabasePath("library-v1.db").getAbsolutePath(), null,
            SQLiteDatabase.CREATE_IF_NECESSARY | SQLiteDatabase.NO_LOCALIZED_COLLATORS,
            broken -> {
                // Android's default corruption handler deletes the entire file.
                throw new SQLiteDatabaseCorruptException("Library needs recovery");
            });
        try {
            db.execSQL("PRAGMA synchronous=FULL");
            db.execSQL("CREATE TABLE IF NOT EXISTS library (" +
                "section TEXT, name TEXT, part INTEGER, data BLOB NOT NULL," +
                "PRIMARY KEY(section, name, part))");
            database = db;
            return db;
        } catch (RuntimeException error) {
            db.close();
            throw error;
        }
    }

    @PluginMethod
    public synchronized void read(PluginCall call) {
        try {
            SQLiteDatabase db = open();
            JSObject result = new JSObject();
            db.beginTransaction();
            try {
                int revision = db.getVersion();
                result.put("revision", revision);
                if (revision != 0) result.put("json", snapshot(db).toString());
                db.setTransactionSuccessful();
            } finally {
                db.endTransaction();
            }
            call.resolve(result);
        } catch (Exception error) {
            call.reject("Cannot read saved library");
        }
    }

    private static JSONObject snapshot(SQLiteDatabase db) throws Exception {
        JSONObject state = null, shelf = new JSONObject(), marks = new JSONObject();
        try (Cursor rows = db.rawQuery(
            "SELECT section,name,part,data FROM library ORDER BY section,name,part", null)) {
            boolean more = rows.moveToFirst();
            while (more) {
                String section = rows.getString(0), name = rows.getString(1);
                ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                int part = 0;
                do {
                    if (rows.getInt(2) != part++) throw new IOException("Incomplete record");
                    bytes.write(rows.getBlob(3));
                    more = rows.moveToNext();
                } while (more && section.equals(rows.getString(0)) && name.equals(rows.getString(1)));
                JSONObject value = new JSONObject(bytes.toString("UTF-8"));
                switch (section) {
                    case "state": state = value; break;
                    case "shelf": shelf.put(name, value); break;
                    case "marks": marks.put(name, value); break;
                    default: throw new IOException("Unknown section");
                }
            }
        }
        if (state == null || state.getInt("version") != 1) throw new IOException("Missing library");
        return state.put("shelf", shelf).put("marks", marks);
    }

    @PluginMethod
    public synchronized void write(PluginCall call) {
        try {
            SQLiteDatabase db = open();
            int expected = call.getInt("revision", -1);
            JSONArray changes = call.getData().getJSONArray("changes");
            db.beginTransaction();
            try (SQLiteStatement insert = db.compileStatement("INSERT INTO library VALUES (?,?,?,?)")) {
                // Prevent an outdated WebView (e.g. after activity recreation)
                // from rolling back a newer save.
                if (expected != db.getVersion()) throw new IOException("Stale writer");
                writeRow(db, insert, "state", "", call.getData().getString("state"));
                for (int i = 0; i < changes.length(); i++) {
                    JSONObject row = changes.getJSONObject(i);
                    String section = row.getString("section");
                    if (!section.equals("shelf") && !section.equals("marks"))
                        throw new IOException("Invalid section");
                    writeRow(db, insert, section, row.getString("id"),
                        row.has("value") ? row.getString("value") : null);
                }
                db.setVersion(expected + 1);
                db.setTransactionSuccessful();
            } finally {
                db.endTransaction();
            }
            call.resolve();
        } catch (Exception error) {
            call.reject("Cannot commit library changes");
        }
    }

    private static void writeRow(SQLiteDatabase db, SQLiteStatement insert, String section,
                                 String name, String json) {
        db.delete("library", "section=? AND name=?", new String[]{section, name});
        if (json == null) return;
        byte[] data = json.getBytes(StandardCharsets.UTF_8);
        insert.bindString(1, section);
        insert.bindString(2, name);
        for (int offset = 0; offset < data.length; offset += PART) {
            insert.bindLong(3, offset / PART);
            insert.bindBlob(4, data.length <= PART ? data :
                java.util.Arrays.copyOfRange(data, offset, Math.min(data.length, offset + PART)));
            insert.executeInsert();
        }
    }

    @Override protected synchronized void handleOnDestroy() {
        if (database != null) database.close();
        database = null;
    }
}
