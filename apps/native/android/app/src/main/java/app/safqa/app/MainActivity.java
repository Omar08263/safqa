package app.safqa.app;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.graphics.Color;
import android.os.Bundle;
import android.view.Window;
import android.webkit.WebSettings;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

/**
 * Safqa / Safqa Hub: the real web app, bundled in the APK and served from assets/public at the site's own origin
 * (server.hostname), so CORS, cookies and saved logins behave exactly like the site. Native bits live in
 * SafqaShellPlugin + the Capacitor plugins; the web side is apps/web/src/lib/native.ts and apps/admin/public/native.js.
 */
public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SafqaShellPlugin.class);
        super.onCreate(savedInstanceState);
        Window win = getWindow();
        if (win != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            int bg = Color.parseColor("#0A0908");
            win.setStatusBarColor(bg);
            win.setNavigationBarColor(bg);
        }
        WebView wv = bridge.getWebView();
        bridge.setWebViewClient(new SafqaWebViewClient(bridge, getAssets(), getString(R.string.site_host)));
        WebSettings s = wv.getSettings();
        s.setTextZoom(100); // the site does its own font sizing; the system font scale would break the layout
        // Seamless system audio on app launch (Web Audio API opening chime without needing a tap or toggle button)
        s.setMediaPlaybackRequiresUserGesture(false);
        // Defensive WebView hardening: block file-URL cross-origin access and mixed HTTP content
        s.setAllowFileAccess(false);
        s.setAllowFileAccessFromFileURLs(false);
        s.setAllowUniversalAccessFromFileURLs(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            s.setSafeBrowsingEnabled(true);
        }
        wv.setOverScrollMode(WebView.OVER_SCROLL_NEVER); // our own pull-to-refresh draws the glow
        handleIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        handleIntent(intent);
    }

    /** Site links (App Links, incl. the Google sign-in return) and shared text open inside the bundled app. */
    private void handleIntent(Intent i) {
        if (i == null || bridge == null) return;
        String host = getString(R.string.site_host);
        String target = null;
        if (Intent.ACTION_VIEW.equals(i.getAction()) && i.getData() != null) {
            Uri u = i.getData();
            if ("https".equals(u.getScheme()) && host.equals(u.getHost())) {
                target = u.toString();
            } else if ("safqa".equalsIgnoreCase(u.getScheme()) && "auth".equalsIgnoreCase(u.getHost())) {
                String p = u.getPath();
                if (p == null || p.isEmpty() || "/callback".equals(p)) {
                    String q = u.getEncodedQuery() != null ? "?" + u.getEncodedQuery() : "";
                    String f = u.getEncodedFragment() != null ? "#" + u.getEncodedFragment() : "";
                    target = "https://" + host + "/auth" + (p == null || p.isEmpty() ? "/callback" : p) + q + f;
                }
            }
        } else if (Intent.ACTION_SEND.equals(i.getAction()) && "text/plain".equals(i.getType()) && getResources().getBoolean(R.bool.share_to_search)) {
            String t = i.getStringExtra(Intent.EXTRA_TEXT);
            if (t != null && !t.trim().isEmpty()) target = "https://" + host + "/search?q=" + Uri.encode(t.trim());
        }
        if (target == null) return;
        final String url = target;
        final WebView wv = bridge.getWebView();
        wv.post(() -> wv.loadUrl(url));
    }
}
