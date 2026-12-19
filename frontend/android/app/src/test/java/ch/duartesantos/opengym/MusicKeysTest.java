package ch.duartesantos.opengym;

import static org.junit.Assert.assertEquals;

import android.view.KeyEvent;
import org.junit.Test;

public class MusicKeysTest {
    @Test
    public void namesFromThePageAreTheHeadsetKeys() {
        assertEquals(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, MusicKeysPlugin.keyCode("playPause"));
        assertEquals(KeyEvent.KEYCODE_MEDIA_NEXT, MusicKeysPlugin.keyCode("next"));
        assertEquals(KeyEvent.KEYCODE_MEDIA_PREVIOUS, MusicKeysPlugin.keyCode("previous"));
    }

    @Test
    public void anythingElseIsNoKey() {
        assertEquals(-1, MusicKeysPlugin.keyCode(""));
        assertEquals(-1, MusicKeysPlugin.keyCode(null));
        assertEquals(-1, MusicKeysPlugin.keyCode("stop"));
    }
}
