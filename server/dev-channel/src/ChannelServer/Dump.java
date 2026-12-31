package ChannelServer;

import java.io.*;
import java.text.SimpleDateFormat;
import java.util.Date;

/** Instrumentacao: despeja em logs/protocol.log tudo que entra e sai dos sockets. */
public class Dump {
    private static PrintStream out;
    private static final Object LOCK = new Object();

    private static synchronized void init() {
        if (out == null) {
            try {
                new File("logs").mkdirs();
                out = new PrintStream(new FileOutputStream("logs/protocol.log", true), true);
                out.println("\n===== sessao iniciada " + stamp() + " =====");
            } catch (Exception e) { }
        }
    }

    private static String stamp() {
        return new SimpleDateFormat("HH:mm:ss.SSS").format(new Date());
    }

    public static void line(String s) {
        init();
        synchronized (LOCK) { if (out != null) out.println(stamp() + "  " + s); }
    }

    public static void trace(String tag, Throwable t) {
        init();
        synchronized (LOCK) {
            if (out == null) return;
            out.println(stamp() + "  " + tag + ": " + t);
            StackTraceElement[] st = t.getStackTrace();
            for (int i = 0; i < st.length && i < 12; i++) {
                out.println("        at " + st[i]);
            }
        }
    }

    public static void hex(String tag, byte[] b, int off, int len) {
        init();
        synchronized (LOCK) {
            if (out == null) return;
            out.println(stamp() + "  " + tag + "  (" + len + " bytes)");
            for (int i = 0; i < len; i += 16) {
                StringBuilder h = new StringBuilder();
                StringBuilder a = new StringBuilder();
                for (int j = i; j < i + 16 && j < len; j++) {
                    int v = b[off + j] & 0xFF;
                    h.append(String.format("%02X ", new Object[]{ Integer.valueOf(v) }));
                    a.append((v >= 32 && v < 127) ? (char) v : '.');
                }
                out.println(String.format("        %04X  %-48s %s",
                        new Object[]{ Integer.valueOf(i), h.toString(), a.toString() }));
            }
        }
    }

    public static class In extends FilterInputStream {
        private final String tag;
        public In(InputStream i, String t) { super(i); this.tag = t; }
        public int read() throws IOException {
            int c = in.read();
            if (c >= 0) hex("<< RECV " + tag, new byte[]{ (byte) c }, 0, 1);
            return c;
        }
        public int read(byte[] b, int off, int len) throws IOException {
            int n = in.read(b, off, len);
            if (n > 0) hex("<< RECV " + tag, b, off, n);
            else if (n < 0) line("<< EOF " + tag);
            return n;
        }
    }

    public static class Out extends FilterOutputStream {
        private final String tag;
        public Out(OutputStream o, String t) { super(o); this.tag = t; }
        public void write(int b) throws IOException {
            hex(">> SEND " + tag, new byte[]{ (byte) b }, 0, 1);
            out.write(b);
        }
        public void write(byte[] b, int off, int len) throws IOException {
            hex(">> SEND " + tag, b, off, len);
            out.write(b, off, len);
        }
    }
}
