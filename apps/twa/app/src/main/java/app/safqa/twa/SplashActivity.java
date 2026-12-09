package app.safqa.twa;

import android.animation.ValueAnimator;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RadialGradient;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.animation.LinearInterpolator;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.browser.customtabs.CustomTabsClient;
import androidx.core.splashscreen.SplashScreen;

import java.util.Random;

/**
 * Native start screen: the phoenix at 176dp on #0A0908 (identical to the old app's splash), ~1.7s of glow, gentle
 * scale, a glass shimmer, a ripple ring and rising embers, ending on the plain logo — which is exactly the TWA splash
 * image the next activity shows until Chrome has painted the live site, so the hand-off doesn't jump.
 * Never waits for the network; if there is no connection it shows an offline screen and continues by itself.
 */
public class SplashActivity extends Activity {
    static final int S_DP = 176;
    private static final int[] EMBER = {0xFFFFE29A, 0xFFFFC233, 0xFFF59E0B, 0xFFF0B429, 0xFFFFD166};

    private final Handler main = new Handler(Looper.getMainLooper());
    private float t = 0f; // 0..1 timeline
    private ImageView logo, glow;
    private FxView fx;
    private LinearLayout words, offline;
    private boolean animDone, launched;
    private ConnectivityManager.NetworkCallback netCb;

    @Override
    protected void onCreate(Bundle b) {
        SplashScreen.installSplashScreen(this);
        super.onCreate(b);
        warmUpBrowser();

        float d = getResources().getDisplayMetrics().density;
        int S = Math.round(S_DP * d);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(0xFF0A0908);

        glow = new ImageView(this);
        glow.setImageResource(R.drawable.glow);
        glow.setAlpha(0f);
        root.addView(glow, new FrameLayout.LayoutParams(Math.round(S * 2.2f), Math.round(S * 2.2f), Gravity.CENTER));

        fx = new FxView(this, S);
        root.addView(fx, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));

        logo = new ImageView(this);
        logo.setImageResource(R.drawable.phoenix);
        root.addView(logo, new FrameLayout.LayoutParams(S, S, Gravity.CENTER));

        fx.bringToFront(); // shimmer + embers over the logo

        words = new LinearLayout(this);
        words.setOrientation(LinearLayout.VERTICAL);
        words.setGravity(Gravity.CENTER_HORIZONTAL);
        TextView title = text(getString(R.string.app_name), 30, 0xFFFFD98A, true);
        title.setShadowLayer(14 * d, 0, 0, 0x8CF5B02E);
        TextView tag = text(getString(R.string.tagline), 14, 0xFFCDBB97, false);
        words.addView(title);
        words.addView(tag);
        words.setAlpha(0f);
        FrameLayout.LayoutParams wl = new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.CENTER);
        wl.topMargin = Math.round(S * 1.24f) + Math.round(40 * d);
        root.addView(words, wl);

        offline = buildOffline(d);
        offline.setVisibility(View.GONE);
        FrameLayout.LayoutParams ol = new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.CENTER);
        ol.topMargin = Math.round(S * 1.24f) + Math.round(40 * d);
        root.addView(offline, ol);

        setContentView(root);

        boolean calm = Settings.Global.getFloat(getContentResolver(), Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f;
        ValueAnimator va = ValueAnimator.ofFloat(0f, 1f);
        va.setDuration(calm ? 250 : 1700);
        va.setInterpolator(new LinearInterpolator());
        va.addUpdateListener(a -> { t = (float) a.getAnimatedValue(); apply(); });
        main.postDelayed(va::start, 60);
        main.postDelayed(() -> { animDone = true; t = 1f; apply(); proceed(); }, (calm ? 250 : 1700) + 120);
        main.postDelayed(() -> { animDone = true; proceed(); }, 4000); // hard cap
    }

    private TextView text(String s, int sp, int color, boolean bold) {
        TextView v = new TextView(this);
        v.setText(s);
        v.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        v.setTextColor(color);
        v.setGravity(Gravity.CENTER);
        if (bold) v.setTypeface(Typeface.DEFAULT_BOLD);
        return v;
    }

    private LinearLayout buildOffline(float d) {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER_HORIZONTAL);
        int p = Math.round(24 * d);
        box.setPadding(p, 0, p, 0);
        box.addView(text("مفيش اتصال بالإنترنت", 20, 0xFFFFD98A, true));
        TextView sub = text("وصّل الموبايل بالنت أو الواي فاي، وهنفتح لك «" + getString(R.string.app_name) + "» تلقائياً أول ما النت يرجع.", 14, 0xFFCDBB97, false);
        sub.setPadding(0, Math.round(8 * d), 0, Math.round(20 * d));
        box.addView(sub);
        TextView btn = text("حاول تاني", 16, 0xFF0A0908, true);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(0xFFF0B429);
        bg.setCornerRadius(28 * d);
        btn.setBackground(bg);
        btn.setPadding(Math.round(36 * d), Math.round(14 * d), Math.round(36 * d), Math.round(14 * d));
        btn.setMinHeight(Math.round(48 * d));
        btn.setOnClickListener(v -> proceed());
        LinearLayout.LayoutParams bl = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        box.addView(btn, bl);
        return box;
    }

    private static float seg(float x, float a, float b) { return x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a); }
    private static float lerp(float a, float b, float k) { return a + (b - a) * k; }
    private static float smooth(float k) { return k * k * (3 - 2 * k); }

    private void apply() {
        float x = t;
        // logo: 1 -> 1.075 -> 1.04 -> 1.0 (ends exactly at the TWA splash size)
        float ls = x < 0.3f ? lerp(1f, 1.075f, smooth(seg(x, 0, 0.3f))) : x < 0.55f ? lerp(1.075f, 1.04f, smooth(seg(x, 0.3f, 0.55f))) : lerp(1.04f, 1f, smooth(seg(x, 0.55f, 1f)));
        logo.setScaleX(ls); logo.setScaleY(ls);
        float ga = x < 0.3f ? lerp(0, 0.72f, seg(x, 0, 0.3f)) : x < 0.7f ? lerp(0.72f, 0.5f, seg(x, 0.3f, 0.7f)) : lerp(0.5f, 0f, smooth(seg(x, 0.7f, 1f)));
        float gs = x < 0.35f ? lerp(0.6f, 1.12f, smooth(seg(x, 0, 0.35f))) : lerp(1.12f, 1f, seg(x, 0.35f, 1f));
        glow.setAlpha(ga); glow.setScaleX(gs); glow.setScaleY(gs);
        words.setAlpha(offline.getVisibility() == View.VISIBLE ? 1f : seg(x, 0.32f, 0.55f) * (1f - seg(x, 0.86f, 1f)));
        fx.setT(x, ls);
    }

    private boolean online() {
        ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
        if (cm == null) return true;
        Network n = cm.getActiveNetwork();
        NetworkCapabilities c = n == null ? null : cm.getNetworkCapabilities(n);
        return c != null && c.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
    }

    private void proceed() {
        if (launched || !animDone || isFinishing()) return;
        if (!online()) { showOffline(); return; }
        launched = true;
        Intent i = new Intent(this, SafqaLauncherActivity.class);
        Intent src = getIntent();
        if (src != null && src.getData() != null) i.setData(src.getData());
        i.putExtra(SafqaLauncherActivity.FROM_SPLASH, true);
        startActivity(i);
        overridePendingTransition(0, 0);
        // Stay underneath until Chrome has painted: its activity is translucent while it loads, so finishing now would
        // flash the home screen for a moment. We finish in onStop (Chrome went opaque) or after a safety timeout.
        main.postDelayed(this::finishQuietly, 5000);
    }

    private void finishQuietly() {
        if (!isFinishing()) { finish(); overridePendingTransition(0, 0); }
    }

    @Override
    protected void onStop() {
        super.onStop();
        if (launched) finishQuietly();
    }

    @Override
    protected void onRestart() {
        super.onRestart();
        if (launched) finishQuietly(); // back from the site never lands on a stale splash
    }

    private void showOffline() {
        words.setAlpha(0f);
        offline.setVisibility(View.VISIBLE);
        if (netCb != null) return;
        ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
        if (cm == null) return;
        netCb = new ConnectivityManager.NetworkCallback() {
            @Override public void onAvailable(Network network) { main.postDelayed(SplashActivity.this::proceed, 400); }
        };
        try { cm.registerDefaultNetworkCallback(netCb); } catch (Exception ignored) { netCb = null; }
    }

    private void warmUpBrowser() {
        try {
            String pkg = CustomTabsClient.getPackageName(this, null);
            if (pkg != null) CustomTabsClient.connectAndInitialize(this, pkg);
        } catch (Exception ignored) { }
    }

    @Override
    protected void onDestroy() {
        main.removeCallbacksAndMessages(null);
        if (netCb != null) {
            try { ((ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE)).unregisterNetworkCallback(netCb); } catch (Exception ignored) { }
        }
        super.onDestroy();
    }

    /** ripple ring, glass shimmer over the disc, rising embers — all drawn from one timeline value */
    static final class FxView extends View {
        private final int S;
        private final Paint ring = new Paint(Paint.ANTI_ALIAS_FLAG), dot = new Paint(Paint.ANTI_ALIAS_FLAG), halo = new Paint(Paint.ANTI_ALIAS_FLAG), shim = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final float[][] em = new float[18][];
        private final Path disc = new Path();
        private float t, ls = 1f;

        FxView(Context c, int s) {
            super(c);
            S = s;
            ring.setStyle(Paint.Style.STROKE);
            ring.setColor(0xFFF0B429);
            ring.setStrokeWidth(1.5f * c.getResources().getDisplayMetrics().density);
            Random r = new Random();
            for (int i = 0; i < em.length; i++) {
                em[i] = new float[]{(r.nextFloat() - 0.5f) * S * 0.9f, S * (0.05f + r.nextFloat() * 0.3f), (70 + r.nextFloat() * 120) * c.getResources().getDisplayMetrics().density,
                        (r.nextFloat() - 0.5f) * 40 * c.getResources().getDisplayMetrics().density, (2.5f + r.nextFloat() * 3.5f) * c.getResources().getDisplayMetrics().density / 2f,
                        EMBER[i % EMBER.length], 0.08f + r.nextFloat() * 0.35f, 0.4f + r.nextFloat() * 0.25f};
            }
        }

        void setT(float t, float ls) { this.t = t; this.ls = ls; invalidate(); }

        @Override
        protected void onDraw(Canvas c) {
            float cx = getWidth() / 2f, cy = getHeight() / 2f;
            float discR = S * 0.33f, discCy = cy + S * (562f / 1024f - 0.5f) * ls;
            // ring
            float rk = seg(t, 0.12f, 0.75f);
            if (rk > 0 && rk < 1) {
                float a = rk < 0.1f ? rk / 0.1f * 0.75f : 0.75f * (1 - (rk - 0.1f) / 0.9f);
                ring.setAlpha(Math.round(a * 255));
                c.drawCircle(cx, discCy, discR * 1.1f * lerp(0.92f, 1.9f, rk), ring);
            }
            // shimmer inside the disc
            float sk = seg(t, 0.25f, 0.8f);
            if (sk > 0 && sk < 1) {
                disc.reset();
                disc.addCircle(cx, discCy, discR * ls, Path.Direction.CW);
                c.save();
                c.clipPath(disc);
                float sx = cx + lerp(-S * 0.75f, S * 0.75f, sk);
                float w = S * 0.24f;
                shim.setShader(new LinearGradient(sx - w / 2, 0, sx + w / 2, 0, new int[]{0x00FFECBE, 0x38FFECBE, 0x00FFECBE}, null, Shader.TileMode.CLAMP));
                c.rotate(22, sx, discCy);
                c.drawRect(sx - w / 2, discCy - discR * 2, sx + w / 2, discCy + discR * 2, shim);
                c.restore();
            }
            // embers
            for (float[] e : em) {
                float p = seg(t, e[6], Math.min(1, e[6] + e[7]));
                if (p <= 0 || p >= 1) continue;
                float a = p < 0.15f ? p / 0.15f : p < 0.7f ? lerp(1f, 0.8f, (p - 0.15f) / 0.55f) : lerp(0.8f, 0f, (p - 0.7f) / 0.3f);
                float x = cx + e[0] + p * e[3], y = cy + e[1] - p * e[2];
                int col = (int) e[5];
                halo.setShader(new RadialGradient(x, y, e[4] * 4, (col & 0x00FFFFFF) | (Math.round(a * 110) << 24), col & 0x00FFFFFF, Shader.TileMode.CLAMP));
                c.drawCircle(x, y, e[4] * 4, halo);
                dot.setColor((col & 0x00FFFFFF) | (Math.round(a * 255) << 24));
                c.drawCircle(x, y, e[4], dot);
            }
        }
    }
}
