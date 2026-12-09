package app.safqa.twa;

import android.net.Uri;
import com.google.androidbrowserhelper.trusted.LauncherActivity;

/** Opens the live site in a Trusted Web Activity (Chrome, full screen). Every site deploy shows up here instantly. */
public class SafqaLauncherActivity extends LauncherActivity {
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
