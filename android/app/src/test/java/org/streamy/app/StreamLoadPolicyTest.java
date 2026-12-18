package org.streamy.app;
import org.junit.Test;
import static org.junit.Assert.assertEquals;
import androidx.media3.common.C;

public class StreamLoadPolicyTest {
    @Test public void rateLimitStopsAndTemporaryErrorsBackOff() {
        assertEquals(C.TIME_UNSET, StreamLoadPolicy.retryDelay(429,1,0));
        assertEquals(1000L, StreamLoadPolicy.retryDelay(503,1,0));
        assertEquals(4000L, StreamLoadPolicy.retryDelay(503,3,0));
        assertEquals(C.TIME_UNSET, StreamLoadPolicy.retryDelay(503,4,0));
        assertEquals(123L, StreamLoadPolicy.retryDelay(0,1,123));
    }
}
