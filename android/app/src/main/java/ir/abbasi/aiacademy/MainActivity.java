package ir.abbasi.aiacademy;

import android.app.Activity;
import android.os.Bundle;
import android.graphics.Color;
import android.graphics.Typeface;
import android.view.Gravity;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.content.Intent;
import android.net.Uri;

public class MainActivity extends Activity {
    private static final String SITE = "https://pouya125.github.io/abbasi-ai-academy/";
    private static final String ADMIN = SITE + "management-system/admin/";
    private static final String STUDENT = SITE + "management-system/student/";
    private WebView webView;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        showLauncher();
    }

    private TextView label(String text, float size, int color) {
        TextView v = new TextView(this);
        v.setText(text); v.setTextSize(size); v.setTextColor(color);
        v.setGravity(Gravity.CENTER); v.setPadding(16, 10, 16, 10);
        v.setTypeface(Typeface.create("sans", Typeface.BOLD));
        return v;
    }

    private Button action(String text) {
        Button b = new Button(this);
        b.setText(text); b.setTextSize(16); b.setTextColor(Color.WHITE);
        b.setAllCaps(false); b.setBackgroundColor(Color.rgb(45, 88, 190));
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, 58);
        p.setMargins(0, 8, 0, 8); b.setLayoutParams(p);
        return b;
    }

    private void showLauncher() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL); root.setGravity(Gravity.CENTER_HORIZONTAL);
        root.setPadding(28, 42, 28, 24); root.setBackgroundColor(Color.rgb(7, 24, 47));
        root.addView(label("ABBASI AI ACADEMY", 25, Color.WHITE));
        root.addView(label("سامانه مدیریت و آموزش آکادمی", 15, Color.rgb(184, 211, 240)));
        TextView hint = label("ورود امن به پنل موردنظر را انتخاب کنید", 14, Color.rgb(180, 195, 215));
        hint.setPadding(12, 38, 12, 18); root.addView(hint);
        Button admin = action("ورود به پنل مدیریت");
        Button student = action("ورود به پنل هنرجو");
        Button site = action("مشاهده وب‌سایت آکادمی");
        root.addView(admin); root.addView(student); root.addView(site);
        TextView note = label("اطلاعات ورود در خود پنل و از طریق API امن بررسی می‌شود.\nهیچ رمز عبوری در این برنامه ذخیره نشده است.", 12, Color.rgb(160, 180, 205));
        note.setPadding(10, 34, 10, 10); root.addView(note);
        admin.setOnClickListener(v -> openWeb(ADMIN));
        student.setOnClickListener(v -> openWeb(STUDENT));
        site.setOnClickListener(v -> openWeb(SITE));
        setContentView(root);
    }

    private void openWeb(String url) {
        webView = new WebView(this);
        WebSettings s = webView.getSettings(); s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true);
        s.setBuiltInZoomControls(false); s.setSupportZoom(false);
        CookieManager.getInstance().setAcceptCookie(true);
        webView.setWebViewClient(new WebViewClient());
        webView.loadUrl(url); setContentView(webView);
    }

    @Override public void onBackPressed() {
        if (webView != null && webView.canGoBack()) webView.goBack(); else { webView = null; showLauncher(); }
    }
}
