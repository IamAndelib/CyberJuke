package io.github.iamandelib.cyberjuke;

import android.content.Intent;
import android.content.res.Configuration;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.Log;
import android.view.ViewGroup;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;
import io.github.iamandelib.cyberjuke.bridge.ArtWebViewClient;
import io.github.iamandelib.cyberjuke.bridge.FilesPlugin;
import io.github.iamandelib.cyberjuke.bridge.HapticsPlugin;
import io.github.iamandelib.cyberjuke.bridge.JukePlayerPlugin;
import io.github.iamandelib.cyberjuke.bridge.MusicPlugin;
import io.github.iamandelib.cyberjuke.bridge.NetworkPlugin;
import io.github.iamandelib.cyberjuke.bridge.LocalPlugin;
import io.github.iamandelib.cyberjuke.bridge.SecureStorePlugin;
import io.github.iamandelib.cyberjuke.playback.LaunchOptions;
import io.github.iamandelib.cyberjuke.playback.PlayerBus;
import io.github.iamandelib.cyberjuke.widget.JukeWidget;

public class AppActivity extends BridgeActivity {

    private static final String TAG = "CyberJukeActivity";

    /** A renderer that crashed again this soon after the last crash: stop reloading the page. */
    private static final long CRASH_LOOP_MS = 10_000L;

    private static final long CI_RENDERER_LATER_MS = 3_000L;

    /** When the page's renderer last crashed (elapsedRealtime); kept across recreations. */
    private static long lastRendererCrashAt = -CRASH_LOOP_MS;

    /** The page's renderer went while the app was in the background: reload on return. */
    private boolean recreateOnResume = false;

    private boolean resumed = false;

    /** Inside onCreate: Capacitor replays the launch intent through onNewIntent there. */
    private boolean creating = false;

    /** An activity was created in this process already (false again after Android stopped it). */
    private static boolean processStarted = false;

    /** When onCreate began (uptimeMillis): the launch splash waits for the page from here. */
    private long createdAt;

    /** The page has rendered its first screen (JukePlayer.firstScreenShown). Main thread. */
    private boolean pageRendered = false;

    /** The theme's background (ThemeWindow), on the window and the WebView. */
    private int background = ThemeWindow.DEFAULT_BACKGROUND;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Custom plugins must be registered before super.onCreate() creates the bridge.
        registerPlugin(JukePlayerPlugin.class);
        registerPlugin(MusicPlugin.class);
        registerPlugin(SecureStorePlugin.class);
        registerPlugin(FilesPlugin.class);
        registerPlugin(LocalPlugin.class);
        registerPlugin(HapticsPlugin.class);
        registerPlugin(NetworkPlugin.class);
        Intent launch = getIntent();
        // Recreated from its saved state in a new process (Android stopped the app; the launcher
        // or Recents brought it back): the intent is the one that first opened it, not a new tap.
        if (savedInstanceState != null && !processStarted && LaunchOptions.opensNowPlaying(launch)) {
            launch.setAction(Intent.ACTION_MAIN);
        }
        processStarted = true;
        LaunchOptions.updateFrom(this, launch);
        // The launch theme's splash (the system's on Android 12+, the starting window before)
        // then switches to AppTheme.NoActionBar (postSplashScreenTheme); must come before
        // super.onCreate.
        SplashScreen splash = SplashScreen.installSplashScreen(this);
        createdAt = SystemClock.uptimeMillis();
        creating = true;
        try {
            super.onCreate(savedInstanceState);
        } finally {
            creating = false;
        }
        // Edge to edge on every Android version, as Capacitor's SystemBars expects (it is on
        // anyway from Android 15): the page draws under transparent bars and pads itself.
        EdgeToEdge.enable(this);
        // The splash stays until the page has rendered its first screen (in its theme, behind
        // the splash), so the app doesn't open on an empty window. Not longer than
        // ThemeWindow.SPLASH_MAX_MS: a page that never says so still shows.
        splash.setKeepOnScreenCondition(() -> ThemeWindow.keepSplash(SystemClock.uptimeMillis() - createdAt, pageRendered));
        // No bridge without a working WebView (Capacitor shows its own error then).
        if (getBridge() != null) {
            getBridge().addWebViewListener(new RendererWatch());
            // Saved liked songs' covers come from the phone (offline too); all else as Capacitor does.
            getBridge().setWebViewClient(new ArtWebViewClient(getBridge(), LaunchOptions.ciLatePageStart(this, launch)));
            WebView webView = getBridge().getWebView();
            if (webView != null) restrictWebView(webView.getSettings());
        }
        // An app icon on the home screen, should a switch ever have been cut short.
        IconSwitch.repair(this);
        // The theme's own colour (not black on a light theme) before the page has loaded.
        applyBackground(ThemeWindow.saved(this));
        // Mends the splash Android keeps for the next launch if it ever differs from the theme.
        keepSplashTheme();
        // CI only (debuggable builds): ci_music_search / ci_artist / ci_lyrics / ci_artist_page extras log one check each.
        MusicPlugin.maybeRunCiChecks(this, getIntent());
        JukeWidget.maybeCheckLayouts(this, getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        // BridgeActivity.load() passes the launch intent through here during onCreate, which
        // has handled it already: only Capacitor's own handling then.
        if (creating) {
            super.onNewIntent(intent);
            return;
        }
        // e.g. `am start ... --es autoplay latest` while the app is already running (debuggable only)
        LaunchOptions.updateFrom(this, intent);
        // The latest intent is the activity's: a recreated activity (a new page) starts from it,
        // not from the one that first launched the app.
        setIntent(intent);
        // The page is gone (its renderer died in the background) and comes back in onResume:
        // the new page takes this intent (a notification tap opens Now Playing there).
        if (recreateOnResume) return;
        super.onNewIntent(intent);
        MusicPlugin.maybeRunCiChecks(this, intent);
        maybeCrashRendererForCi(intent);
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        // Capacitor's SystemBars restyles the bars on every configuration change, and sets the
        // window's background back to the theme's (black) as it does.
        applyBackground(background);
    }

    /** The theme's background on the window and the WebView: what shows before and around the page. */
    public void applyBackground(int color) {
        background = color;
        getWindow().getDecorView().setBackgroundColor(color);
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null) webView.setBackgroundColor(color);
    }

    /**
     * Android 12+: the launch splash in the saved theme's colours from the next launch on (the
     * system keeps the style chosen, AppTheme.Splash.<id>). Before 12 the splash stays black.
     */
    public void keepSplashTheme() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            getSplashScreen().setSplashScreenTheme(AppThemes.splashStyle(this, ThemeWindow.savedTheme(this)));
        }
    }

    /** The page has rendered its first screen: the launch splash may go. */
    public void firstScreenShown() {
        pageRendered = true;
    }

    @Override
    public void onPause() {
        resumed = false;
        super.onPause();
    }

    /** Set when the app opens something (a picker, a link): leaving for it isn't leaving the app. */
    private boolean openedOther;

    @Override
    public void startActivityForResult(Intent intent, int requestCode, Bundle options) {
        // startActivity goes through here too, as do Capacitor's activity results.
        openedOther = true;
        super.startActivityForResult(intent, requestCode, options);
    }

    @Override
    public void onStart() {
        super.onStart();
        openedOther = false;
        IconSwitch.visible = true;
    }

    @Override
    public void onStop() {
        super.onStop();
        if (isChangingConfigurations()) return;
        // Left the app (Home, Back, Recents) with nothing playing: the icon may follow the theme now.
        // Not when the screen went off with it in front: a switch would close it under the lock.
        PowerManager power = getSystemService(PowerManager.class);
        IconSwitch.visible = IconSwitch.INSTANCE.stillInApp(openedOther, power == null || power.isInteractive());
        IconSwitch.maybeApply(this);
    }

    @Override
    public void onResume() {
        super.onResume();
        resumed = true;
        // Back from a chooser or dialog the app opened (those only pause it).
        openedOther = false;
        if (recreateOnResume) {
            recreateOnResume = false;
            recreate();
        }
    }

    /**
     * Only what the page uses, on top of the settings Capacitor's Bridge gives the WebView. The
     * page comes from Capacitor's https://localhost server, never from file:// or content://
     * URLs, and asks for no location. window.open still works from a tap (Chromium lets a
     * user gesture open a window either way), which is how outside links reach the browser.
     */
    private static void restrictWebView(WebSettings settings) {
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setGeolocationEnabled(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        // The default since Android 5, stated so no later default can loosen it.
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
    }

    /**
     * The page's renderer is a separate process. Android may stop it to free memory (mostly in
     * the background) and it can crash; left unhandled, Android then kills the whole app, the
     * music service with it. Here the dead WebView goes and the page loads again (at once if the
     * app is on screen, else when it comes back); playback carries on in the service meanwhile,
     * and the new page picks up its state.
     */
    private final class RendererWatch extends WebViewListener {
        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            boolean crashed = detail.didCrash();
            Log.w(TAG, "WebView renderer gone (" + (crashed ? "crashed" : "stopped by the system") + "): reloading the page");
            ViewGroup parent = (ViewGroup) view.getParent();
            if (parent != null) parent.removeView(view);
            view.destroy();
            long now = SystemClock.elapsedRealtime();
            if (crashed && now - lastRendererCrashAt < CRASH_LOOP_MS) {
                // Crashing on load: give up the page (the music service keeps playing).
                Log.w(TAG, "WebView renderer crashed again: closing the page");
                finish();
                return true;
            }
            if (crashed) lastRendererCrashAt = now;
            if (resumed) {
                recreate();
            } else {
                recreateOnResume = true;
                // Until then no page hears what plays: the service keeps it for Recently played.
                PlayerBus.INSTANCE.setHasPage(false);
            }
            return true;
        }
    }

    /**
     * CI only (debuggable builds): `--es ci_renderer kill|crash` ends the page's renderer
     * (`kill-later`: in 3 s, after the test has sent the app to the background).
     */
    private void maybeCrashRendererForCi(Intent intent) {
        String url = LaunchOptions.ciRendererUrl(this, intent);
        if (url == null) return;
        boolean later = LaunchOptions.ciRendererLater(intent);
        intent.removeExtra("ci_renderer"); // once: not again for the recreated activity
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) return;
        if (later) {
            webView.postDelayed(() -> webView.loadUrl(url), CI_RENDERER_LATER_MS);
        } else {
            webView.loadUrl(url);
        }
    }
}
