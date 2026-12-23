package app.mlibrary.reader;

import com.getcapacitor.BridgeActivity;
import android.os.Bundle;
import android.view.MotionEvent;
import android.view.WindowManager;

public class MainActivity extends BridgeActivity {
    private boolean readerTouchActive;
    private boolean readerResumed, readerWindowFocused, readerKeepAwake;

    public boolean isReaderInteractive() { return readerResumed && readerWindowFocused; }

    public void setReaderKeepAwake(boolean enabled) {
        readerKeepAwake = enabled;
        applyReaderAwake();
    }

    private void applyReaderAwake() {
        // Own the WebView's request itself: clearing only the Window flag leaves
        // a WebView keepScreenOn request able to reassert it after a layout.
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (getBridge() != null && getBridge().getWebView() != null)
            getBridge().getWebView().setKeepScreenOn(readerKeepAwake && readerResumed);
    }

    public void publishReaderFocus() {
        boolean active = isReaderInteractive();
        applyReaderAwake();
        if (!active) publishReaderTouch(false);
        if (getBridge() == null || getBridge().getWebView() == null) return;
        String value = active ? "true" : "false";
        getBridge().getWebView().evaluateJavascript(
            "window.__mlibraryReaderActive=" + value + ";" +
            "window.dispatchEvent(new CustomEvent('mlibrary-reader-focus'));", null);
    }

    @Override public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        readerWindowFocused = hasFocus;
        publishReaderFocus();
    }

    @Override public void onResume() {
        super.onResume();
        readerResumed = true;
        publishReaderFocus();
    }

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
        readerResumed = false;
        publishReaderFocus();
        publishReaderTouch(false);
        super.onPause();
    }

    @Override public void onDestroy() {
        readerKeepAwake = false;
        applyReaderAwake();
        super.onDestroy();
    }

    @Override public void onCreate(Bundle state) {
        registerPlugin(BookImportPlugin.class);
        registerPlugin(LibraryStatePlugin.class);
        registerPlugin(OfflineBooksPlugin.class);
        registerPlugin(ReaderWindowPlugin.class);
        super.onCreate(state);
    }
}
