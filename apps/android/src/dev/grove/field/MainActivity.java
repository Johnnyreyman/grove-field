package dev.grove.field;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.ParcelFileDescriptor;
import android.provider.MediaStore;
import android.util.Log;
import android.widget.Toast;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Collections;
import org.json.JSONObject;

public class MainActivity extends Activity {
    private static final String TAG = "GrovePhoto";
    private static final int FILE_CHOOSER = 41;
    private static final int CAMERA = 42;
    private static final int STORAGE_PERMISSION = 43;
    private static final int WALK_PERMISSION = 44;
    private static final int WALK_NOTIFICATION = 74;
    private static final String WALK_CHANNEL = "grove_walk";
    private static final String PREFS = "grove";
    private static final String PENDING_PHOTO = "pendingPhoto";
    private static final String PHOTO_RESULT = "photoResult";

    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private String pendingPhotoName;
    private String pendingPhotoStep;
    private Uri pendingPhotoUri;
    private JSONObject pendingWalk;
    private String pendingWalkAction;
    private int pendingWalkIndex = -1;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        web = new WebView(this);
        setContentView(web);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        web.addJavascriptInterface(new GroveCameraBridge(), "GroveCamera");
        web.addJavascriptInterface(new GroveWalkBridge(), "GroveWalk");
        web.setWebViewClient(new AssetClient());
        web.setWebChromeClient(new FileChooser());
        web.loadUrl(startUrl(getIntent()));
        readWalkIntent(getIntent());
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == FILE_CHOOSER) {
            if (fileCallback == null) return;
            Uri[] picked = null;
            if (resultCode == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    int count = data.getClipData().getItemCount();
                    picked = new Uri[count];
                    for (int i = 0; i < count; i++) picked[i] = data.getClipData().getItemAt(i).getUri();
                } else if (data.getData() != null) {
                    picked = new Uri[] { data.getData() };
                }
            }
            fileCallback.onReceiveValue(picked);
            fileCallback = null;
            return;
        }
        if (requestCode == CAMERA) finishPhoto(resultCode == RESULT_OK, data);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        if (requestCode == STORAGE_PERMISSION) {
            if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                startCamera(pendingPhotoName);
            } else {
                String name = pendingPhotoName;
                pendingPhotoName = null;
                sendPhotoResult(false, name, pendingPhotoStep, "Storage permission is needed to save photos.");
            }
            return;
        }
        if (requestCode == WALK_PERMISSION) {
            postWalkNotification();
            return;
        }
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        readWalkIntent(intent);
        if (web != null) {
            String url = startUrl(intent);
            if (web.getUrl() == null || !url.equals(web.getUrl())) web.loadUrl(url);
            runWalkAction();
        }
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    private static String startUrl(Intent intent) {
        String cable = null;
        if (intent != null) {
            cable = intent.getStringExtra("cable");
            Uri data = intent.getData();
            if ((cable == null || cable.isEmpty()) && data != null) cable = data.getQueryParameter("cable");
        }
        if (cable == null || cable.isEmpty()) return "https://appassets.androidplatform.net/index.html";
        return "https://appassets.androidplatform.net/index.html?cable=" + Uri.encode(cable);
    }

    private void readWalkIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getStringExtra("groveWalkAction");
        if (action == null || (!"copy".equals(action) && !"next".equals(action))) return;
        intent.removeExtra("groveWalkAction");
        pendingWalkAction = action;
        pendingWalkIndex = intent.getIntExtra("groveWalkIndex", -1);
    }

    private void startWalk(String json) {
        try {
            pendingWalk = new JSONObject(json);
        } catch (Exception ignored) {
            return;
        }
        if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            android.content.SharedPreferences prefs = getSharedPreferences("grove", MODE_PRIVATE);
            if (!prefs.getBoolean("askedNotifications", false)) {
                prefs.edit().putBoolean("askedNotifications", true).apply();
                requestPermissions(new String[] { Manifest.permission.POST_NOTIFICATIONS }, WALK_PERMISSION);
            }
        }
        postWalkNotification();
    }

    private void postWalkNotification() {
        if (pendingWalk == null) return;
        NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (manager == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                WALK_CHANNEL, "Grove form fill", NotificationManager.IMPORTANCE_HIGH);
            channel.setDescription("Copy the next form value and keep moving.");
            manager.createNotificationChannel(channel);
        }
        String label = pendingWalk.optString("label", "Form field");
        String value = pendingWalk.optString("value", "");
        int index = pendingWalk.optInt("index", 1);
        int total = pendingWalk.optInt("total", 1);
        String text = value.isEmpty() ? "Tap to copy this value" : value;
        if (text.length() > 140) text = text.substring(0, 140) + "…";
        PendingIntent copy = walkIntent("copy", 75);
        PendingIntent next = walkIntent("next", 76);
        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Notification.Builder(this, WALK_CHANNEL)
            : new Notification.Builder(this);
        builder.setSmallIcon(android.R.drawable.ic_menu_edit)
            .setContentTitle("Grove · " + index + "/" + total + " · " + label)
            .setContentText(text)
            .setStyle(new Notification.BigTextStyle().bigText(text))
            .setOngoing(true)
            .setAutoCancel(false)
            .setCategory(Notification.CATEGORY_SERVICE)
            .setContentIntent(copy)
            .addAction(android.R.drawable.ic_menu_edit, "Copy & next", copy)
            .addAction(android.R.drawable.ic_menu_edit, "Skip", next);
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) builder.setPriority(Notification.PRIORITY_HIGH);
        manager.notify(WALK_NOTIFICATION, builder.build());
    }

    private PendingIntent walkIntent(String action, int requestCode) {
        Intent intent = new Intent(this, MainActivity.class);
        intent.putExtra("groveWalkAction", action);
        intent.putExtra("groveWalkIndex", pendingWalk == null ? -1 : pendingWalk.optInt("index", 1) - 1);
        intent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(this, requestCode, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private void stopWalk() {
        pendingWalk = null;
        NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (manager != null) manager.cancel(WALK_NOTIFICATION);
    }

    private void runWalkAction() {
        if (pendingWalkAction == null || web == null) return;
        String action = pendingWalkAction;
        int index = pendingWalkIndex;
        pendingWalkAction = null;
        pendingWalkIndex = -1;
        boolean copied = false;
        if ("copy".equals(action)) {
            String value = pendingWalk == null ? "" : pendingWalk.optString("value", "");
            copied = copyWalkValue(value);
        }
        try {
            JSONObject payload = new JSONObject();
            payload.put("action", copied ? "next" : action);
            payload.put("index", index);
            web.evaluateJavascript("window.groveWalkAction && window.groveWalkAction("
                + JSONObject.quote(payload.toString()) + ")", null);
        } catch (Exception ignored) {
            // The page may be reloading.
        }
    }

    private boolean copyWalkValue(String value) {
        if (value == null || value.isEmpty()) return false;
        ClipboardManager clipboard = (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
        if (clipboard == null) return false;
        try {
            clipboard.setPrimaryClip(ClipData.newPlainText("Grove form value", value));
            Toast.makeText(this, "Copied to the clipboard", Toast.LENGTH_SHORT).show();
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    private void takePhoto(final String rawName, final String stepId) {
        runOnUiThread(() -> {
            String name = cleanName(rawName);
            Log.d(TAG, "takePhoto name=" + name + " step=" + stepId);
            pendingPhotoName = name;
            pendingPhotoStep = stepId == null ? "" : stepId;
            getSharedPreferences(PREFS, MODE_PRIVATE).edit().remove(PHOTO_RESULT).apply();
            if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.P
                    && checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[] { Manifest.permission.WRITE_EXTERNAL_STORAGE }, STORAGE_PERMISSION);
                return;
            }
            startCamera(name);
        });
    }

    private void startCamera(String name) {
        try {
            pendingPhotoUri = createImageUri(name);
            savePendingPhoto(name, pendingPhotoStep, pendingPhotoUri);
            Log.d(TAG, "startCamera uri=" + pendingPhotoUri);
            Intent camera = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            camera.putExtra(MediaStore.EXTRA_OUTPUT, pendingPhotoUri);
            camera.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivityForResult(camera, CAMERA);
        } catch (ActivityNotFoundException missing) {
            discardPendingPhoto();
            sendPhotoResult(false, name, pendingPhotoStep, "No camera app is installed.");
        } catch (Exception error) {
            discardPendingPhoto();
            sendPhotoResult(false, name, pendingPhotoStep,
                error.getMessage() == null ? "Couldn’t open the camera." : error.getMessage());
        }
    }

    private Uri createImageUri(String name) throws IOException {
        ContentValues values = new ContentValues();
        values.put(MediaStore.Images.Media.DISPLAY_NAME, name + ".jpg");
        values.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            values.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/Grove");
        } else {
            File folder = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES), "Grove");
            if (!folder.exists() && !folder.mkdirs()) throw new IOException("Couldn’t make the Pictures/Grove folder.");
            File file = new File(folder, name + ".jpg");
            values.put(MediaStore.Images.Media.DATA, file.getAbsolutePath());
        }
        Uri uri = getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
        if (uri == null) throw new IOException("The camera roll didn’t make a file.");
        return uri;
    }

    private JSONObject pendingPhotoState() {
        try {
            String raw = getSharedPreferences(PREFS, MODE_PRIVATE).getString(PENDING_PHOTO, "");
            return raw.isEmpty() ? null : new JSONObject(raw);
        } catch (Exception ignored) {
            return null;
        }
    }

    private void savePendingPhoto(String name, String stepId, Uri uri) {
        try {
            JSONObject state = new JSONObject();
            state.put("name", name == null ? "" : name);
            state.put("stepId", stepId == null ? "" : stepId);
            state.put("uri", uri.toString());
            getSharedPreferences(PREFS, MODE_PRIVATE).edit().putString(PENDING_PHOTO, state.toString()).apply();
        } catch (Exception ignored) {
            // The in-memory values still cover this session.
        }
    }

    private void clearPendingPhoto() {
        getSharedPreferences(PREFS, MODE_PRIVATE).edit().remove(PENDING_PHOTO).apply();
    }

    private void finishPhoto(boolean saved, Intent data) {
        Log.d(TAG, "finishPhoto saved=" + saved + " hasData=" + (data != null));
        JSONObject state = pendingPhotoState();
        Uri uri = pendingPhotoUri;
        String name = pendingPhotoName;
        String stepId = pendingPhotoStep;
        if (state != null) {
            if (uri == null) {
                try {
                    String raw = state.optString("uri", "");
                    if (!raw.isEmpty()) uri = Uri.parse(raw);
                } catch (Exception ignored) {
                    // Leave the URI null and report below.
                }
            }
            if (name == null || name.isEmpty()) name = state.optString("name", "Grove photo");
            if (stepId == null || stepId.isEmpty()) stepId = state.optString("stepId", "");
        }
        pendingPhotoUri = null;
        pendingPhotoName = null;
        pendingPhotoStep = "";
        clearPendingPhoto();
        if (uri == null) {
            sendPhotoResult(false, name, stepId, "The camera didn’t return a photo. Try again.");
            return;
        }
        if (!saved) {
            deletePhoto(uri);
            sendPhotoResult(false, name, stepId, "The photo was canceled.");
            return;
        }
        boolean hasBytes = photoHasBytes(uri);
        Log.d(TAG, "output hasBytes=" + hasBytes);
        if (!hasBytes) {
            Bitmap thumb = null;
            if (data != null) {
                try {
                    Object extra = data.getParcelableExtra("data");
                    if (extra instanceof Bitmap) thumb = (Bitmap) extra;
                } catch (Exception ignored) {
                    // No usable thumbnail.
                }
            }
            if (thumb == null || !writeBitmap(uri, thumb)) {
                deletePhoto(uri);
                sendPhotoResult(false, name, stepId, "The camera didn’t save a photo. Try again.");
                return;
            }
        }
        sendPhotoResult(true, name, stepId, null);
    }

    private void deletePhoto(Uri uri) {
        try {
            getContentResolver().delete(uri, null, null);
        } catch (Exception ignored) {
            // The entry may already be gone.
        }
    }

    private boolean photoHasBytes(Uri uri) {
        try (ParcelFileDescriptor fd = getContentResolver().openFileDescriptor(uri, "r")) {
            return fd != null && fd.getStatSize() > 0;
        } catch (Exception ignored) {
            return false;
        }
    }

    private boolean writeBitmap(Uri uri, Bitmap bitmap) {
        try (OutputStream out = getContentResolver().openOutputStream(uri, "w")) {
            if (out == null) return false;
            bitmap.compress(Bitmap.CompressFormat.JPEG, 90, out);
            out.flush();
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    private void discardPendingPhoto() {
        if (pendingPhotoUri != null) deletePhoto(pendingPhotoUri);
        pendingPhotoUri = null;
        pendingPhotoName = null;
        pendingPhotoStep = "";
        clearPendingPhoto();
    }

    private static String cleanName(String raw) {
        String name = raw == null ? "" : raw;
        name = name.replaceAll("[\\\\/:*?\"<>|]+", " ").replaceAll("\\s+", " ").trim();
        if (name.length() > 80) name = name.substring(0, 80).trim();
        return name.isEmpty() ? "Grove photo" : name;
    }

    private void sendPhotoResult(boolean ok, String name, String stepId, String error) {
        try {
            JSONObject result = new JSONObject();
            result.put("ok", ok);
            result.put("name", name == null ? "" : name);
            result.put("stepId", stepId == null ? "" : stepId);
            if (error != null) result.put("error", error);
            getSharedPreferences(PREFS, MODE_PRIVATE).edit().putString(PHOTO_RESULT, result.toString()).apply();
            Log.d(TAG, "sendPhotoResult " + result.toString());
            deliverPhotoResult();
        } catch (Exception ignored) {
            // Nothing useful to report.
        }
    }

    private void deliverPhotoResult() {
        if (web == null) return;
        try {
            String raw = getSharedPreferences(PREFS, MODE_PRIVATE).getString(PHOTO_RESULT, "");
            if (raw.isEmpty()) return;
            web.evaluateJavascript("window.grovePhotoResult && window.grovePhotoResult("
                + JSONObject.quote(raw) + ")", null);
        } catch (Exception ignored) {
            // It will be delivered again when the page finishes loading.
        }
    }

    private void clearPhotoResult() {
        getSharedPreferences(PREFS, MODE_PRIVATE).edit().remove(PHOTO_RESULT).apply();
    }

    private final class GroveCameraBridge {
        @JavascriptInterface
        public void takePhoto(String filename, String stepId) {
            MainActivity.this.takePhoto(filename, stepId);
        }

        @JavascriptInterface
        public void resultReceived() {
            MainActivity.this.clearPhotoResult();
        }
    }

    private final class GroveWalkBridge {
        @JavascriptInterface
        public void start(String state) {
            MainActivity.this.startWalk(state);
        }

        @JavascriptInterface
        public void stop() {
            MainActivity.this.stopWalk();
        }

        @JavascriptInterface
        public void release() {
            moveTaskToBack(true);
        }
    }

    private final class FileChooser extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (fileCallback != null) fileCallback.onReceiveValue(null);
            fileCallback = callback;
            Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("*/*");
            intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[] {
                "application/json",
                "text/plain",
                "application/octet-stream",
                "*/*"
            });
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            try {
                startActivityForResult(Intent.createChooser(intent, "Import Grove configuration"), FILE_CHOOSER);
            } catch (ActivityNotFoundException missing) {
                fileCallback = null;
                return false;
            }
            return true;
        }
    }

    private final class AssetClient extends WebViewClient {
        @Override
        public void onPageFinished(WebView view, String url) {
            runWalkAction();
            deliverPhotoResult();
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            if (request == null || request.getUrl() == null) return null;
            if (!"appassets.androidplatform.net".equals(request.getUrl().getHost())) return null;
            String path = request.getUrl().getPath();
            if (path == null || path.equals("/") || path.isEmpty()) path = "index.html";
            else if (path.startsWith("/")) path = path.substring(1);
            if (path.contains("..")) return missing();
            try {
                return asset(path);
            } catch (IOException missingFile) {
                if (!path.contains(".")) {
                    try {
                        return asset("index.html");
                    } catch (IOException ignored) {
                        return missing();
                    }
                }
                return missing();
            }
        }
    }

    private WebResourceResponse asset(String path) throws IOException {
        InputStream in = getAssets().open(path);
        String mime = mime(path);
        String encoding = mime.startsWith("text/") || mime.contains("javascript") || mime.contains("json") || mime.contains("xml")
            ? "utf-8"
            : null;
        return new WebResourceResponse(mime, encoding, in);
    }

    private static WebResourceResponse missing() {
        return new WebResourceResponse(
            "text/plain",
            "utf-8",
            404,
            "missing",
            Collections.<String, String>emptyMap(),
            new ByteArrayInputStream(new byte[0])
        );
    }

    private static String mime(String path) {
        String lower = path.toLowerCase();
        if (lower.endsWith(".html")) return "text/html";
        if (lower.endsWith(".js")) return "text/javascript";
        if (lower.endsWith(".css")) return "text/css";
        if (lower.endsWith(".json")) return "application/json";
        if (lower.endsWith(".webmanifest")) return "application/manifest+json";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".woff2")) return "font/woff2";
        if (lower.endsWith(".woff")) return "font/woff";
        return "application/octet-stream";
    }
}
