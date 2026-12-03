package app.mlibrary.reader;

import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.provider.Settings;
import android.view.WindowManager;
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
    private boolean focusRequested, focusApplied;
    private int previousFilter = NotificationManager.INTERRUPTION_FILTER_ALL;
    private float brightness = -1f, previousBrightness = -1f;
    private boolean brightnessApplied;
    private NotificationManager notifications() {
        return (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
    }
    private SharedPreferences comfortPreferences() {
        return getContext().getSharedPreferences("reader-comfort", Context.MODE_PRIVATE);
    }
    @Override public void load() {
        SharedPreferences saved = comfortPreferences();
        focusApplied = saved.getBoolean("applied", false);
        previousFilter = saved.getInt("previousFilter", NotificationManager.INTERRUPTION_FILTER_ALL);
        // Recover an interrupted reading session without enabling focus on launch.
        try { stopDnd(); } catch (SecurityException ignored) { }
    }
    private void startDnd() {
        if (!focusRequested || focusApplied || !notifications().isNotificationPolicyAccessGranted()) return;
        previousFilter = notifications().getCurrentInterruptionFilter();
        // Never weaken a stricter DND setting that the user already enabled.
        if (Build.VERSION.SDK_INT < 35 &&
            (previousFilter == NotificationManager.INTERRUPTION_FILTER_NONE ||
             previousFilter == NotificationManager.INTERRUPTION_FILTER_ALARMS)) return;
        comfortPreferences().edit().putBoolean("applied", true)
            .putInt("previousFilter", previousFilter).apply();
        notifications().setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_ALARMS);
        focusApplied = true;
    }
    private void stopDnd() {
        if (!focusApplied) return;
        if (notifications().isNotificationPolicyAccessGranted()) {
            int restore = ReaderComfortRules.restoreFilter(Build.VERSION.SDK_INT,
                previousFilter, notifications().getCurrentInterruptionFilter());
            if (restore != 0) notifications().setInterruptionFilter(restore);
        }
        focusApplied = false;
        comfortPreferences().edit().remove("applied").remove("previousFilter").apply();
    }
    private void applyBrightness() {
        WindowManager.LayoutParams attributes = getActivity().getWindow().getAttributes();
        if (brightness < 0) { restoreBrightness(); return; }
        if (!brightnessApplied) previousBrightness = attributes.screenBrightness;
        attributes.screenBrightness = brightness;
        getActivity().getWindow().setAttributes(attributes);
        brightnessApplied = true;
    }
    private void restoreBrightness() {
        if (!brightnessApplied) return;
        WindowManager.LayoutParams attributes = getActivity().getWindow().getAttributes();
        attributes.screenBrightness = previousBrightness;
        getActivity().getWindow().setAttributes(attributes);
        brightnessApplied = false;
    }
    private JSObject comfortState() {
        return new JSObject().put("permission", notifications().isNotificationPolicyAccessGranted())
            .put("enabled", focusRequested)
            .put("active", focusRequested && notifications().getCurrentInterruptionFilter() != NotificationManager.INTERRUPTION_FILTER_ALL);
    }
    @PluginMethod public void getComfortState(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            ((MainActivity) getActivity()).publishReaderFocus();
            call.resolve(comfortState());
        });
    }
    @PluginMethod public void setKeepAwake(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", true));
        getActivity().runOnUiThread(() -> {
            ((MainActivity) getActivity()).setReaderKeepAwake(enabled);
            call.resolve();
        });
    }
    @PluginMethod public void requestDndAccess(PluginCall call) {
        try {
            getActivity().startActivity(new Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS));
            call.resolve();
        } catch (Exception error) { call.reject("Do Not Disturb settings are unavailable", error); }
    }
    @PluginMethod public void setDoNotDisturb(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        if (enabled && !notifications().isNotificationPolicyAccessGranted()) {
            call.reject("Allow Do Not Disturb access in Android settings first", "DND_PERMISSION_REQUIRED");
            return;
        }
        try {
            focusRequested = enabled;
            if (enabled) startDnd(); else stopDnd();
            call.resolve(comfortState());
        } catch (SecurityException error) { call.reject("Do Not Disturb access was revoked", error); }
    }
    @PluginMethod public void setBrightness(PluginCall call) {
        Double value = call.getDouble("value", -1.0);
        if (value == null || !Double.isFinite(value)) { call.reject("Invalid brightness"); return; }
        brightness = ReaderComfortRules.brightness(value);
        getActivity().runOnUiThread(() -> { applyBrightness(); call.resolve(); });
    }
    @PluginMethod public void endReading(PluginCall call) {
        focusRequested = false;
        brightness = -1f;
        getActivity().runOnUiThread(() -> {
            ((MainActivity) getActivity()).setReaderKeepAwake(false);
            try { stopDnd(); } catch (SecurityException ignored) { }
            restoreBrightness();
            call.resolve();
        });
    }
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
        getActivity().runOnUiThread(() -> {
            apply(); applyBrightness();
            try { startDnd(); } catch (SecurityException ignored) { }
            notifyListeners("comfortChanged", comfortState());
        });
    }
    @Override protected void handleOnPause() {
        try { stopDnd(); } catch (SecurityException ignored) { }
        restoreBrightness();
        super.handleOnPause();
    }
    @Override protected void handleOnDestroy() {
        focusRequested = false;
        try { stopDnd(); } catch (SecurityException ignored) { }
        restoreBrightness();
        super.handleOnDestroy();
    }
}
