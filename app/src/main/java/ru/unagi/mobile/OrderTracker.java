package ru.unagi.mobile;

import android.app.*;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.IBinder;
import android.os.Build;
import org.json.*;
import java.util.*;
import java.util.concurrent.*;
import javax.net.ssl.HttpsURLConnection;
import java.net.URL;
import java.io.*;

public final class OrderTracker extends Service {
    private static final String TRACK="order-progress", CHANGE="order-changes";
    private static final int ID=702;
    private final ScheduledExecutorService worker=Executors.newSingleThreadScheduledExecutor();
    private final Map<String,String> seen=new HashMap<>();
    private volatile HttpsURLConnection stream;
    private volatile boolean stopped;
    private NotificationManager manager;
    private SharedPreferences prefs;
    private String version="";
    private int errors;
    private long started;

    @Override public IBinder onBind(Intent intent){return null;}
    @Override public void onCreate(){
        super.onCreate();
        started=android.os.SystemClock.elapsedRealtime();
        prefs=getSharedPreferences(MainActivity.class.getName(),MODE_PRIVATE);
        manager=getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel(TRACK,"Текущий заказ",NotificationManager.IMPORTANCE_LOW));
        manager.createNotificationChannel(new NotificationChannel(CHANGE,"Этапы заказа",NotificationManager.IMPORTANCE_DEFAULT));
        startForeground(ID,base(TRACK,"Проверяем статус заказа","").setOngoing(true).build());
    }
    private boolean running;
    @Override public int onStartCommand(Intent intent,int flags,int startId){
        if(!running){
            if(intent!=null&&intent.hasExtra("prefs"))prefs=getSharedPreferences(intent.getStringExtra("prefs"),MODE_PRIVATE);
            running=true;
            worker.execute(this::refresh);
        }
        return START_NOT_STICKY;
    }
    private Notification.Builder base(String channel,String title,String text){
        Intent open=new Intent(this,MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP|Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return new Notification.Builder(this,channel).setSmallIcon(R.drawable.ic_order)
            .setContentTitle(title).setContentText(text).setColor(0xfff47714)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setContentIntent(PendingIntent.getActivity(this,ID,open,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT));
    }
    private String label(String s){
        switch(s){
            case "unconfirmed":return "Ожидает подтверждения";
            case "accepted":return "Подтверждён";
            case "preparing":return "Готовится";
            case "ready":return "Готов";
            case "delivering":return "Курьер в пути";
            case "delivered":return "Доставлен";
            case "closed":return "Завершён";
            case "cancelled":return "Отменён";
            case "rejected":return "Не принят";
            case "review":return "Сумма уточняется";
            default:return "Проверяем отправку";
        }
    }
    static int stageProgress(String status){
        switch(status){
            case "unconfirmed":return 0;
            case "accepted":return 1;
            case "preparing":return 2;
            case "ready":return 3;
            case "delivering":return 4;
            case "closed":case "delivered":return 6;
            default:return -1;
        }
    }
    private android.widget.RemoteViews stages(String title,boolean pickup,int progress){
        android.widget.RemoteViews view=new android.widget.RemoteViews(getPackageName(),R.layout.order_progress);
        view.setTextViewText(R.id.order_title,title);
        int[] slots={R.id.stage_0,R.id.stage_1,R.id.stage_2,R.id.stage_3};
        int[] icons={R.drawable.stage_wait,R.drawable.stage_cook,pickup?R.drawable.stage_bag:R.drawable.stage_ride,R.drawable.stage_done};
        for(int i=0;i<slots.length;i++){
            boolean current=progress>=0&&i==progress/2;
            view.setImageViewResource(slots[i],icons[i]);
            view.setInt(slots[i],"setColorFilter",i*2<=progress?0xfff47714:0xff90969c);
            view.setInt(slots[i],"setImageAlpha",current?255:i*2<=progress?195:145);
        }
        view.setProgressBar(R.id.order_steps,6,Math.max(0,progress),false);
        return view;
    }
    private Notification.Builder progressNotification(String channel,JSONObject order,String title,String text){
        boolean pickup="pickup".equals(order.optString("mode"));
        int progress=stageProgress(order.optString("status"));
        if(pickup&&progress==3)progress=4;
        return base(channel,title,text).setStyle(new Notification.DecoratedCustomViewStyle())
            .setCustomContentView(stages(title,pickup,progress))
            .setCustomBigContentView(stages(title,pickup,progress));
    }
    private void display(JSONObject data)throws JSONException{
        JSONArray orders=data.getJSONArray("orders");
        JSONObject active=null;
        for(int i=0;i<orders.length();i++){
            JSONObject o=orders.getJSONObject(i);
            String key=o.getString("id"),status=o.getString("status");
            String old=seen.put(key,status);
            if(old!=null&&!old.equals(status)){
                String number="Заказ № "+o.optString("number");
                boolean complete="delivered".equals(status)||"closed".equals(status);
                Notification.Builder notice=complete?progressNotification(CHANGE,o,number+" · "+label(status),"Спасибо за заказ!"):
                    base(CHANGE,number,label(status));
                if(PushService.firstAlert(prefs,key,status))manager.notify(key,ID+1,notice.setAutoCancel(true).build());
            }
            if(o.optBoolean("active")&&active==null)active=o;
        }
        if(active==null){stopSelf();return;}
        String status=active.getString("status"),title="Заказ № "+active.optString("number")+" · "+label(status);
        long due=active.optLong("due",0);
        boolean late=due>0&&due<=System.currentTimeMillis();
        String text=active.optBoolean("stale")?"Обновляем статус":late?"Заказ задерживается":
            "pickup".equals(active.optString("mode"))?"Самовывоз":"Доставка";
        if(late||active.optBoolean("stale"))title="№ "+active.optString("number")+" · "+text;
        Notification.Builder n=progressNotification(TRACK,active,title,text).setOnlyAlertOnce(true).setOngoing(true).setShowWhen(false);
        if(due>0&&!late)n.setWhen(due).setShowWhen(true).setUsesChronometer(true).setChronometerCountDown(true);
        manager.notify(ID,n.build());
    }
    private void refresh(){
        String token=prefs.getString("customerToken","");
        if(stopped||token.isEmpty()||android.os.SystemClock.elapsedRealtime()-started>5*3600000L){stopSelf();return;}
        int delay=2;
        try{
            HttpsURLConnection c=(HttpsURLConnection)new URL(MainActivity.UPDATE_ORIGIN+"/api/public/unagi/orders/active").openConnection();
            stream=c;c.setInstanceFollowRedirects(false);c.setConnectTimeout(8000);c.setReadTimeout(28000);c.setUseCaches(false);
            c.setRequestProperty("Authorization","Bearer "+token);
            if(!version.isEmpty())c.setRequestProperty("X-Order-Version",version);
            if(c.getResponseCode()==401){stopSelf();return;}
            if(c.getResponseCode()!=200)throw new IOException();
            ByteArrayOutputStream body=new ByteArrayOutputStream();
            try(InputStream in=c.getInputStream()){
                byte[] buf=new byte[2048];int count;
                while((count=in.read(buf))!=-1){if(body.size()+count>65536)throw new IOException();body.write(buf,0,count);}
            }
            if(stopped||!token.equals(prefs.getString("customerToken","")))return;
            JSONObject data=new JSONObject(body.toString("UTF-8"));
            display(data);version=data.getString("version");errors=0;
        }catch(Exception e){
            if(stopped)return;
            if(++errors>=3)manager.notify(ID,base(TRACK,"Нет связи","Обновляем статус заказа").setOngoing(true).build());
            delay=Math.min(60,errors*5);
        }finally{if(stream!=null)stream.disconnect();stream=null;}
        if(!stopped)try{worker.schedule(this::refresh,delay,TimeUnit.SECONDS);}catch(RejectedExecutionException ignored){}
    }
    @Override public void onTimeout(int startId,int fgsType){stopSelf();}
    @Override public void onDestroy(){
        stopped=true;worker.shutdownNow();stopForeground(STOP_FOREGROUND_REMOVE);super.onDestroy();
    }
}
