package app.mlibrary.reader;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.JSObject;
import androidx.core.view.ViewCompat;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "ReaderWindow")
public class ReaderWindowPlugin extends Plugin {
    private boolean fullscreen;
    private void apply() {
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(
            getActivity().getWindow(), getActivity().getWindow().getDecorView());
        controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        if (fullscreen) controller.hide(WindowInsetsCompat.Type.systemBars());
        else controller.show(WindowInsetsCompat.Type.systemBars());
    }
    @PluginMethod public void setFullscreen(PluginCall call) {
        fullscreen = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        getActivity().runOnUiThread(() -> { apply(); call.resolve(); });
    }
    @PluginMethod public void gestureInsets(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            WindowInsetsCompat window = ViewCompat.getRootWindowInsets(getActivity().getWindow().getDecorView());
            androidx.core.graphics.Insets insets = window == null ? androidx.core.graphics.Insets.NONE : window.getInsets(WindowInsetsCompat.Type.systemGestures());
            float density = getActivity().getResources().getDisplayMetrics().density;
            call.resolve(new JSObject().put("left", insets.left / density).put("right", insets.right / density));
        });
    }
    @Override protected void handleOnResume() {
        super.handleOnResume();
        getActivity().runOnUiThread(this::apply);
    }
}
