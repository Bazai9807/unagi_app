package ru.unagi.mobile;

import android.app.Activity;
import android.os.Bundle;
import android.graphics.Color;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.io.IOException;

/** Offline application shell. No JavaScript bridge or remote navigation. */
public final class MainActivity extends Activity {
    private WebView web;
    private float safeTop,safeBottom;
    private void publishSafeArea(){
        web.evaluateJavascript("document.documentElement.style.setProperty('--native-safe-top','"+safeTop+"px');document.documentElement.style.setProperty('--native-safe-bottom','"+safeBottom+"px');",null);
    }
    private static final String HOST = "app.unagi.local";

    // Scripts are packaged assets only; navigation, file access and remote requests are blocked.
    @android.annotation.SuppressLint("SetJavaScriptEnabled")
    @Override public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (android.os.Build.VERSION.SDK_INT >= 31) {
            getSplashScreen().setOnExitAnimationListener(android.window.SplashScreenView::remove);
        }
        web = new WebView(this);
        web.setOverScrollMode(android.view.View.OVER_SCROLL_NEVER);
        web.setAlpha(0f);
        web.postDelayed(() -> web.setAlpha(1f), 3500);
        FrameLayout container = new FrameLayout(this);
        applyAppearance(container, getPreferences(MODE_PRIVATE).getBoolean("dark", (getResources().getConfiguration().uiMode & android.content.res.Configuration.UI_MODE_NIGHT_MASK) == android.content.res.Configuration.UI_MODE_NIGHT_YES));
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportZoom(false);
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        web.setWebChromeClient(new android.webkit.WebChromeClient() {
            @Override public android.graphics.Bitmap getDefaultVideoPoster() {
                return android.graphics.Bitmap.createBitmap(1,1,android.graphics.Bitmap.Config.ARGB_8888);
            }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override public void onPageFinished(WebView view,String url){publishSafeArea();}
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if(request.isForMainFrame()&&request.hasGesture()&&request.getUrl().toString().matches("tel:[+]7[0-9]{10}")){
                    try{startActivity(new android.content.Intent(android.content.Intent.ACTION_DIAL,request.getUrl()));}
                    catch(android.content.ActivityNotFoundException ignored){}
                    return true;
                }
                if (isLocal(request) && request.isForMainFrame() && "/check-update".equals(request.getUrl().getPath())) {
                    checkUpdate(true);
                    return true;
                }
                if(request.isForMainFrame()&&request.hasGesture()&&request.getUrl().toString().matches("https://t[.]me/[a-zA-Z0-9_]{5,32}[?]start=[a-f0-9-]{36}")){
                    try{startActivity(new android.content.Intent(android.content.Intent.ACTION_VIEW,request.getUrl()));}
                    catch(android.content.ActivityNotFoundException e){
                        android.widget.Toast.makeText(MainActivity.this,"РћС‚РєСЂРѕР№С‚Рµ Telegram РёР»Рё РІС‹Р±РµСЂРёС‚Рµ WhatsApp",android.widget.Toast.LENGTH_LONG).show();
                    }
                    return true;
                }
                return !isLocal(request);
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                String remoteHost=request.getUrl().getHost();
                if (!request.isForMainFrame() && "https".equals(request.getUrl().getScheme()) &&
                    "newapp.unagirolls.com".equals(remoteHost) && request.getUrl().getPath()!=null &&
                    request.getUrl().getPath().matches("/media/(menu/[a-f0-9]{64}\\.webp|videos/[a-f0-9]{32}\\.(?:mp4|jpg))")) return null;
                if (!request.isForMainFrame() && "https".equals(request.getUrl().getScheme()) &&
                    remoteHost!=null && remoteHost.endsWith(".selstorage.ru")) return null;
                if (!isLocal(request)) return empty(403, "Forbidden");
                String path = request.getUrl().getPath();
                if ("/unagi-intro.mp4".equals(path)) {
                    try {
                        return new WebResourceResponse("video/mp4", null, getAssets().open("www/unagi-intro.mp4"));
                    } catch (IOException e) { return empty(404, "Not Found"); }
                }
                if ("/appearance/dark".equals(path) || "/appearance/light".equals(path)) {
                    boolean dark = "/appearance/dark".equals(path);
                    getPreferences(MODE_PRIVATE).edit().putBoolean("dark", dark).apply();
                    runOnUiThread(() -> {
                        applyAppearance(container, dark);
                        publishSafeArea();
                        if (web.getAlpha() == 0f) {
                            web.postVisualStateCallback(1L, new WebView.VisualStateCallback() {
                                @Override public void onComplete(long requestId) {
                                    web.setAlpha(1f);
                                }
                            });
                        }
                    });
                    return empty(200, "OK");
                }
                if("/push-settings".equals(path)){
                    runOnUiThread(()->PushService.settings(MainActivity.this));
                    return empty(204,"No Content");
                }
                if(path!=null&&path.startsWith("/guest-auth/"))return customerAuth(request,path.substring("/guest-auth/".length()));
                if ("/delivery-addresses".equals(path)) return publishedMenu("/api/public/unagi/addresses/unagi-1");
                if ("/branch-config".equals(path)) return publishedMenu("/api/public/unagi/config");
                if ("/published-menu".equals(path)) return publishedMenu("/api/public/unagi/published-menu/unagi-1");
                if ("/catalog-quote".equals(path) && "GET".equals(request.getMethod())) {
                    String query=request.getUrl().getEncodedQuery();
                    if(query==null || query.length()>12000)return empty(400,"Bad Request");
                    return publishedMenu("/api/public/unagi/catalog-quote/unagi-1?"+query);
                }
                if ("/privacy/".equals(path)) path = "/privacy/index.html";
                if (path == null || path.contains("..")) return empty(400, "Bad Request");
                if (path.equals("/")) path = "/index.html";
                String mime = path.endsWith(".png") ? "image/png" : path.endsWith(".webp") ? "image/webp" : path.endsWith(".css") ? "text/css" : path.endsWith(".js") ? "text/javascript" :
                    path.endsWith(".json") ? "application/json" : path.endsWith(".svg") ? "image/svg+xml" : "text/html";
                try { return new WebResourceResponse(mime, "UTF-8", getAssets().open("www" + path)); }
                catch (IOException e) { return empty(404, "Not Found"); }
            }
        });

        container.addView(web, new FrameLayout.LayoutParams(-1, -1));
        setContentView(container);
        if(android.os.Build.VERSION.SDK_INT>=30)getWindow().setDecorFitsSystemWindows(false);
        if(android.os.Build.VERSION.SDK_INT>=28){
            android.view.WindowManager.LayoutParams params=getWindow().getAttributes();
            params.layoutInDisplayCutoutMode=android.view.WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(params);
        }
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);
        if(android.os.Build.VERSION.SDK_INT>=29)getWindow().setNavigationBarContrastEnforced(false);
        container.setOnApplyWindowInsetsListener((view,insets)->{
            int top,bottom,keyboard=0;
            if(android.os.Build.VERSION.SDK_INT>=30){
                android.graphics.Insets bars=insets.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());
                top=bars.top;bottom=bars.bottom;
                keyboard=insets.getInsets(WindowInsets.Type.ime()).bottom;
            }else{
                top=insets.getSystemWindowInsetTop();bottom=insets.getSystemWindowInsetBottom();
            }
            float density=getResources().getDisplayMetrics().density;
            safeTop=top/density;safeBottom=bottom/density;
            view.setPadding(0,0,0,keyboard>bottom?keyboard:0);
            publishSafeArea();
            return insets;
        });
        web.loadUrl("https://" + HOST + "/index.html");
        checkUpdate(false);
        if (android.os.Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(0, this::handleBack);
        }
    }
    private void trackOrder(){
        if(!foreground||isFinishing()||isDestroyed())return;
        if(android.os.Build.VERSION.SDK_INT>=33&&checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)!=android.content.pm.PackageManager.PERMISSION_GRANTED){
            if(!getPreferences(MODE_PRIVATE).getBoolean("askedOrderAlerts",false)){
                getPreferences(MODE_PRIVATE).edit().putBoolean("askedOrderAlerts",true).apply();
                requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS},701);
            }
            return;
        }
        if(getSystemService(android.app.NotificationManager.class).areNotificationsEnabled()){
            try{startForegroundService(new android.content.Intent(this,OrderTracker.class).putExtra("prefs",getLocalClassName()));}
            catch(IllegalStateException ignored){}
        }
    }
    @Override public void onRequestPermissionsResult(int code,String[] permissions,int[] results){
        super.onRequestPermissionsResult(code,permissions,results);
        if(code==701&&results.length>0&&results[0]==android.content.pm.PackageManager.PERMISSION_GRANTED)web.postDelayed(this::trackOrder,400);
    }
    private boolean foreground;
    @Override protected void onPause() {
        foreground=false;
        super.onPause();
    }
    private boolean isLocal(WebResourceRequest request) {
        return "https".equals(request.getUrl().getScheme()) && HOST.equals(request.getUrl().getHost());
    }
    private boolean checkingUpdate;
    static final String UPDATE_ORIGIN = "https://newapp.unagirolls.com";
    private WebResourceResponse publishedMenu(String endpoint) {
        javax.net.ssl.HttpsURLConnection connection=null;
        try {
            connection=(javax.net.ssl.HttpsURLConnection)new java.net.URL(UPDATE_ORIGIN+endpoint).openConnection();
            connection.setConnectTimeout(10000);connection.setReadTimeout(10000);connection.setInstanceFollowRedirects(false);
            int status=connection.getResponseCode();
            if(status!=200 && status!=400 && status!=404 && status!=409 && status!=429)return empty(503,"Menu unavailable");
            java.io.ByteArrayOutputStream bytes=new java.io.ByteArrayOutputStream();
            try(java.io.InputStream input=status==200?connection.getInputStream():connection.getErrorStream()) {
                byte[] buffer=new byte[8192];int count;
                while((count=input.read(buffer))!=-1) {
                    if(bytes.size()+count>8*1024*1024)throw new IOException("Menu too large");
                    bytes.write(buffer,0,count);
                }
            }
            return new WebResourceResponse("application/json","UTF-8",status,status==200?"OK":"Request failed",
                java.util.Collections.singletonMap("Cache-Control","no-store"),new java.io.ByteArrayInputStream(bytes.toByteArray()));
        } catch(Exception e) {return empty(503,"Menu unavailable");}
        finally {if(connection!=null)connection.disconnect();}
    }
  // Only the packaged storefront can call these five routes. Keep bearer tokens out of JavaScript.
  private WebResourceResponse customerAuth(WebResourceRequest request, String action) {
      boolean order=action.matches("orders|orders/check|orders/status|orders/history|orders/cancel|orders/active");
      if (request.isForMainFrame() || !"GET".equals(request.getMethod()) ||
              (!order&&!action.matches("methods|start|verify|call|call/status|card|me|logout"))) return empty(403,"Forbidden");
      String payload=null;
      for(java.util.Map.Entry<String,String> h:request.getRequestHeaders().entrySet()){
          if("X-Unagi-Data".equalsIgnoreCase(h.getKey())) payload=h.getValue();
      }
      if(payload==null || payload.length()>(order?24000:2048)) return empty(400,"Bad Request");
      boolean write=(order&&!"orders/active".equals(action))||action.matches("start|verify|call|call/status|logout");
      android.content.SharedPreferences prefs=getPreferences(MODE_PRIVATE);
      String session=prefs.getString("customerToken", "");
      javax.net.ssl.HttpsURLConnection connection=null;
      try{
          if((order||"card".equals(action)||"me".equals(action)||"logout".equals(action))&&session.isEmpty())return empty(401,"Unauthorized");
          connection=(javax.net.ssl.HttpsURLConnection)new java.net.URL(UPDATE_ORIGIN+"/api/public/unagi/"+(order?"":"auth/")+action).openConnection();
          connection.setConnectTimeout(8000);
          connection.setReadTimeout(order?60000:12000);
          connection.setUseCaches(false);
          connection.setInstanceFollowRedirects(false);
          connection.setRequestProperty("X-Unagi-Client","android");
          if(!session.isEmpty())connection.setRequestProperty("Authorization","Bearer "+session);
          if(write){
              connection.setRequestMethod("POST");
              connection.setRequestProperty("Content-Type","application/json");
              connection.setDoOutput(true);
              byte[] data=android.util.Base64.decode(payload,android.util.Base64.DEFAULT);
              try(java.io.OutputStream out=connection.getOutputStream()){out.write(data);}
          }
          int status=connection.getResponseCode();
          if(status>=300&&status<400)return empty(503,"Unavailable");
          if((status==401 && "me".equals(action))||("logout".equals(action)&&(status==200||status==401)))
              {PushService.reset(prefs);prefs.edit().remove("customerToken").apply();}
          java.io.ByteArrayOutputStream buf=new java.io.ByteArrayOutputStream();
          try(java.io.InputStream in=status==200?connection.getInputStream():connection.getErrorStream()){
              byte[] chunk=new byte[2048];
              int n;
              while((n=in.read(chunk))!=-1){
                  if(buf.size()+n>(order?524288:32768))throw new IOException("Unexpected response size");
                  buf.write(chunk,0,n);
              }
          }
          org.json.JSONObject result=new org.json.JSONObject(buf.toString("UTF-8"));
          if(status==200&&("verify".equals(action)||("call/status".equals(action)&&"authenticated".equals(result.optString("status"))))){
              String bearer=result.getString("token");
              if(!bearer.matches("[a-f0-9]{64}"))return empty(503,"Unavailable");
              PushService.reset(prefs);
              prefs.edit().putString("customerToken",bearer).apply();
          }
          if("orders/active".equals(action)&&status==200){
              org.json.JSONArray list=result.getJSONArray("orders");
              boolean active=false;
              for(int i=0;i<list.length();i++)active|=list.getJSONObject(i).optBoolean("active");
              if(active)runOnUiThread(this::trackOrder);
          }
          if(status==401||"logout".equals(action)||("verify".equals(action)||("call/status".equals(action)&&"authenticated".equals(result.optString("status"))))&&status==200)
              stopService(new android.content.Intent(this,OrderTracker.class));
          result.remove("token");
          return new WebResourceResponse("application/json","UTF-8",status,status==200?"OK":"Request failed",
              java.util.Collections.singletonMap("Cache-Control","no-store"),
              new java.io.ByteArrayInputStream(result.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8)));
      }catch(Exception e){return empty(503,"Unavailable");}
      finally{if(connection!=null)connection.disconnect();}
  }
    private void checkUpdate(boolean manual) {
        if (checkingUpdate) return;
        checkingUpdate = true;
        if(manual) android.widget.Toast.makeText(this, "Проверяем обновления…", android.widget.Toast.LENGTH_SHORT).show();
        new Thread(() -> {
            try {
                javax.net.ssl.HttpsURLConnection connection = (javax.net.ssl.HttpsURLConnection)
                    new java.net.URL(UPDATE_ORIGIN + "/updates/android/latest.json").openConnection();
                connection.setConnectTimeout(10000);
                connection.setReadTimeout(10000);
                connection.setInstanceFollowRedirects(false);
                org.json.JSONObject release;
                try {
                    if (connection.getResponseCode() != 200) throw new IOException("Update unavailable");
                    try (java.io.InputStream input = connection.getInputStream()) {
                        java.io.ByteArrayOutputStream output = new java.io.ByteArrayOutputStream();
                        byte[] buffer = new byte[1024];
                        int count;
                        while ((count = input.read(buffer)) != -1) {
                            if (output.size() + count > 16384) throw new IOException("Manifest too large");
                            output.write(buffer, 0, count);
                        }
                        byte[] bytes = output.toByteArray();
                        release = new org.json.JSONObject(new String(bytes, java.nio.charset.StandardCharsets.UTF_8));
                    }
                } finally { connection.disconnect(); }
                int version = release.getInt("versionCode");
                String apk = release.getString("apk");
                String hash = release.getString("sha256");
                long size = release.getLong("size");
                if (!apk.matches("/updates/android/unagi-[0-9]+\\.apk") ||
                    !apk.equals("/updates/android/unagi-" + version + ".apk") || !hash.matches("[a-f0-9]{64}") ||
                    size <= 0 || size > 100L*1024*1024 || !getPackageName().equals(release.getString("packageName"))) throw new IOException("Invalid release");
                if (version > BuildConfig.VERSION_CODE && getPackageManager().canRequestPackageInstalls()) {
                    downloadUpdate(apk,hash,size);
                    return;
                }
                runOnUiThread(() -> {
                    if (isFinishing() || isDestroyed()) return;
                    android.app.AlertDialog.Builder dialog = new android.app.AlertDialog.Builder(this);
                    if (version <= BuildConfig.VERSION_CODE) {
                        if(manual) dialog.setTitle("Обновлений нет").setMessage("Установлена версия " + BuildConfig.VERSION_NAME)
                            .setPositiveButton("Хорошо", null).show();
                    } else {
                        dialog.setTitle("Доступно обновление").setMessage("Разрешите приложению устанавливать обновления. Затем вернитесь в UNAGI.")
                            .setNegativeButton("Позже", null).setPositiveButton("Настройки", (d, which) -> {
                                awaitingInstallPermission = true;
                                startActivity(new android.content.Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                    android.net.Uri.parse("package:" + getPackageName())));
                            }).show();
                    }
                });
            } catch (Exception e) {
                if(manual) runOnUiThread(() -> {
                    if (!isFinishing() && !isDestroyed()) new android.app.AlertDialog.Builder(this)
                        .setTitle("Не удалось проверить обновления")
                        .setMessage("Проверьте интернет и попробуйте ещё раз. Установленная версия продолжает работать.")
                        .setPositiveButton("Хорошо", null).show();
                });
            } finally { runOnUiThread(() -> checkingUpdate = false); }
        }, "unagi-update").start();
    }
    private boolean awaitingInstallPermission;
    @Override protected void onResume() {
        super.onResume();
        PushService.sync(this,getPreferences(MODE_PRIVATE));
        foreground=true;
        if(awaitingInstallPermission){awaitingInstallPermission=false;if(getPackageManager().canRequestPackageInstalls())checkUpdate(true);}
    }
    private void downloadUpdate(String apk,String hash,long size) throws Exception {
        javax.net.ssl.HttpsURLConnection connection=(javax.net.ssl.HttpsURLConnection)new java.net.URL(UPDATE_ORIGIN+apk).openConnection();
        connection.setConnectTimeout(15000);connection.setReadTimeout(30000);connection.setInstanceFollowRedirects(false);
        android.content.pm.PackageInstaller installer=getPackageManager().getPackageInstaller();
        android.content.pm.PackageInstaller.SessionParams params=new android.content.pm.PackageInstaller.SessionParams(android.content.pm.PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(getPackageName());params.setSize(size);
        int id=installer.createSession(params);boolean committed=false;
        try(android.content.pm.PackageInstaller.Session session=installer.openSession(id)){
            if(connection.getResponseCode()!=200)throw new IOException("Download failed");
            java.security.MessageDigest digest=java.security.MessageDigest.getInstance("SHA-256");long total=0;
            try(java.io.InputStream input=connection.getInputStream();java.io.OutputStream output=session.openWrite("base.apk",0,size)){
                byte[] buffer=new byte[32768];int count;
                while((count=input.read(buffer))!=-1){total+=count;if(total>size)throw new IOException("Invalid size");digest.update(buffer,0,count);output.write(buffer,0,count);}
                session.fsync(output);
            }
            StringBuilder actual=new StringBuilder();for(byte b:digest.digest())actual.append(String.format(java.util.Locale.ROOT,"%02x",b&255));
            if(total!=size||!actual.toString().equals(hash))throw new IOException("Invalid download");
            android.content.Intent callback=new android.content.Intent(this,UpdateReceiver.class).setAction("ru.unagi.mobile.UPDATE_RESULT");
            int flags=android.app.PendingIntent.FLAG_UPDATE_CURRENT;
            if(android.os.Build.VERSION.SDK_INT>=31)flags|=android.app.PendingIntent.FLAG_MUTABLE;
            android.app.PendingIntent pending=android.app.PendingIntent.getBroadcast(this,id,callback,flags);
            session.commit(pending.getIntentSender());committed=true;
        } finally {connection.disconnect();if(!committed)installer.abandonSession(id);}
    }
    private void applyAppearance(FrameLayout container, boolean dark) {
        int background = dark ? Color.rgb(18,18,20) : Color.WHITE;
        container.setBackgroundColor(background);
        web.setBackgroundColor(background);
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | (dark ? 0 :
            View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR));
    }

    private WebResourceResponse empty(int status, String message) {
        return new WebResourceResponse("text/plain", "UTF-8", status, message, null,
            new java.io.ByteArrayInputStream(new byte[0]));
    }
    private void handleBack() {
        web.evaluateJavascript("window.UnagiApp ? window.UnagiApp.back() : false", handled -> {
            if (!"true".equals(handled)) moveTaskToBack(true);
        });
    }
    // API 33+ uses the platform OnBackInvokedDispatcher registered above.
    // Keep this legacy override solely for Android 8вЂ“12; no AndroidX dependency is needed.
    @android.annotation.SuppressLint("GestureBackNavigation")
    @Override public void onBackPressed() { handleBack(); }
    @Override protected void onDestroy() {
        web.destroy();
        super.onDestroy();
    }
}

