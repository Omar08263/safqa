package app.safqa.twa;

import android.net.Uri;
import com.google.androidbrowserhelper.trusted.LauncherActivity;

/** Opens the live site in a Trusted Web Activity (Chrome, full screen). Every site deploy shows up here instantly. */
public class SafqaLauncherActivity extends LauncherActivity {
    static final String FROM_SPLASH = "app.safqa.twa.FROM_SPLASH";

    /**
     * The library only shows (and hands Chrome) its splash when this activity is the task root. When we come from
     * our animated SplashActivity, that one is still underneath for a moment (finishing it first flashed the home
     * screen), so count as root then.
     */
    @Override
    public boolean isTaskRoot() {
        return super.isTaskRoot() || (getIntent() != null && getIntent().getBooleanExtra(FROM_SPLASH, false));
    }
    @Override
    protected Uri getLaunchingUrl() {
        Uri uri = super.getLaunchingUrl();
        // tag in-app visits so the site can switch to its app mode even on deep links (it also checks the
        // android-app:// referrer and display-mode: standalone)
        if (uri != null && uri.getQueryParameter("app") == null && getString(R.string.site_host).equals(uri.getHost())) {
            uri = uri.buildUpon().appendQueryParameter("app", "android").build();
        }
        return uri;
    }
}
