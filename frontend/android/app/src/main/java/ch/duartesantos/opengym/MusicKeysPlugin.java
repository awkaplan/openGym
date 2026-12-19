package ch.duartesantos.opengym;

import android.content.Context;
import android.media.AudioManager;
import android.os.SystemClock;
import android.view.KeyEvent;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Rack mode's music row (views/FollowAlong.jsx, lib/music-keys.js): play/pause, next and previous
 * for whatever app holds the music, sent the way a headset's buttons are, so Spotify, YouTube
 * Music or a podcast app all answer and nothing needs an account or a permission.
 *
 * active() says whether anything plays on the music stream right now. That includes openGym's own
 * tones for a moment (RestAlert's rest tone, the page's beeps); the page only trusts a run of it
 * (lib/music-keys.js musicStep), so a beep never passes for music.
 *
 * Usage from JS:
 *   registerPlugin('MusicKeys').active()                    // → { music: boolean }
 *   registerPlugin('MusicKeys').press({ key: 'playPause' }) // 'playPause' | 'next' | 'previous'
 */
@CapacitorPlugin(name = "MusicKeys")
public class MusicKeysPlugin extends Plugin {

    /** The media key for a name from the page; -1 for anything else. */
    static int keyCode(String key) {
        if ("playPause".equals(key)) return KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE;
        if ("next".equals(key)) return KeyEvent.KEYCODE_MEDIA_NEXT;
        if ("previous".equals(key)) return KeyEvent.KEYCODE_MEDIA_PREVIOUS;
        return -1;
    }

    private AudioManager audio() {
        return (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
    }

    @PluginMethod
    public void active(PluginCall call) {
        AudioManager am = audio();
        JSObject out = new JSObject();
        out.put("music", am != null && am.isMusicActive());
        call.resolve(out);
    }

    @PluginMethod
    public void press(PluginCall call) {
        int code = keyCode(call.getString("key", ""));
        AudioManager am = audio();
        if (code < 0 || am == null) {
            call.reject("unknown key");
            return;
        }
        // A press is a down and an up, as a headset sends it; the media session that last played
        // (the music app, even paused) takes it.
        long now = SystemClock.uptimeMillis();
        am.dispatchMediaKeyEvent(new KeyEvent(now, now, KeyEvent.ACTION_DOWN, code, 0));
        am.dispatchMediaKeyEvent(new KeyEvent(now, now, KeyEvent.ACTION_UP, code, 0));
        call.resolve();
    }
}
