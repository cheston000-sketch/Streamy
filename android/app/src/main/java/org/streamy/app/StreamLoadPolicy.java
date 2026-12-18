package org.streamy.app;

import androidx.media3.common.C;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.HttpDataSource;
import androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy;

@UnstableApi
final class StreamLoadPolicy extends DefaultLoadErrorHandlingPolicy {
    static int status(Throwable error) {
        for (Throwable cause = error; cause != null; cause = cause.getCause()) {
            if (cause instanceof HttpDataSource.InvalidResponseCodeException)
                return ((HttpDataSource.InvalidResponseCodeException) cause).responseCode;
        }
        return 0;
    }

    static long retryDelay(int status, int attempt, long defaultDelay) {
        if (status == 429 || status == 401 || status == 403 || status == 410) return C.TIME_UNSET;
        if (status == 502 || status == 503 || status == 504) {
            return attempt <= 3 ? 1000L << (attempt - 1) : C.TIME_UNSET;
        }
        return defaultDelay;
    }

    @Override public long getRetryDelayMsFor(LoadErrorInfo info) {
        return retryDelay(status(info.exception), info.errorCount, super.getRetryDelayMsFor(info));
    }
}
