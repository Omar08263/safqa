package app.safqa.app;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.view.Window;
import androidx.browser.customtabs.CustomTabsIntent;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

/** Small native helpers for the web layer: system-bar colour, Chrome Custom Tabs for Google OAuth, app/build info. */
@CapacitorPlugin(name = "SafqaShell")
public class SafqaShellPlugin extends Plugin {
    private static final Set<String> AUTH_HOSTS = new HashSet<>(Arrays.asList(
        "accounts.google.com",
        "safqaeg.pages.dev",
        "safqa-api.safqaeg.workers.dev"
    ));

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

    /** Open Google OAuth in Chrome Custom Tabs so Android uses the user's already-signed-in Google account. */
    @PluginMethod
    public void openAuthTab(PluginCall call) {
        String rawUrl = call.getString("url", null);
        if (rawUrl == null || rawUrl.isEmpty()) {
            call.reject("missing url");
            return;
        }
        Uri uri = Uri.parse(rawUrl);
        String scheme = uri.getScheme();
        String host = uri.getHost();
        if (!"https".equalsIgnoreCase(scheme) || host == null || !AUTH_HOSTS.contains(host.toLowerCase())) {
            call.reject("untrusted auth url");
            return;
        }
        Activity a = getActivity();
        if (a == null) {
            call.reject("no activity");
            return;
        }
        a.runOnUiThread(() -> {
            try {
                CustomTabsIntent customTabs = new CustomTabsIntent.Builder()
                    .setShowTitle(true)
                    .build();
                customTabs.launchUrl(a, uri);
                call.resolve();
            } catch (Exception e) {
                try {
                    a.startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    call.resolve();
                } catch (Exception e2) {
                    call.reject("could not open browser");
                }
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
