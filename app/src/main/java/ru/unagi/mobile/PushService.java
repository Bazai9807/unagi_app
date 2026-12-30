package ru.unagi.mobile;

import android.app.*;
import android.content.*;
import com.google.firebase.FirebaseApp;
import com.google.firebase.messaging.*;
import java.util.concurrent.Executors;
import java.nio.charset.StandardCharsets;
import javax.net.ssl.HttpsURLConnection;
import java.net.URL;
import org.json.JSONObject;

public final class PushService extends FirebaseMessagingService {
    private static final String[] keys={"orders","loyalty","marketing"};
    private static final String[] names={"Статус заказа","Бонусы и уровень лояльности","Акции и персональные предложения"};
    private static final java.util.concurrent.ExecutorService queue=Executors.newSingleThreadExecutor();
    private static SharedPreferences prefs(Context c){
        return c.getSharedPreferences(MainActivity.class.getName(),MODE_PRIVATE);
    }
    private static String digest(String value){
        try{
            byte[] bytes=java.security.MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
            StringBuilder result=new StringBuilder();
            for(byte b:bytes)result.append(String.format(java.util.Locale.US,"%02x",b&255));
            return result.toString();
        }catch(Exception e){throw new IllegalStateException(e);}
    }
    static void settings(MainActivity a){
        SharedPreferences p=a.getPreferences(MODE_PRIVATE);
        String session=p.getString("customerToken","");
        if(session.isEmpty())return;
        if(FirebaseApp.getApps(a).isEmpty()){
            new AlertDialog.Builder(a).setTitle("Уведомления").setMessage("Push-рассылки ещё не подключены. Отслеживание заказов работает отдельно.").setPositiveButton("Закрыть",null).show();
            return;
        }
        boolean[] checked=new boolean[keys.length];
        for(int i=0;i<keys.length;i++)checked[i]=p.getBoolean("push."+keys[i],false);
        new AlertDialog.Builder(a).setTitle("Уведомления").setMultiChoiceItems(names,checked,(d,i,v)->checked[i]=v)
          .setNegativeButton("Отмена",null).setPositiveButton("Сохранить",(d,w)->{
            if(!session.equals(p.getString("customerToken","")))return;
            SharedPreferences.Editor editor=p.edit();
            boolean any=false;
            for(int i=0;i<keys.length;i++){editor.putBoolean("push."+keys[i],checked[i]);any|=checked[i];}
            editor.putBoolean("push.configured",true).apply();
            if(any&&android.os.Build.VERSION.SDK_INT>=33&&a.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)!=android.content.pm.PackageManager.PERMISSION_GRANTED)
                a.requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS},702);
            sync(a,p);
          }).show();
    }
    static void reset(SharedPreferences p){
        SharedPreferences.Editor editor=p.edit().remove("push.configured").remove("push.registered");
        for(String k:keys)editor.remove("push."+k);
        editor.apply();
    }
    static void sync(Context c,SharedPreferences p){
        if(!p.getBoolean("push.configured",false)||FirebaseApp.getApps(c).isEmpty())return;
        FirebaseMessaging.getInstance().getToken().addOnSuccessListener(t->upload(p,t));
    }
    @Override public void onNewToken(String token){upload(prefs(this),token);}
    private static void upload(SharedPreferences p,String token){
        queue.execute(()->{
            String bearer=p.getString("customerToken","");
            if(bearer.isEmpty()||!p.getBoolean("push.configured",false))return;
            HttpsURLConnection conn=null;
            try{
                JSONObject data=new JSONObject().put("token",token);
                for(String k:keys)data.put(k,p.getBoolean("push."+k,false));
                String fingerprint=digest(bearer+data);
                if(fingerprint.equals(p.getString("push.registered","")))return;
                conn=(HttpsURLConnection)new URL(MainActivity.UPDATE_ORIGIN+"/api/public/unagi/auth/push").openConnection();
                conn.setConnectTimeout(6000);conn.setReadTimeout(8000);conn.setInstanceFollowRedirects(false);
                conn.setRequestMethod("POST");conn.setDoOutput(true);
                conn.setRequestProperty("Authorization","Bearer "+bearer);
                conn.setRequestProperty("Content-Type","application/json");
                try(java.io.OutputStream out=conn.getOutputStream()){out.write(data.toString().getBytes(StandardCharsets.UTF_8));}
                if(conn.getResponseCode()==200)p.edit().putString("push.registered",fingerprint).apply();
            }catch(Exception ignored){/* Retry on next resume. */}
            finally{if(conn!=null)conn.disconnect();}
        });
    }
    static synchronized boolean firstAlert(SharedPreferences p,String order,String status){
        String key="alert."+digest(order);
        if(status==null||status.equals(p.getString(key,"")))return false;
        p.edit().putString(key,status).apply();
        return true;
    }
    @Override public void onMessageReceived(RemoteMessage message){
        java.util.Map<String,String> data=message.getData();
        SharedPreferences p=prefs(this);
        String bearer=p.getString("customerToken",""),kind=data.get("kind"),id=data.get("id");
        int i=java.util.Arrays.asList(keys).indexOf(kind);
        if(i<0||id==null||bearer.isEmpty()||!digest(bearer).equals(data.get("session"))||!p.getBoolean("push."+kind,false))return;
        NotificationManager manager=getSystemService(NotificationManager.class);
        if(!manager.areNotificationsEnabled())return;
        String channel="push."+kind;
        manager.createNotificationChannel(new NotificationChannel(channel,names[i],NotificationManager.IMPORTANCE_DEFAULT));
        PendingIntent open=PendingIntent.getActivity(this,0,new Intent(this,MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP),PendingIntent.FLAG_IMMUTABLE);
        Notification n=new Notification.Builder(this,channel).setSmallIcon(R.drawable.ic_launcher)
          .setContentTitle(data.get("title")).setContentText(data.get("body")).setStyle(new Notification.BigTextStyle().bigText(data.get("body")))
          .setContentIntent(open).setVisibility(Notification.VISIBILITY_PRIVATE).setOnlyAlertOnce(true).setAutoCancel(true).build();
        if("orders".equals(kind)){
            String order=data.get("order");
            if(order!=null&&firstAlert(p,order,data.get("status")))manager.notify(order,703,n);
        }else manager.notify(id,203,n);
    }
}
