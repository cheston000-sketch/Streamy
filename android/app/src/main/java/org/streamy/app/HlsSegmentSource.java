package org.streamy.app;

import android.net.Uri;
import android.util.Log;
import androidx.media3.common.C;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DataSource;
import androidx.media3.datasource.DataSpec;
import androidx.media3.datasource.TransferListener;
import java.io.IOException;
import java.util.List;
import java.util.Map;

@UnstableApi
final class HlsSegmentSource implements DataSource {
    private final DataSource upstream;
    private final byte[] prefix = new byte[64 + 5 * 188];
    private int offset, count;
    private boolean ended;

    HlsSegmentSource(DataSource upstream) { this.upstream = upstream; }

    static int payloadOffset(byte[] data, int length, boolean complete) {
        if (complete && length == 72 && data[0]=='R' && data[1]=='I' && data[2]=='F' && data[3]=='F'
                && data[4]==64 && data[5]==0 && data[6]==0 && data[7]==0
                && data[8]=='W' && data[9]=='E' && data[10]=='B' && data[11]=='P') return 72;
        if (length < 64 + 5 * 188 || data[0] != (byte)0x89 || data[1]!='P'
                || data[2]!='N' || data[3]!='G') return 0;
        for (int i=64; i<64+5*188; i+=188) {
            if (data[i]!=0x47 || (data[i+3] & 0x30)==0) return 0;
        }
        return 64;
    }

    @Override public long open(DataSpec spec) throws IOException {
        offset = count = 0;
        ended = false;
        long size = upstream.open(spec);
        Uri uri = upstream.getUri();
        if (spec.position != 0 || spec.length != C.LENGTH_UNSET || uri == null
                || !("planetaryodyssey.xyz".equalsIgnoreCase(uri.getHost())
                || "embed.movietvapi.stream".equalsIgnoreCase(uri.getHost()))) return size;
        while (count < prefix.length) {
            int n = upstream.read(prefix, count, prefix.length-count);
            if (n == C.RESULT_END_OF_INPUT) { ended = true; break; }
            count += n;
        }
        offset = payloadOffset(prefix, count, ended);
        // A missing five-second chunk cannot be treated as successful EOF:
        // doing so breaks the playback clock and corrupts resume positions.
        if (offset == 72) throw androidx.media3.common.ParserException.createForMalformedContainer(
                "HLS segment contained only a WebP placeholder", null);
        if (offset == 64) Log.d("HlsSegment", "Verified TS packets at offset 64");
        return size == C.LENGTH_UNSET ? size : Math.max(0, size-offset);
    }

    @Override public int read(byte[] buffer, int start, int length) throws IOException {
        if (length == 0) return 0;
        if (offset < count) {
            int n = Math.min(count-offset, length);
            System.arraycopy(prefix, offset, buffer, start, n);
            offset += n;
            return n;
        }
        return ended ? C.RESULT_END_OF_INPUT : upstream.read(buffer, start, length);
    }
    @Override public Uri getUri() { return upstream.getUri(); }
    @Override public Map<String,List<String>> getResponseHeaders() { return upstream.getResponseHeaders(); }
    @Override public void addTransferListener(TransferListener listener) { upstream.addTransferListener(listener); }
    @Override public void close() throws IOException { upstream.close(); }
}
