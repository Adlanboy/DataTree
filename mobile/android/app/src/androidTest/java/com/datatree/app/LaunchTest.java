package com.datatree.app;

import static org.junit.Assert.*;

import android.os.SystemClock;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.lifecycle.Lifecycle;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public final class LaunchTest {
    private static void awaitPage(ActivityScenario<MainActivity> app, String expression) throws Exception {
        long deadline = SystemClock.elapsedRealtime() + 180000;
        while (SystemClock.elapsedRealtime() < deadline) {
            LinkedBlockingQueue<String> result = new LinkedBlockingQueue<>();
            app.onActivity(activity -> {
                WebView view = activity.getBridge().getWebView();
                assertFalse(view.getSettings().getAllowFileAccess());
                assertEquals(WebSettings.MIXED_CONTENT_NEVER_ALLOW, view.getSettings().getMixedContentMode());
                view.evaluateJavascript("Boolean(" + expression + ")", result::offer);
            });
            if ("true".equals(result.poll(3, TimeUnit.SECONDS))) return;
            SystemClock.sleep(250);
        }
        fail("A página empacotada não respondeu à verificação " + expression);
    }

    @Test public void offlineLoginAndRecreation() throws Exception {
        // A fresh, disposable emulator. No remote debugging, real account or form submission.
        final String ready =
            "location.origin === 'https://datatree.invalid' && document.querySelector('.auth input[type=email]')" +
            " && document.querySelector('.auth input[type=password]') && document.querySelector('.auth button.link')" +
            " && document.documentElement.scrollWidth <= innerWidth + 1";
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            awaitPage(app, ready);
            app.onActivity(activity -> activity.getBridge().getWebView().evaluateJavascript(
                "document.querySelector('.auth button.link').click()", null));
            awaitPage(app, "document.querySelector('.auth input[autocomplete=new-password]')");

            // Exercise a real background/foreground lifecycle transition without credentials.
            app.moveToState(Lifecycle.State.CREATED);
            app.moveToState(Lifecycle.State.RESUMED);
            awaitPage(app, "document.querySelector('.auth input[autocomplete=new-password]')");

            app.recreate();
            awaitPage(app, ready);
        }
    }
}
