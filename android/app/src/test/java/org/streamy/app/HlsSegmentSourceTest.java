package org.streamy.app;

import static org.junit.Assert.assertEquals;
import org.junit.Test;

public class HlsSegmentSourceTest {
    @Test public void requiresFivePacketsAndPngPrefix() {
        byte[] data = new byte[1004];
        data[0]=(byte)137; data[1]='P'; data[2]='N'; data[3]='G';
        for (int i=64; i<data.length; i+=188) {
            data[i]=71; data[i+3]=0x10;
        }
        assertEquals(64,HlsSegmentSource.payloadOffset(data,data.length,false));
        assertEquals(0,HlsSegmentSource.payloadOffset(data,300,true));
        data[64+4*188]=0;
        assertEquals(0,HlsSegmentSource.payloadOffset(data,data.length,false));
    }
    @Test public void requiresEntirePlaceholder() {
        byte[] data = new byte[73];
        System.arraycopy("RIFF@\0\0\0WEBP".getBytes(),0,data,0,12);
        assertEquals(72,HlsSegmentSource.payloadOffset(data,72,true));
        assertEquals(0,HlsSegmentSource.payloadOffset(data,72,false));
        assertEquals(0,HlsSegmentSource.payloadOffset(data,73,true));
    }
}
