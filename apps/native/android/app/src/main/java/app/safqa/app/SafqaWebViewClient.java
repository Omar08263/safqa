package app.safqa.app;

import android.app.Activity;
import android.content.Intent;
import android.content.res.AssetManager;
import android.net.Uri;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import androidx.browser.customtabs.CustomTabsIntent;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;
import java.io.IOException;
import java.io.InputStream;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Bundle first, network second + restricted navigation hosts:
 * - Requests to the site's host are answered from the APK when bundled (instant, offline-first).
 * - Google OAuth (accounts.google.com) ALWAYS opens in Chrome Custom Tabs (never inside the isolated WebView)
 *   so Android uses the user's already-signed-in Google account with 1-tap sign-in.
 * - External store links open safely in the system browser.
 */
public class SafqaWebViewClient extends BridgeWebViewClient {
    private static final Set<String> ALLOWED_HOSTS = new HashSet<>(Arrays.asList(
        "safqaeg.pages.dev",
        "safqa-admin.pages.dev",
        "safqa-api.safqaeg.workers.dev",
        "challenges.cloudflare.com"
    ));
    private final Bridge br;
    private static long lastRecreate = 0;
    private final AssetManager assets;
    private final String host;
    private final ConcurrentHashMap<String, Boolean> known = new ConcurrentHashMap<>();

    public SafqaWebViewClient(Bridge bridge, AssetManager assets, String host) {
        super(bridge);
        this.br = bridge;
        this.assets = assets;
        this.host = host;
    }

    @Override
    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        Uri u = request.getUrl();
        if (u != null && request.isForMainFrame()) {
            String scheme = u.getScheme();
            String h = u.getHost();
            if ("https".equalsIgnoreCase(scheme) && h != null) {
                String lower = h.toLowerCase();
                if ("accounts.google.com".equals(lower)) {
                    Activity a = br.getActivity();
                    if (a != null) {
                        try {
                            new CustomTabsIntent.Builder().setShowTitle(true).build().launchUrl(a, u);
                        } catch (Exception ignored) {
                            try { a.startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored2) {}
                        }
                    }
                    return true;
                }
                if (host.equalsIgnoreCase(h) || ALLOWED_HOSTS.contains(lower)) {
                    return false;
                }
                // External link: open outside the privileged WebView in the system browser
                Activity a = br.getActivity();
                if (a != null) {
                    try { a.startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) {}
                }
                return true;
            }
            if (!"https".equalsIgnoreCase(scheme)) {
                return true; // block insecure http://, file://, javascript: main-frame navigations
            }
        }
        return super.shouldOverrideUrlLoading(view, request);
    }

    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        Uri u = request.getUrl();
        if (host.equals(u.getHost()) && "GET".equalsIgnoreCase(request.getMethod())) {
            String last = u.getLastPathSegment();
            String path = u.getPath();
            if (last != null && last.contains(".") && path != null && !path.startsWith("/_capacitor_") && !bundled(path)) {
                return null; // let the WebView fetch it from the live site
            }
        }
        return super.shouldInterceptRequest(view, request);
    }

    /** The page's renderer died (out of memory etc.): rebuild the screen instead of letting the whole app crash. */
    @Override
    public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
        Activity a = br.getActivity();
        long now = System.currentTimeMillis();
        if (a != null && !a.isFinishing() && now - lastRecreate > 15000) { // no crash loop
            lastRecreate = now;
            a.runOnUiThread(a::recreate);
        }
        return true;
    }

    private boolean bundled(String path) {
        Boolean b = known.get(path);
        if (b != null) return b;
        boolean ok;
        try (InputStream in = assets.open("public" + path)) {
            ok = true;
        } catch (IOException e) {
            ok = false;
        }
        known.put(path, ok);
        return ok;
    }
}
