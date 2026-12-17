package app.safqa.app;

import android.content.res.AssetManager;
import android.net.Uri;
import android.app.Activity;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;
import java.io.IOException;
import java.io.InputStream;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Bundle first, network second: a request to the site's host is answered from the APK when the file is bundled
 * (instant, works offline). Files that are deliberately NOT bundled (very large on-device-AI models, 4K artwork,
 * the failover snapshot /fb/...) go to the real site over the network instead of a 404.
 */
public class SafqaWebViewClient extends BridgeWebViewClient {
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
