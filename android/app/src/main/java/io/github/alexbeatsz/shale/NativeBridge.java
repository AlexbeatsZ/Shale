package io.github.alexbeatsz.shale;

import android.app.Activity;
import android.content.ClipboardManager;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.content.res.Resources;
import android.util.Base64;
import android.view.KeyEvent;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebView;
import java.io.OutputStream;
import org.json.JSONObject;

/** A MessagePort is transferred only to the top-level local application origin. */
final class NativeBridge {
    private final MainActivity activity;
    private WebMessagePort port;
    private int penSession;
    private byte[] exportBytes;
    private int exportId;
    NativeBridge(MainActivity activity) { this.activity = activity; }

    void connect(WebView view, String origin) {
        close();
        WebMessagePort[] ports = view.createWebMessageChannel();
        port = ports[0];
        port.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
            @Override public void onMessage(WebMessagePort source, WebMessage message) {
                if (source != port) return;
                int id = 0;
                try {
                    JSONObject request = new JSONObject(message.getData());
                    id = request.getInt("id");
                    String action = request.getString("action");
                    if (action.equals("set-chrome")) {
                        activity.setChrome(request.getJSONObject("input").getBoolean("dark"));
                        reply(source, id, true, null);
                    } else if (action.equals("pen-keys")) {
                        penSession = request.getInt("input");
                        activity.boardActive(penSession != 0);
                        reply(source, id, true, null);
                    } else if (action.equals("board-ink")) {
                        final int requestId = id;
                        activity.boardInk(request.getJSONObject("input"), value -> reply(source, requestId, value, null));
                    } else if (action.equals("pen-settings")) {
                        android.content.SharedPreferences prefs = activity.getPreferences(Context.MODE_PRIVATE);
                        JSONObject settings = request.optJSONObject("input");
                        if (settings != null) {
                            prefs.edit().putString("boardPenKeys", settings.toString()).apply();
                        }
                        reply(source, id, new JSONObject(prefs.getString("boardPenKeys", "{}")), null);
                    } else if (action.equals("theme-colors")) {
                        reply(source, id, systemThemeColors(), null);
                    } else if (action.equals("clipboard-read")) {
                        if (!activity.hasWindowFocus()) throw new Exception("请在应用前台执行粘贴");
                        ClipboardManager clipboard = (ClipboardManager) activity.getSystemService(Context.CLIPBOARD_SERVICE);
                        ClipData clip = clipboard.getPrimaryClip();
                        reply(source, id, clip == null || clip.getItemCount() == 0 ? "" : clip.getItemAt(0).coerceToText(activity).toString(), null);
                    } else if (action.equals("export")) {
                        if (exportBytes != null) throw new Exception("请先完成当前导出");
                        JSONObject input = request.getJSONObject("input");
                        String encoded = input.getString("base64");
                        if (encoded.length() > 32 * 1024 * 1024) throw new Exception("导出文件超过 24 MiB");
                        exportBytes = Base64.decode(encoded, Base64.DEFAULT);
                        exportId = id;
                        Intent picker = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE);
                        String mime = input.optString("mime", "application/octet-stream");
                        picker.setType(mime.isEmpty() ? "application/octet-stream" : mime);
                        picker.putExtra(Intent.EXTRA_TITLE, input.getString("filename").replaceAll("[/\\\\]", "_"));
                        activity.startActivityForResult(picker, 23);
                    } else throw new Exception("不支持的宿主操作");
                } catch (Exception error) {
                    if (id == exportId) exportBytes = null;
                    reply(source, id, null, error.getMessage());
                }
            }
        });
        view.postWebMessage(new WebMessage("shale-host", new WebMessagePort[] { ports[1] }), Uri.parse(origin));
    }

    boolean penKey(KeyEvent event, String key) {
        if (port == null || penSession == 0) return false;
        if (event.isCanceled()) resetPenKeys();
        else if (event.getAction() != KeyEvent.ACTION_DOWN || event.getRepeatCount() == 0) {
            sendPenKey(key, event.getAction() == KeyEvent.ACTION_DOWN, event.getEventTime());
        }
        return true;
    }

    void resetPenKeys() {
        if (port != null && penSession != 0) sendPenKey("reset", false, 0);
    }

    private void sendPenKey(String key, boolean down, long time) {
        try {
            port.postMessage(new WebMessage(new JSONObject().put("penSession", penSession)
                .put("key", key).put("down", down).put("time", time).toString()));
        } catch (Exception ignored) { penSession = 0; }
    }

    /** Android 12+ publishes its wallpaper/style palettes; no wallpaper permission is needed. */
    private JSONObject systemThemeColors() throws Exception {
        JSONObject result = new JSONObject().put("label", "Android 系统动态配色");
        if (Build.VERSION.SDK_INT < 31) return result.put("label", "当前 Android 版本未提供动态配色");
        Resources resources = activity.getResources();
        JSONObject palettes = new JSONObject();
        String[] names = { "accent1", "accent2", "accent3", "neutral1", "neutral2" };
        int[] stops = { 0, 10, 50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000 };
        for (String name : names) {
            JSONObject tones = new JSONObject();
            for (int stop : stops) {
                int resource = resources.getIdentifier("system_" + name + "_" + stop, "color", "android");
                if (resource == 0) return result.put("label", "此设备未公开完整的系统动态色板");
                int color = resources.getColor(resource, activity.getTheme());
                int tone = stop == 10 ? 99 : stop == 50 ? 95 : 100 - stop / 10;
                tones.put(String.valueOf(tone), String.format(java.util.Locale.ROOT, "#%06x", color & 0xffffff));
            }
            palettes.put(name, tones);
        }
        return result.put("seed", palettes.getJSONObject("accent1").getString("50")).put("palettes", palettes);
    }

    void completeExport(int result, Intent data) {
        final byte[] bytes = exportBytes;
        final int id = exportId;
        final WebMessagePort source = port;
        if (bytes == null) return;
        if (result != Activity.RESULT_OK || data == null || data.getData() == null) { exportBytes = null; reply(source, id, false, null); return; }
        final Uri uri = data.getData();
        new Thread(() -> {
            try (OutputStream output = activity.getContentResolver().openOutputStream(uri, "w")) {
                if (output == null) throw new Exception("无法写入所选文件");
                output.write(bytes);
                output.flush();
                activity.runOnUiThread(() -> { exportBytes = null; reply(source, id, true, null); });
            } catch (Exception error) { activity.runOnUiThread(() -> { exportBytes = null; reply(source, id, null, error.getMessage()); }); }
        }, "Shale-Export").start();
    }

    private void reply(WebMessagePort source, int id, Object value, String error) {
        if (source == null || source != port) return;
        try { source.postMessage(new WebMessage(new JSONObject().put("id", id).put("value", value).put("error", error).toString())); }
        catch (Exception ignored) { /* The page may have been destroyed during the picker. */ }
    }

    void close() {
        activity.boardActive(false);
        penSession = 0;
        if (port != null) port.close();
        port = null;
        exportBytes = null;
    }
}
