package com.daylog.studio;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

public class MainActivity extends Activity {
    private static final int FILE_CHOOSER_REQ = 1001;
    private FrameLayout rootLayout;
    private WebView appWebView;
    private LinearLayout browserOverlay;
    private WebView browserWebView;
    private TextView browserTitleView;
    private ValueCallback<Uri[]> filePathCallback;

    private int dp(int value) {
        return (int) TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()
        );
    }

    private void configureWebView(WebView wv, boolean isApp) {
        WebSettings s = wv.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(isApp);
        s.setAllowContentAccess(true);
        if (isApp) {
            s.setAllowFileAccessFromFileURLs(true);
            s.setAllowUniversalAccessFromFileURLs(true);
        } else {
            s.setSupportZoom(true);
            s.setBuiltInZoomControls(true);
            s.setDisplayZoomControls(false);
            s.setLoadWithOverviewMode(true);
            s.setUseWideViewPort(true);
        }
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(wv, true);
    }

    private Button makeBarButton(String label, int bgColor, View.OnClickListener listener) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextColor(Color.parseColor("#F3F5FF"));
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        b.setBackgroundColor(bgColor);
        b.setPadding(dp(10), 0, dp(10), 0);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, dp(38)
        );
        lp.setMargins(dp(3), 0, dp(3), 0);
        b.setLayoutParams(lp);
        b.setOnClickListener(listener);
        return b;
    }

    private void buildBrowserOverlay() {
        browserOverlay = new LinearLayout(this);
        browserOverlay.setOrientation(LinearLayout.VERTICAL);
        browserOverlay.setBackgroundColor(Color.parseColor("#08090F"));
        browserOverlay.setVisibility(View.GONE);

        LinearLayout bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setBackgroundColor(Color.parseColor("#111422"));
        bar.setPadding(dp(6), dp(6), dp(6), dp(6));

        bar.addView(makeBarButton("←", Color.parseColor("#191D30"), v -> {
            if (browserWebView.canGoBack()) browserWebView.goBack();
        }));
        bar.addView(makeBarButton("↻", Color.parseColor("#191D30"), v -> browserWebView.reload()));

        browserTitleView = new TextView(this);
        browserTitleView.setText("In-App Browser");
        browserTitleView.setTextColor(Color.parseColor("#F3F5FF"));
        browserTitleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        browserTitleView.setSingleLine(true);
        LinearLayout.LayoutParams tlp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        tlp.setMargins(dp(8), 0, dp(8), 0);
        browserTitleView.setLayoutParams(tlp);
        bar.addView(browserTitleView);

        bar.addView(makeBarButton("Done", Color.parseColor("#4F8CFF"), v -> closeBuiltInBrowser()));
        browserOverlay.addView(bar, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        ));

        browserWebView = new WebView(this);
        browserWebView.setBackgroundColor(Color.parseColor("#FFFFFF"));
        configureWebView(browserWebView, false);
        browserWebView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                CookieManager.getInstance().flush();
                String title = view.getTitle();
                if (title != null && !title.isEmpty()) {
                    browserTitleView.setText(title);
                }
            }
        });
        browserWebView.setWebChromeClient(new WebChromeClient());
        browserOverlay.addView(browserWebView, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f
        ));

        rootLayout.addView(browserOverlay, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT
        ));
    }

    private void openBuiltInBrowser(String url) {
        runOnUiThread(() -> {
            if (browserOverlay == null) buildBrowserOverlay();
            browserOverlay.setVisibility(View.VISIBLE);
            browserTitleView.setText(url);
            browserWebView.loadUrl(url);
        });
    }

    private void closeBuiltInBrowser() {
        runOnUiThread(() -> {
            CookieManager.getInstance().flush();
            if (browserOverlay != null) {
                browserOverlay.setVisibility(View.GONE);
            }
        });
    }

    public class BrowserBridge {
        @JavascriptInterface
        public void open(String url) {
            if (url != null && (url.startsWith("http://") || url.startsWith("https://"))) {
                openBuiltInBrowser(url);
            }
        }
        @JavascriptInterface
        public void close() {
            closeBuiltInBrowser();
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        Window window = getWindow();
        window.setStatusBarColor(Color.parseColor("#08090F"));
        window.setNavigationBarColor(Color.parseColor("#08090F"));

        rootLayout = new FrameLayout(this);
        rootLayout.setBackgroundColor(Color.parseColor("#08090F"));

        appWebView = new WebView(this);
        appWebView.setBackgroundColor(Color.parseColor("#08090F"));
        configureWebView(appWebView, true);
        appWebView.addJavascriptInterface(new BrowserBridge(), "DaylogBrowser");

        appWebView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String scheme = uri != null ? uri.getScheme() : "";
                if (("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme)) && request.isForMainFrame()) {
                    openBuiltInBrowser(uri.toString());
                    return true;
                }
                return false;
            }
        });

        appWebView.setWebChromeClient(new WebChromeClient() {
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

        rootLayout.addView(appWebView, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT
        ));
        setContentView(rootLayout);

        if (savedInstanceState != null) {
            appWebView.restoreState(savedInstanceState);
        } else {
            appWebView.loadUrl("file:///android_asset/index.html");
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == FILE_CHOOSER_REQ && filePathCallback != null) {
            Uri[] results = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
            filePathCallback.onReceiveValue(results);
            filePathCallback = null;
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        appWebView.saveState(outState);
    }

    @Override
    public void onBackPressed() {
        if (browserOverlay != null && browserOverlay.getVisibility() == View.VISIBLE) {
            if (browserWebView.canGoBack()) {
                browserWebView.goBack();
            } else {
                closeBuiltInBrowser();
            }
            return;
        }
        if (appWebView != null && appWebView.canGoBack()) {
            appWebView.goBack();
        } else {
            super.onBackPressed();
        }
    }
}
