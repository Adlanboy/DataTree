package com.datatree.app;

import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
import java.io.ByteArrayInputStream;

public final class MainActivity extends BridgeActivity {
    @Override
    protected void load() {
        registerPlugin(DocumentsPlugin.class);
        super.load();
        String host = bridge.getConfig().getHostname();
        bridge.getWebView().getSettings().setAllowFileAccess(false);
        bridge.setWebViewClient(new BridgeWebViewClient(bridge) {
            private boolean sameOrigin(Uri url) {
                return "https".equals(url.getScheme()) && host.equals(url.getHost())
                    && (url.getPort() == -1 || url.getPort() == 443) && url.getUserInfo() == null;
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                String path = url.getPath();
                if (sameOrigin(url) && path != null && path.startsWith("/api/")) {
                    // Keep fetch, multipart, SSE and authenticated Range requests in WebView's
                    // HTTPS stack. API responses must never become a page with bridge privileges.
                    if (request.isForMainFrame()) {
                        return new WebResourceResponse("text/plain", "utf-8", new ByteArrayInputStream(new byte[0]));
                    }
                    return null;
                }
                return super.shouldInterceptRequest(view, request);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (request.isForMainFrame()) {
                    if (sameOrigin(url)) return !"/".equals(url.getPath());
                    if (host.equals(url.getHost()) || !"https".equals(url.getScheme())) return true;
                }
                return super.shouldOverrideUrlLoading(view, request);
            }
        });
    }
}
