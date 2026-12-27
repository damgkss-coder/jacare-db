package bo.jacare.central;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.webkit.*;
import android.widget.*;
import android.view.View;
import android.graphics.Color;
import android.util.Base64;
import java.io.OutputStream;
import org.json.JSONObject;
import org.json.JSONTokener;

public final class MainActivity extends Activity {
    private static final String HOST="jacare-db.onrender.com";
    private static final String ORIGIN="https://"+HOST;
    private static final String HOME=ORIGIN+"/mobile";
    private static final int PICK=7, SAVE=8, MAX_BYTES=12*1024*1024;
    private WebView web;
    private LinearLayout offline;
    private boolean failed=false, saving=false;
    private ValueCallback<Uri[]> upload;
    private byte[] pendingDownload;
    private final Handler handler=new Handler(Looper.getMainLooper());

    private boolean trusted(Uri u) {
        return u!=null && "https".equalsIgnoreCase(u.getScheme()) &&
          HOST.equalsIgnoreCase(u.getHost()) && (u.getPort()==-1 || u.getPort()==443) &&
          u.getUserInfo()==null;
    }
    private void notice(String s) { Toast.makeText(this,s,Toast.LENGTH_LONG).show(); }
    private boolean external(Uri u) {
        if (u!=null && "https".equalsIgnoreCase(u.getScheme())) {
            try { startActivity(new Intent(Intent.ACTION_VIEW,u)); }
            catch (Exception e) { notice("No hay una aplicación para abrir el enlace."); }
        } else notice("Enlace no seguro o no compatible.");
        return true;
    }
    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        FrameLayout root=new FrameLayout(this);
        web=new WebView(this);
        web.setBackgroundColor(Color.TRANSPARENT);
        root.addView(web,new FrameLayout.LayoutParams(-1,-1));
        offline=new LinearLayout(this);
        offline.setOrientation(LinearLayout.VERTICAL); offline.setGravity(android.view.Gravity.CENTER);
        offline.setPadding(32,32,32,32);
        TextView title=new TextView(this); title.setText("Sin conexión con Jacaré Central");
        title.setTextSize(20); title.setGravity(android.view.Gravity.CENTER);
        TextView hint=new TextView(this); hint.setText("Comprobá tu internet e intentá nuevamente. Tus datos permanecen en el servidor.");
        hint.setPadding(0,20,0,20); hint.setGravity(android.view.Gravity.CENTER);
        Button retry=new Button(this);retry.setText("Reintentar");retry.setOnClickListener(v->{failed=false;offline.setVisibility(View.GONE); web.setVisibility(View.VISIBLE);web.loadUrl(HOME);});
        offline.addView(title);offline.addView(hint);offline.addView(retry);
        offline.setVisibility(View.GONE);root.addView(offline);setContentView(root);
        WebSettings settings=web.getSettings();
        settings.setJavaScriptEnabled(true);settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSafeBrowsingEnabled(true);
        CookieManager cookies=CookieManager.getInstance();
        cookies.setAcceptCookie(true);cookies.setAcceptThirdPartyCookies(web,false);
        WebView.setWebContentsDebuggingEnabled(false);
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req){
                if(!req.isForMainFrame())return false;
                return trusted(req.getUrl())?false:external(req.getUrl());
            }
            @Override public void onPageStarted(WebView view,String url,android.graphics.Bitmap favicon){
                if(!trusted(Uri.parse(url))){view.stopLoading();return;}
                failed=false;
            }
            @Override public void onReceivedError(WebView view,WebResourceRequest req,WebResourceError error){
                if(req.isForMainFrame()){failed=true;view.setVisibility(View.GONE);offline.setVisibility(View.VISIBLE);}
            }
            @Override public void onPageFinished(WebView view,String url){
                if(!failed && trusted(Uri.parse(url))){offline.setVisibility(View.GONE);view.setVisibility(View.VISIBLE);}
            }
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onShowFileChooser(WebView view,ValueCallback<Uri[]> choice,FileChooserParams params){
                if(!trusted(Uri.parse(view.getUrl()))){choice.onReceiveValue(null);return true;}
                if(upload!=null)upload.onReceiveValue(null);
                upload=choice;
                try{startActivityForResult(params.createIntent(),PICK);}
                catch(Exception e){upload.onReceiveValue(null);upload=null;notice("No se pudo abrir el selector de archivos.");}
                return true;
            }
        });
        web.setDownloadListener((url,ua,disposition,type,length)->download(url,disposition,type));
        if(saved==null || web.restoreState(saved)==null)web.loadUrl(HOME);
    }
    private void download(String source,String disposition,String mime) {
        if(saving || !trusted(Uri.parse(web.getUrl())))return;
        Uri url=Uri.parse(source);
        boolean blob=source.startsWith("blob:"+ORIGIN+"/");
        if(!blob && !trusted(url)){external(url);return;}
        final String filename=URLUtil.guessFileName(source,disposition,mime).replaceAll("[^a-zA-Z0-9._-]","_");
        final String format=(mime==null || mime.isEmpty())?"application/octet-stream":mime;
        saving=true;
        // A bounded, same-origin download only. No JavaScript-to-native bridge.
        String script="(()=>{window.__jacareNativeDownload=null;fetch("+JSONObject.quote(source)+
          ",{credentials:'same-origin'}).then(r=>{if(!r.ok)throw Error();return r.blob()}).then(b=>{if(b.size>"+MAX_BYTES+
          ")throw Error();const reader=new FileReader();reader.onload=()=>{window.__jacareNativeDownload=String(reader.result).split(',')[1]};reader.onerror=()=>{window.__jacareNativeDownload='ERROR'};reader.readAsDataURL(b)}).catch(()=>window.__jacareNativeDownload='ERROR')})()";
        web.evaluateJavascript(script,ignored->pollDownload(filename,format,0));
    }
    private void pollDownload(String filename,String mime,int attempts){
        if(isFinishing() || !trusted(Uri.parse(web.getUrl())) || attempts>=90){
            saving=false;notice("No se pudo descargar el archivo.");return;
        }
        web.evaluateJavascript("window.__jacareNativeDownload===null?null:window.__jacareNativeDownload",value->{
            try{
                Object parsed=new JSONTokener(value).nextValue();
                if(parsed==JSONObject.NULL){handler.postDelayed(()->pollDownload(filename,mime,attempts+1),200);return;}
                String data=(String)parsed;
                if("ERROR".equals(data) || data.length()>MAX_BYTES*2)throw new Exception();
                pendingDownload=Base64.decode(data,Base64.DEFAULT);
                if(pendingDownload.length>MAX_BYTES)throw new Exception();
                web.evaluateJavascript("delete window.__jacareNativeDownload",null);
                Intent intent=new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(mime).putExtra(Intent.EXTRA_TITLE,filename);
                startActivityForResult(intent,SAVE);
            }catch(Exception e){pendingDownload=null;saving=false;notice("Descarga no disponible. Reintentá desde Central.");}
        });
    }
    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        if(request==PICK && upload!=null){ValueCallback<Uri[]> c=upload;upload=null;c.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result,data));}
        if(request==SAVE){
            try{if(result==RESULT_OK && data!=null && data.getData()!=null && pendingDownload!=null){
                try(OutputStream out=getContentResolver().openOutputStream(data.getData())){if(out==null)throw new Exception();out.write(pendingDownload);}
                notice("Archivo guardado.");
            }}catch(Exception e){notice("No se pudo guardar el archivo.");}
            finally{pendingDownload=null;saving=false;}
        }
    }
    @Override protected void onSaveInstanceState(Bundle bundle){super.onSaveInstanceState(bundle);web.saveState(bundle);}
    @Override protected void onPause(){super.onPause();CookieManager.getInstance().flush();}
    @Override public void onBackPressed(){if(web.getVisibility()==View.VISIBLE && web.canGoBack())web.goBack();else super.onBackPressed();}
    @Override protected void onDestroy(){handler.removeCallbacksAndMessages(null);if(upload!=null)upload.onReceiveValue(null);pendingDownload=null;web.destroy();super.onDestroy();}
}
