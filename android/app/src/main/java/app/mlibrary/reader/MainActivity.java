package app.mlibrary.reader;

import com.getcapacitor.BridgeActivity;
import android.os.Bundle;

public class MainActivity extends BridgeActivity {
    @Override public void onCreate(Bundle state) {
        registerPlugin(BookImportPlugin.class);
        registerPlugin(ReaderWindowPlugin.class);
        super.onCreate(state);
    }
}
