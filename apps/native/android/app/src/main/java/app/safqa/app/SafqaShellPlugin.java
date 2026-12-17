package app.safqa.app;

import android.app.Activity;
import android.graphics.Color;
import android.view.View;
import android.view.Window;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Small native helpers for the web layer: system-bar colour that follows the site's theme, app/build info. */
@CapacitorPlugin(name = "SafqaShell")
public class SafqaShellPlugin extends Plugin {
    /** { color: '#rrggbb', dark: boolean } -> window/decor background behind the bars + light/dark bar icons. */
    @PluginMethod
    public void setChrome(PluginCall call) {
        String color = call.getString("color", null);
        Boolean dark = call.getBoolean("dark", true);
        Activity a = getActivity();
        a.runOnUiThread(() -> {
            try {
                Window w = a.getWindow();
                if (color != null) {
                    int c = Color.parseColor(color);
                    w.getDecorView().setBackgroundColor(c);
                    w.setStatusBarColor(c);
                    w.setNavigationBarColor(c);
                }
                WindowInsetsControllerCompat ic = WindowCompat.getInsetsController(w, w.getDecorView());
                ic.setAppearanceLightStatusBars(!dark);
                ic.setAppearanceLightNavigationBars(!dark);
                call.resolve();
            } catch (Exception e) {
                call.reject("bad color");
            }
        });
    }

    @PluginMethod
    public void info(PluginCall call) {
        JSObject o = new JSObject();
        o.put("flavor", BuildConfig.FLAVOR);
        o.put("versionName", BuildConfig.VERSION_NAME);
        o.put("versionCode", BuildConfig.VERSION_CODE);
        o.put("releasePrefix", getContext().getString(R.string.release_prefix));
        o.put("sdk", android.os.Build.VERSION.SDK_INT);
        call.resolve(o);
    }
}
