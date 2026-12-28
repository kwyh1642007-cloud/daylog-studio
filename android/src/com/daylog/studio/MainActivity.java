package com.daylog.studio;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.webkit.CookieManager;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

public class MainActivity extends Activity {
    private static final int FILE_CHOOSER_REQ = 1001;
    private WebView webView;
    private LinearLayout browserBar;
    private TextView urlTitle;
    private ValueCallback<Uri[]> filePathCallback;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        Window window = getWindow();
        window.setStatusBarColor(Color.parseColor("#08090F"));
        window.setNavigationBarColor(Color.parseColor("#08090F"));

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.parseColor("#08090F"));

        browserBar = new LinearLayout(this);
        browserBar.setOrientation(LinearLayout.HORIZONTAL);
        browserBar.setGravity(Gravity.CENTER_VERTICAL);
        browserBar.setBackgroundColor(Color.parseColor("#111422"));
        int pad = dp(8);
        browserBar.setPadding(pad, dp(6), pad, dp(6));
        browserBar.setVisibility(View.GONE);

        Button homeBtn = makeBarButton("← App");
        homeBtn.setOnClickListener(v -> webView.loadUrl("file:///android_asset/index.html"));

        Button reloadBtn = makeBarButton("↻");
        reloadBtn.setOnClickListener(v -> webView.reload());

        urlTitle = new TextView(this);
        urlTitle.setTextColor(Color.parseColor("#C7CEE8"));
        urlTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        urlTitle.setSingleLine(true);
        urlTitle.setPadding(dp(8), 0, dp(8), 0);
        urlTitle.setLayoutParams(new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        Button chromeBtn = makeBarButton("Browser ↗");
        chromeBtn.setOnClickListener(v -> {
            String cur = webView.getUrl();
            if (cur != null && (cur.startsWith("http://") || cur.startsWith("https://"))) {
                openExternally(Uri.parse(cur));
            }
        });

        browserBar.addView(homeBtn);
        browserBar.addView(reloadBtn);
        browserBar.addView(urlTitle);
        browserBar.addView(chromeBtn);

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#08090F"));
        webView.setLayoutParams(new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f));

        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setAllowFileAccessFromFileURLs(true);
        settings.setAllowUniversalAccessFromFileURLs(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        settings.setBuiltInZoomControls(true);
        settings.setDisplayZoomControls(false);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri == null) return false;
                String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase() : "";
                String host = uri.getHost() != null ? uri.getHost().toLowerCase() : "";

                if (request.isForMainFrame() && host.contains("accounts.google.com")) {
                    openExternally(uri);
                    return true;
                }

                if (request.isForMainFrame() && ("http".equals(scheme) || "https".equals(scheme))) {
                    updateBarForUrl(uri.toString());
                    return false;
                }
                return false;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                updateBarForUrl(url);
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (filePathCallback != null) filePathCallback.onReceiveValue(null);
                filePathCallback = callback;
                try {
                    startActivityForResult(params.createIntent(), FILE_CHOOSER_REQ);
                    return true;
                } catch (Exception e) {
                    filePathCallback = null;
                    return false;
                }
            }
        });

        root.addView(browserBar);
        root.addView(webView);
        setContentView(root);

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState);
        } else {
            webView.loadUrl("file:///android_asset/index.html");
        }
    }

    private Button makeBarButton(String label) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextColor(Color.parseColor("#F3F5FF"));
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        b.setBackgroundColor(Color.parseColor("#1D2238"));
        b.setPadding(dp(10), dp(4), dp(10), dp(4));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, dp(34));
        lp.setMargins(0, 0, dp(5), 0);
        b.setLayoutParams(lp);
        return b;
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()));
    }

    private void updateBarForUrl(String url) {
        boolean isLocal = url != null && url.startsWith("file:///android_asset/");
        browserBar.setVisibility(isLocal ? View.GONE : View.VISIBLE);
        if (!isLocal && url != null) {
            urlTitle.setText(url.replaceFirst("^https?://", ""));
        }
    }

    private void openExternally(Uri uri) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (Exception ignored) {}
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == FILE_CHOOSER_REQ && filePathCallback != null) {
            filePathCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data));
            filePathCallback = null;
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        webView.saveState(outState);
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }
}
