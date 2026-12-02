package app.mlibrary.reader;

import com.getcapacitor.BridgeActivity;
import android.os.Bundle;
import android.view.MotionEvent;

public class MainActivity extends BridgeActivity {
    private boolean readerTouchActive;

    private void publishReaderTouch(boolean active) {
        if (readerTouchActive == active) return;
        readerTouchActive = active;
        if (getBridge() == null || getBridge().getWebView() == null) return;
        // Android's native selection UI can cancel DOM pointer/touch events
        // before the finger is released. Preserve the real window contact state.
        String value = active ? "true" : "false";
        getBridge().getWebView().evaluateJavascript(
            "window.__mlibraryNativeTouchActive=" + value + ";" +
            "window.dispatchEvent(new CustomEvent('mlibrary-reader-contact',{detail:" + value + "}));",
            null);
    }

    @Override public boolean dispatchTouchEvent(MotionEvent event) {
        int action = event.getActionMasked();
        if (action == MotionEvent.ACTION_DOWN) publishReaderTouch(true);
        else if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) publishReaderTouch(false);
        return super.dispatchTouchEvent(event);
    }

    @Override public void onPause() {
        publishReaderTouch(false);
        super.onPause();
    }

    @Override public void onCreate(Bundle state) {
        registerPlugin(BookImportPlugin.class);
        registerPlugin(ReaderWindowPlugin.class);
        super.onCreate(state);
    }
}
