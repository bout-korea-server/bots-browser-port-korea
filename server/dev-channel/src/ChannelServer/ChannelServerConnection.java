/*
 * RelayServerConnection.java
 */
package ChannelServer;

import java.io.*;
import java.net.*;
import java.sql.*;

/**
 * RelayServerConnection reads policy requests from a client's socket and writes the server policy.
 */
public class ChannelServerConnection extends Thread
{

    protected Socket socket;
    protected BufferedReader socketIn;
    protected PrintWriter socketOut;
    /**
     * Cifra do cliente Ohka no canal: XOR com chave de 14 bytes, keystream CONTINUO
     * ao longo da conexao (a posicao avanca pelo tamanho do payload de cada pacote).
     * Descoberto comparando a regiao de padding zerado de varios pacotes.
     * O pacote 0x4003 fica FORA do stream (nao avanca a posicao).
     */
    /** Serializa escritas entre a thread da conexao e a thread do heartbeat. */
    protected final Object writeLock = new Object();

    /**
     * Mapa socketOut -> writeLock. O fim de fase e enviado por uma thread agendada
     * (fora do loop de dispatch), e sem pegar ESTE lock o heartbeat de 3s poderia se
     * intercalar no meio dos 305 bytes do 1F2F e corromper o stream.
     */
    public static final java.util.Map WRITE_LOCKS =
        java.util.Collections.synchronizedMap(new java.util.HashMap());

    // ==================== LOJA/INVENTARIO: envio cadenciado ====================
    // O servidor real responde compra/equipar em RAJADAS espacadas (~500-800 ms).
    // Mandar tudo num flush unico suprime as janelas do cliente (mesma classe de
    // bug que escondia a tela de resultado). Pool PROPRIO da loja: nunca usar o
    // FIM_SCHED do fim de fase, para uma rajada num socket lento nao atrasar
    // timers de partida.
    private static final java.util.concurrent.ScheduledExecutorService SHOP_SCHED =
        java.util.concurrent.Executors.newScheduledThreadPool(2,
            new java.util.concurrent.ThreadFactory() {
                public Thread newThread(Runnable r) {
                    Thread t = new Thread(r, "loja");
                    t.setDaemon(true);
                    return t;
                }
            });

    /** ACK/keepalive de 0 bytes que o real intercala nas rajadas. */
    /** Maior id de mapa aceito no 0x652B. Serve so para barrar lixo de parse (ex: 12544),
     *  que fazia o cliente tentar carregar um mapa inexistente e fechar.
     *  O cliente tem 88 dungeons em script/dungeon/dungeon.bin (registros de 260 bytes). */
    private static final int MAX_MAPA = 99;


    /** Offset, dentro de REAL_3927, do campo que acompanha o mapa (F32E payload+4). */
    private static final int OFF_3927_CAMPOA = 85;

    private static final byte[] K0000 = { 0x00, 0x00, 0x00, 0x00 };

    /** 4003 que o real manda ao abrir loja / equipar (payload 13, capturado). */
    private static final byte[] PKT_4003 = { (byte)0x40,(byte)0x03,(byte)0x0D,(byte)0x00,
        (byte)0x01,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,
        (byte)0x20,(byte)0x03,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00 };

    /** 372F real da loja: payload 22 = [01 00] + 20 zeros. SEM saldo -- o saldo
     *  vive no u32 FINAL do EA2E/EB2E. */
    private static final byte[] PKT_372F = { (byte)0x37,(byte)0x2F,(byte)0x16,(byte)0x00,
        (byte)0x01,(byte)0x00, 0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0 };

    private static void leILoja(byte[] b, int off, int val, int n) {
        for (int k = 0; k < n; k++) b[off+k] = (byte)((val >> (8*k)) & 0xFF);
    }

    /** 402E-13: atualizacao de UM slot. [01 00][01][slot 0-based][itemid u32][qty u32][flag]. */
    private static byte[] build402E13(int slot, int itemid, int qty, int flag) {
        byte[] b = new byte[17];
        b[0]=(byte)0x40; b[1]=(byte)0x2E; b[2]=(byte)0x0D; b[3]=(byte)0x00;
        b[4]=(byte)0x01; b[5]=(byte)0x00; b[6]=(byte)0x01; b[7]=(byte)slot;
        leILoja(b, 8, itemid, 4);
        leILoja(b, 12, qty, 4);
        b[16]=(byte)flag;
        return b;
    }

    /** 402E-138: inventario completo do NOSSO banco. [00 00][0F][15 x [id u32][qty u32][flag]].
     *  Slot vazio = 9x 0x00 (nunca FF). Substitui o REAL_402E antigo (inventario do
     *  jogador da captura = itens fantasma em todo login). */
    private byte[] build402E138() {
        byte[] b = new byte[142];
        b[0]=(byte)0x40; b[1]=(byte)0x2E; b[2]=(byte)0x8A; b[3]=(byte)0x00;
        b[4]=(byte)0x00; b[5]=(byte)0x00; b[6]=(byte)0x0F;
        for (int i = 0; i < 10; i++)
            leILoja(b, 7 + i*9, bot.getInvent(i), 4);   // qty/flag ficam 0
        return b;
    }

    /** Bytes de fio de um Packet (header calculado + corpo). */
    private static byte[] packetBytes(Packet p) {
        try { return (p.getHeader() + p.getPacket()).getBytes("ISO8859-1"); }
        catch (Exception e) { return new byte[0]; }
    }

    private static byte[] concatLoja(byte[][] parts) {
        int n = 0;
        for (int i = 0; i < parts.length; i++) n += parts[i].length;
        byte[] out = new byte[n];
        int o = 0;
        for (int i = 0; i < parts.length; i++) {
            System.arraycopy(parts[i], 0, out, o, parts[i].length);
            o += parts[i].length;
        }
        return out;
    }

    /** Agenda o envio de uma rajada, sob o writeLock e so se a conexao ainda vive. */
    private void agendaLoja(final byte[] raw, int delayMs) {
        SHOP_SCHED.schedule(new Runnable() { public void run() {
            try {
                if (socket == null || socket.isClosed()) return;
                synchronized (writeLock) { rawOut.write(raw); rawOut.flush(); }
            } catch (Throwable t) { Dump.trace("loja-rajada", t); }
        }}, delayMs, java.util.concurrent.TimeUnit.MILLISECONDS);
    }

    protected volatile boolean hbRunning = false;
    protected int lobbyPage = 0, lobbyMode = 0;
    // Pacotes capturados do servidor real (teste: qual habilita o input do lobby)
    static final byte[] REAL_402E = { (byte)0x40,(byte)0x2E,(byte)0x8A,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x0F,(byte)0xA0,(byte)0xEF,(byte)0x4C,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0xA3,(byte)0xEF,(byte)0x4C,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0xA1,(byte)0xEF,(byte)0x4C,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0xE7,(byte)0x8D,(byte)0x5B,(byte)0x00,(byte)0x18,(byte)0x01,(byte)0x00,(byte)0x00,(byte)0x02,(byte)0xE9,(byte)0x8D,(byte)0x5B,(byte)0x00,(byte)0x0F,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x02,(byte)0x6D,(byte)0x41,(byte)0x2E,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0xF7,(byte)0x19,(byte)0x2E,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00 };
    static final byte[] REAL_F22E = { (byte)0xF2,(byte)0x2E,(byte)0x51,(byte)0x00,(byte)0x01,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00 };  // VAZIO (sem usuarios falsos)
    static final byte[] REAL_BUYREPLY = { (byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x40,(byte)0x2E,(byte)0x0D,(byte)0x00,(byte)0x01,(byte)0x00,(byte)0x01,(byte)0x01,(byte)0x04,(byte)0x9E,(byte)0x12,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x40,(byte)0x2E,(byte)0x0D,(byte)0x00,(byte)0x01,(byte)0x00,(byte)0x01,(byte)0x01,(byte)0x04,(byte)0x9E,(byte)0x12,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0xEA,(byte)0x2E,(byte)0x61,(byte)0x00,(byte)0x01,(byte)0x00,(byte)0x01,(byte)0xA0,(byte)0xEF,(byte)0x4C,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x04,(byte)0x9E,(byte)0x12,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0xA3,(byte)0xEF,(byte)0x4C,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0xA1,(byte)0xEF,(byte)0x4C,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0xE7,(byte)0x8D,(byte)0x5B,(byte)0x00,(byte)0x18,(byte)0x01,(byte)0x00,(byte)0x00,(byte)0x02,(byte)0x66,(byte)0x05,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x40,(byte)0x2E,(byte)0x0D,(byte)0x00,(byte)0x01,(byte)0x00,(byte)0x01,(byte)0x01,(byte)0x04,(byte)0x9E,(byte)0x12,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x37,(byte)0x2F,(byte)0x16,(byte)0x00,(byte)0x01,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0xEB,(byte)0x2E,(byte)0x61,(byte)0x00,(byte)0x01,(byte)0x00,(byte)0x01,(byte)0xA0,(byte)0xEF,(byte)0x4C,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x04,(byte)0x9E,(byte)0x12,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0xA3,(byte)0xEF,(byte)0x4C,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0xA1,(byte)0xEF,(byte)0x4C,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0xE7,(byte)0x8D,(byte)0x5B,(byte)0x00,(byte)0x18,(byte)0x01,(byte)0x00,(byte)0x00,(byte)0x02,(byte)0x66,(byte)0x05,(byte)0x00,(byte)0x00 };
    static final byte[] REAL_EE2E = { (byte)0xEE,(byte)0x2E,(byte)0x08,(byte)0x00,(byte)0x01,(byte)0x00,(byte)0x5C,(byte)0x02,(byte)0xAA,(byte)0x00,(byte)0xC7,(byte)0xC2,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x40,(byte)0x1F,(byte)0x2B,(byte)0x00,(byte)0x00,(byte)0x29,(byte)0x31,(byte)0x32,(byte)0x24,(byte)0x00,(byte)0x01,(byte)0x02,(byte)0x03,(byte)0x04,(byte)0x05,(byte)0x06,(byte)0x07,(byte)0x08,(byte)0x09,(byte)0x0A,(byte)0x0B,(byte)0x0C,(byte)0x0D,(byte)0x0E,(byte)0x0F,(byte)0x10,(byte)0x11,(byte)0x12,(byte)0x13,(byte)0x14,(byte)0x15,(byte)0x16,(byte)0x17,(byte)0x18,(byte)0x19,(byte)0x1A,(byte)0x1B,(byte)0x1C,(byte)0x1D,(byte)0x1E,(byte)0x1F,(byte)0x20,(byte)0x21,(byte)0x22,(byte)0x23,(byte)0x30,(byte)0x39,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x20,(byte)0x2F,(byte)0x0A,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x01,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x20,(byte)0x2F,(byte)0x0A,(byte)0x00,(byte)0x01,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x20,(byte)0x2F,(byte)0x0A,(byte)0x00,(byte)0x02,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x20,(byte)0x2F,(byte)0x0A,(byte)0x00,(byte)0x03,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x20,(byte)0x2F,(byte)0x0A,(byte)0x00,(byte)0x04,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x20,(byte)0x2F,(byte)0x0A,(byte)0x00,(byte)0x05,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x20,(byte)0x2F,(byte)0x0A,(byte)0x00,(byte)0x06,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x20,(byte)0x2F,(byte)0x0A,(byte)0x00,(byte)0x07,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x40,(byte)0x04,(byte)0x1A,(byte)0x00,(byte)0x01,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0xFF,(byte)0xFF,(byte)0xFF,(byte)0xFF,(byte)0xFF,(byte)0xFF,(byte)0xFF,(byte)0xFF,(byte)0xFF,(byte)0xFF,(byte)0xFF,(byte)0xFF,(byte)0xFF,(byte)0xFF,(byte)0x00,(byte)0xFF,(byte)0xFF,(byte)0xFF,(byte)0xFF,(byte)0xFF,(byte)0xFF,(byte)0xFF,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x1A,(byte)0x27,(byte)0x5E,(byte)0x00,(byte)0x01,(byte)0x00,(byte)0x57,(byte)0x00,(byte)0x01,(byte)0x00,(byte)0x59,(byte)0x6F,(byte)0x75,(byte)0x20,(byte)0x63,(byte)0x61,(byte)0x6E,(byte)0x20,(byte)0x74,(byte)0x79,(byte)0x70,(byte)0x65,(byte)0x20,(byte)0x40,(byte)0x65,(byte)0x61,(byte)0x73,(byte)0x79,(byte)0x6D,(byte)0x6F,(byte)0x64,(byte)0x65,(byte)0x20,(byte)0x6F,(byte)0x72,(byte)0x20,(byte)0x40,(byte)0x65,(byte)0x7A,(byte)0x20,(byte)0x74,(byte)0x6F,(byte)0x20,(byte)0x74,(byte)0x6F,(byte)0x67,(byte)0x67,(byte)0x6C,(byte)0x65,(byte)0x20,(byte)0x65,(byte)0x61,(byte)0x73,(byte)0x79,(byte)0x6D,(byte)0x6F,(byte)0x64,(byte)0x65,(byte)0x21,(byte)0x20,(byte)0x49,(byte)0x74,(byte)0x20,(byte)0x63,(byte)0x61,(byte)0x6E,(byte)0x20,(byte)0x6F,(byte)0x6E,(byte)0x6C,(byte)0x79,(byte)0x20,(byte)0x62,(byte)0x65,(byte)0x20,(byte)0x70,(byte)0x6C,(byte)0x61,(byte)0x79,(byte)0x65,(byte)0x64,(byte)0x20,(byte)0x69,(byte)0x6E,(byte)0x20,(byte)0x73,(byte)0x65,(byte)0x63,(byte)0x74,(byte)0x6F,(byte)0x72,(byte)0x20,(byte)0x6D,(byte)0x6F,(byte)0x64,(byte)0x65,(byte)0x2E,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x1A,(byte)0x27,(byte)0x84,(byte)0x00,(byte)0x01,(byte)0x00,(byte)0x7D,(byte)0x00,(byte)0x01,(byte)0x00,(byte)0x44,(byte)0x65,(byte)0x6C,(byte)0x76,(byte)0x65,(byte)0x73,(byte)0x20,(byte)0x68,(byte)0x61,(byte)0x76,(byte)0x65,(byte)0x20,(byte)0x62,(byte)0x65,(byte)0x65,(byte)0x6E,(byte)0x20,(byte)0x72,(byte)0x65,(byte)0x6C,(byte)0x65,(byte)0x61,(byte)0x73,(byte)0x65,(byte)0x64,(byte)0x21,(byte)0x20,(byte)0x54,(byte)0x68,(byte)0x65,(byte)0x79,(byte)0x27,(byte)0x72,(byte)0x65,(byte)0x20,(byte)0x61,(byte)0x76,(byte)0x61,(byte)0x69,(byte)0x6C,(byte)0x61,(byte)0x62,(byte)0x6C,(byte)0x65,(byte)0x20,(byte)0x66,(byte)0x6F,(byte)0x72,(byte)0x20,(byte)0x61,(byte)0x6C,(byte)0x6C,(byte)0x20,(byte)0x6C,(byte)0x65,(byte)0x76,(byte)0x65,(byte)0x6C,(byte)0x73,(byte)0x20,(byte)0x61,(byte)0x6E,(byte)0x64,(byte)0x20,(byte)0x61,(byte)0x72,(byte)0x65,(byte)0x20,(byte)0x61,(byte)0x76,(byte)0x61,(byte)0x69,(byte)0x6C,(byte)0x61,(byte)0x62,(byte)0x6C,(byte)0x65,(byte)0x20,(byte)0x6F,(byte)0x6E,(byte)0x20,(byte)0x74,(byte)0x68,(byte)0x65,(byte)0x20,(byte)0x64,(byte)0x72,(byte)0x6F,(byte)0x70,(byte)0x20,(byte)0x64,(byte)0x6F,(byte)0x77,(byte)0x6E,(byte)0x20,(byte)0x6C,(byte)0x69,(byte)0x73,(byte)0x74,(byte)0x20,(byte)0x61,(byte)0x74,(byte)0x20,(byte)0x74,(byte)0x68,(byte)0x65,(byte)0x20,(byte)0x74,(byte)0x6F,(byte)0x70,(byte)0x20,(byte)0x6F,(byte)0x66,(byte)0x20,(byte)0x74,(byte)0x68,(byte)0x65,(byte)0x20,(byte)0x73,(byte)0x63,(byte)0x72,(byte)0x65,(byte)0x65,(byte)0x6E,(byte)0x21,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x40,(byte)0x22,(byte)0x03,(byte)0x00,(byte)0x00,(byte)0x01,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x40,(byte)0x1F,(byte)0x2B,(byte)0x00,(byte)0x00,(byte)0x29,(byte)0x31,(byte)0x32,(byte)0x24,(byte)0x00,(byte)0x01,(byte)0x02,(byte)0x03,(byte)0x04,(byte)0x05,(byte)0x06,(byte)0x07,(byte)0x08,(byte)0x09,(byte)0x0A,(byte)0x0B,(byte)0x0C,(byte)0x0D,(byte)0x0E,(byte)0x0F,(byte)0x10,(byte)0x11,(byte)0x12,(byte)0x13,(byte)0x14,(byte)0x15,(byte)0x16,(byte)0x17,(byte)0x18,(byte)0x19,(byte)0x1A,(byte)0x1B,(byte)0x1C,(byte)0x1D,(byte)0x1E,(byte)0x1F,(byte)0x20,(byte)0x21,(byte)0x22,(byte)0x23,(byte)0x30,(byte)0x39,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x4A,(byte)0x2F,(byte)0x04,(byte)0x00,(byte)0x01,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x1A,(byte)0x27,(byte)0x34,(byte)0x00,(byte)0x01,(byte)0x00,(byte)0x2D,(byte)0x00,(byte)0x02,(byte)0x00,(byte)0x43,(byte)0x68,(byte)0x6F,(byte)0x6F,(byte)0x73,(byte)0x65,(byte)0x73,(byte)0x20,(byte)0x61,(byte)0x20,(byte)0x72,(byte)0x61,(byte)0x6E,(byte)0x64,(byte)0x6F,(byte)0x6D,(byte)0x20,(byte)0x6D,(byte)0x61,(byte)0x70,(byte)0x20,(byte)0x62,(byte)0x61,(byte)0x73,(byte)0x65,(byte)0x64,(byte)0x20,(byte)0x6F,(byte)0x6E,(byte)0x20,(byte)0x79,(byte)0x6F,(byte)0x75,(byte)0x72,(byte)0x20,(byte)0x73,(byte)0x65,(byte)0x6C,(byte)0x65,(byte)0x63,(byte)0x74,(byte)0x69,(byte)0x6F,(byte)0x6E,(byte)0x2E,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x40,(byte)0x22,(byte)0x03,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x01 };
    static final byte[] REAL_4A2F = { (byte)0x4A,(byte)0x2F,(byte)0x04,(byte)0x00,(byte)0x01,(byte)0x00,(byte)0x03,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x1A,(byte)0x27,(byte)0x57,(byte)0x00,(byte)0x01,(byte)0x00,(byte)0x50,(byte)0x00,(byte)0x02,(byte)0x00,(byte)0x5B,(byte)0x31,(byte)0x5D,(byte)0x54,(byte)0x72,(byte)0x61,(byte)0x69,(byte)0x6E,(byte)0x69,(byte)0x6E,(byte)0x67,(byte)0x20,(byte)0x43,(byte)0x61,(byte)0x6D,(byte)0x70,(byte)0x20,(byte)0x2D,(byte)0x20,(byte)0x45,(byte)0x6E,(byte)0x72,(byte)0x6F,(byte)0x6C,(byte)0x6C,(byte)0x20,(byte)0x69,(byte)0x6E,(byte)0x20,(byte)0x74,(byte)0x68,(byte)0x65,(byte)0x20,(byte)0x54,(byte)0x72,(byte)0x61,(byte)0x69,(byte)0x6E,(byte)0x69,(byte)0x6E,(byte)0x67,(byte)0x20,(byte)0x43,(byte)0x61,(byte)0x6D,(byte)0x70,(byte)0x20,(byte)0x74,(byte)0x6F,(byte)0x20,(byte)0x6C,(byte)0x65,(byte)0x61,(byte)0x72,(byte)0x6E,(byte)0x20,(byte)0x68,(byte)0x6F,(byte)0x77,(byte)0x20,(byte)0x74,(byte)0x6F,(byte)0x20,(byte)0x63,(byte)0x6F,(byte)0x6E,(byte)0x74,(byte)0x72,(byte)0x6F,(byte)0x6C,(byte)0x20,(byte)0x79,(byte)0x6F,(byte)0x75,(byte)0x72,(byte)0x20,(byte)0x42,(byte)0x4F,(byte)0x54,(byte)0x2E,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x1A,(byte)0x27,(byte)0x1D,(byte)0x00,(byte)0x01,(byte)0x00,(byte)0x16,(byte)0x00,(byte)0x02,(byte)0x00,(byte)0x53,(byte)0x65,(byte)0x63,(byte)0x74,(byte)0x6F,(byte)0x72,(byte)0x20,(byte)0x6F,(byte)0x77,(byte)0x6E,(byte)0x65,(byte)0x64,(byte)0x20,(byte)0x62,(byte)0x79,(byte)0x20,(byte)0x4A,(byte)0x4F,(byte)0x4B,(byte)0x45,(byte)0x52,(byte)0x53,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x1A,(byte)0x27,(byte)0x6C,(byte)0x00,(byte)0x01,(byte)0x00,(byte)0x65,(byte)0x00,(byte)0x02,(byte)0x00,(byte)0x4C,(byte)0x65,(byte)0x61,(byte)0x64,(byte)0x69,(byte)0x6E,(byte)0x67,(byte)0x20,(byte)0x47,(byte)0x75,(byte)0x69,(byte)0x6C,(byte)0x64,(byte)0x20,(byte)0x5B,(byte)0x41,(byte)0x78,(byte)0x69,(byte)0x6F,(byte)0x6D,(byte)0x3A,(byte)0x20,(byte)0x31,(byte)0x30,(byte)0x38,(byte)0x33,(byte)0x20,(byte)0x4F,(byte)0x63,(byte)0x63,(byte)0x75,(byte)0x70,(byte)0x61,(byte)0x74,(byte)0x69,(byte)0x6F,(byte)0x6E,(byte)0x20,(byte)0x50,(byte)0x6F,(byte)0x69,(byte)0x6E,(byte)0x74,(byte)0x73,(byte)0x5D,(byte)0x2E,(byte)0x20,(byte)0x54,(byte)0x79,(byte)0x70,(byte)0x65,(byte)0x20,(byte)0x40,(byte)0x67,(byte)0x75,(byte)0x69,(byte)0x6C,(byte)0x64,(byte)0x6F,(byte)0x63,(byte)0x70,(byte)0x20,(byte)0x6F,(byte)0x72,(byte)0x20,(byte)0x40,(byte)0x67,(byte)0x6F,(byte)0x20,(byte)0x66,(byte)0x6F,(byte)0x72,(byte)0x20,(byte)0x63,(byte)0x75,(byte)0x72,(byte)0x72,(byte)0x65,(byte)0x6E,(byte)0x74,(byte)0x20,(byte)0x4F,(byte)0x63,(byte)0x63,(byte)0x75,(byte)0x70,(byte)0x61,(byte)0x74,(byte)0x69,(byte)0x6F,(byte)0x6E,(byte)0x20,(byte)0x72,(byte)0x61,(byte)0x6E,(byte)0x6B,(byte)0x69,(byte)0x6E,(byte)0x67,(byte)0x73,(byte)0x2E,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x40,(byte)0x22,(byte)0x03,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x01 };
    static final byte[] REAL_3927 = { (byte)0x39,(byte)0x27,(byte)0x10,(byte)0x00,(byte)0xFF,(byte)0xFF,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x67,(byte)0x66,(byte)0x03,(byte)0x00,(byte)0x74,(byte)0x68,(byte)0x03,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x67,(byte)0x66,(byte)0x22,(byte)0x00,(byte)0x73,(byte)0x68,(byte)0x6C,(byte)0x02,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0xF3,(byte)0x2E,(byte)0x0E,(byte)0x00,(byte)0x01,(byte)0x00,(byte)0x5B,(byte)0x02,(byte)0x00,(byte)0x00,(byte)0x03,(byte)0x00,(byte)0x01,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x03,(byte)0x01,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x40,(byte)0x05,(byte)0x14,(byte)0x00,(byte)0x64,(byte)0x00,(byte)0x64,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x05,(byte)0x00,(byte)0x01,(byte)0x02,(byte)0x03,(byte)0x04,(byte)0xFF,(byte)0xFF,(byte)0xFF,(byte)0xFF,(byte)0xFF,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x40,(byte)0x0A,(byte)0x02,(byte)0x00,(byte)0x00,(byte)0x00 };
    static final byte[] REAL_0C2F = { (byte)0x0C,(byte)0x2F,(byte)0x09,(byte)0x01,(byte)0x01,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00 };  // VAZIO (sem amigos falsos)
    protected Thread hbThread;

    protected static final byte[] XORKEY = {
        (byte) 0xCA, (byte) 0xFF, (byte) 0x73, (byte) 0x0C, (byte) 0x4E, (byte) 0x73, (byte) 0xE1,
        (byte) 0x99, (byte) 0x2F, (byte) 0xAF, (byte) 0x7F, (byte) 0x86, (byte) 0xB9, (byte) 0xC4
    };
    protected long streamPos = 0;

    protected java.io.InputStream rawIn;
    protected java.io.OutputStream rawOut;
    protected ChannelServer server;
    protected Lobby lobby;
    protected String account;
    protected int bottype;
    protected String ip;
    protected String charname = "";
    protected MiscFunctions func = new MiscFunctions();
    protected boolean firstlog = true;
    static NativeRoomPeers roomPeers;
    private int clientNumber;
    protected BotClass bot;
    protected ItemClass item;
    protected Shop shop;
    protected SQLDatabase sql;

    /**
     * Creates a new instance of RelayServerConnection.
     */
    public ChannelServerConnection(Socket socket, ChannelServer server, Lobby _lobby, SQLDatabase _sql)
    {
        this.socket = socket;
        this.server = server;
        this.sql = _sql;
        item = new ItemClass(sql);
        this.ip = Main.getip(socket);
        this.lobby = _lobby;
        debug("" + socket.getLocalSocketAddress());
    }

    public void checkAccount()
    {
        try
        {
            // ORDER BY lastlogin DESC: se duas contas ficarem com o mesmo current_ip
            // (ex: localhost, ou limpeza incompleta de uma sessao anterior), quem
            // logou por ultimo e quem esta realmente conectando agora.
            ResultSet rs = Main.sql.doquery("SELECT username FROM bout_users WHERE current_ip='" + Main.getip(socket) + "' ORDER BY lastlogin DESC LIMIT 1");
            if (rs.next())
            {
                this.account = rs.getString("username");
            }
            if (this.account != null && isbanned(this.account) == 0)
            {
                //Main.sql.doupdate("UPDATE bout_users SET current_ip='' WHERE username='"+this.account+"'");
            }
            else
            {
                account = "a";
            }
        } catch (Exception e)
        {
            debug("Error :" + e);
        }
    }

    /**
     * Roots a debug message to the main application.
     */
    protected void debug(String msg)
    {
        Main.debug("SQLServerConnection (" + this.socket.getRemoteSocketAddress() + ")", msg);
    }

    public SocketAddress getRemoteAddress()
    {
        return this.socket.getRemoteSocketAddress();
    }

    protected int isbanned(String account)
    {
        try
        {

            ResultSet rs = Main.sql.doquery("SELECT banned FROM bout_users WHERE username='" + account + "' LIMIT 1");
            if (rs.next())
            {
                return rs.getInt("banned");
            }
        } catch (Exception e)
        {
        }
        return 0;
    }

    protected String removeheader(String packet)
    {
        return packet.substring(4);
    }

    protected String removenullbyte(String thestring)
    {
        byte[] stringbyte = thestring.getBytes();
        int a = 0;
        while (stringbyte[a] != 0x00)
        {
            a++;
        }
        return thestring.substring(0, a);
    }

    /** NAO USADO. O protocolo do Ohka e texto claro; o "padrao repetido" nos pacotes
     *  0xF82A/0xF92A e lixo de memoria nao inicializada no buffer do cliente,
     *  e o servidor ignora esses payloads. Mantido so como registro da investigacao. */
    protected String decifra(String packet) {
        try {
            byte[] b = packet.getBytes("ISO8859-1");
            if (b.length <= 4) return packet;
            int cmd = ((b[0] & 0xFF) << 8) | (b[1] & 0xFF);
            if (cmd == 0x4003) return packet;   // fora do stream
            int n = b.length - 4;
            for (int i = 0; i < n; i++) {
                b[4 + i] ^= XORKEY[(int) ((streamPos + i) % XORKEY.length)];
            }
            streamPos += n;
            String claro = new String(b, "ISO8859-1");
            Dump.hex("== DECIFRADO cmd=0x" + Integer.toHexString(cmd)
                    + " (streamPos agora " + streamPos + ")", b, 4, n);
            return claro;
        } catch (Exception e) {
            Dump.trace("erro ao decifrar", e);
            return packet;
        }
    }

    /**
     * O servidor real do Ohka manda 01 00 01 00 CC a cada ~3s e o cliente
     * responde 02 00 01 00 CC. Sem esse batimento o cliente trata a conexao
     * como morta e desabilita o input do lobby (a tela continua renderizando).
     * O emulador tinha as constantes SERVER_CLIENT_CHECK mas nunca as enviava.
     */
    protected void startHeartbeat() {
        hbRunning = true;
        hbThread = new Thread(new Runnable() {
            public void run() {
                byte[] hb = { (byte)0x01, (byte)0x00, (byte)0x01, (byte)0x00, (byte)0xCC };
                try { Thread.sleep(3000); } catch (Exception e) {}
                while (hbRunning) {
                    try {
                        synchronized (writeLock) {
                            rawOut.write(hb);
                            rawOut.flush();
                        }
                    } catch (Exception e) { break; }
                    try { Thread.sleep(3000); } catch (Exception e) { break; }
                }
            }
        });
        hbThread.setDaemon(true);
        hbThread.start();
        Dump.line("heartbeat iniciado (01 00 01 00 CC a cada 3s)");
    }

    protected void stopHeartbeat() {
        hbRunning = false;
        if (hbThread != null) hbThread.interrupt();
    }

    protected void prasecmd(int cmd, String packet)
    {
        try
        {
            Dump.line("CMD 0x" + Integer.toHexString(cmd) + "  (payload " + (packet.length()-4) + " bytes)");
            Packet pack = new Packet();
            String[] packanwser = new String[2];
            switch (cmd)
            {
                // ------------------------------------------------------------------
                // 0x472B = GAME_REQUEST_VIRTUAL_IP  (nome extraido do ohka.dat)
                // Cliente manda [ip:4][porta:2] para registro P2P. No protocolo de 2009
                // isso ia por UDP na 11011 (RoomUDPServer); o Ohka moveu para TCP aqui.
                // Resposta 0x4C2E: id encontrado a +46 bytes do sitio da string no binario.
                // ------------------------------------------------------------------
                case 0x472B:
                {
                    pack.setPacket(packet);
                    pack.removeHeader();
                    int o1 = pack.getInt(1), o2 = pack.getInt(1), o3 = pack.getInt(1), o4 = pack.getInt(1);
                    int porta = pack.getInt(2);
                    String pip = o1 + "." + o2 + "." + o3 + "." + o4;
                    Dump.line("VIRTUAL_IP: cliente informou " + pip + ":" + porta);
                    sql.doupdate("DELETE FROM `rooms` WHERE `ip`='" + pip + "'");
                    sql.doupdate("INSERT INTO `rooms` (`ip`,`port`) VALUES ('" + pip + "'," + porta + ")");
                    pack.clean();
                    // O servidor real NAO responde ao VIRTUAL_IP (0 bytes). So registra.
                    break;
                }

                // Consultas de lobby sem handler no emulador de 2009.
                // Formato [client_num:2][charname:15]. Por ora so registram, para
                // isolar qual delas o cliente realmente espera resposta.
                case 0x082B:
                case 0x612B:
                case 0x2C2B:
                case 0x262B:
                {
                    pack.setPacket(packet);
                    pack.removeHeader();
                    int cnum = pack.getInt(2);
                    String quem = pack.getString(0, 15, false);
                    Dump.line("consulta de lobby 0x" + Integer.toHexString(cmd)
                            + "  client_num=" + cnum + "  nome='" + quem + "'  (sem resposta)");
                    pack.clean();
                    break;
                }

                case 0xF82A:
                    debug("parse f8");
                    clientNumber = roomPeers == null ? 1 : roomPeers.add(this, socket.getInetAddress());
                    byte[] spacketb =
                    {
                        (byte) clientNumber, (byte) (clientNumber >>> 8), 0x01, 0x00
                    };
                    socketOut.write(new String(ChannelServer.CLIENT_NUMBER_HEADER));
                    socketOut.flush();
                    debug("send cnumberhead");
                    socketOut.write(new String(spacketb));
                    socketOut.flush();
                    debug("send cnumberpacket");
                    break;

                case 0xF92A:
                    debug("parse f9");
                    pack.addHeader((byte) 0x28, (byte) 0x27);
                    pack.addInt(1, 2, false);
                    send(pack);
                    pack.clean();
                    if (bot.checkbot())
                    {
                        bot.loadchar();
                        charname = bot.getName();
                        bottype = bot.getBot();
                        // 402E-138 montado do NOSSO banco. O REAL_402E antigo era o
                        // inventario do jogador da captura -> itens fantasma no login.
                        try { this.rawOut.write(build402E138()); this.rawOut.flush(); } catch (Exception ee) {}
                        socketOut.write(new String(ChannelServer.CHARACTER_INFORMATION_HEADER) + bot.getpacketcinfo());
                        socketOut.flush();
                        byte[] bytearr =
                        {
                            (byte) 0x4E, (byte) 0x95, (byte) 0xDD, (byte) 0x29, (byte) 0xCE,
                            (byte) 0x3A, (byte) 0x55, (byte) 0xDB, (byte) 0x20, (byte) 0xB6, (byte) 0xAD,
                            (byte) 0x97, (byte) 0xA6, (byte) 0x5C, (byte) 0xC0, (byte) 0x1C
                        };
                        pack.addHeader((byte) 0x53, (byte) 0x2F);
                        pack.addByteArray(bytearr);
                        send(pack);
                        pack.clean();
                        pack.addHeader((byte) 0x27, (byte) 0x27);
                        pack.addInt(1, 2, false);
                        pack.addString(charname);
                        pack.addByte((byte) 0x00);
                        pack.addByte4((byte) 0xCC, (byte) 0xCC, (byte) 0x01, (byte) 0x01);
                        send(pack);
                        pack.clean();
                        pack.addHeader((byte) 0x4F, (byte) 0x2F);
                        pack.addInt(1, 2, false);
                        pack.addByte4((byte) 0x00, (byte) 0x00, (byte) 0x00, (byte) 0x00);
                        send(pack);
                        pack.clean();

                    }
                    else
                    {
                        socketOut.write(new String(ChannelServer.CHARACTER_INFORMATION_HEADER));
                        socketOut.flush();
                        debug("send cinfohead");
                        byte[] cinfopackbyte =
                        {
                            (byte) 0x00, (byte) 0x35
                        };
                        String cinfopack = new String(cinfopackbyte);
                        cinfopack += ChannelServer.longnullbyte;
                        socketOut.write(cinfopack);
                        socketOut.flush();
                    }
                    debug("send cinfopack");
                    break;

                case 0xFA2A:
                {
                    debug("parse fa");
                    //Packet pack = new Packet();
                    pack.setPacket(packet);
                    pack.removeHeader();
                    int client_num = pack.getInt(2);
                    int bottype = pack.getInt(2);
                    int unknown = pack.getInt(2);
                    String accountname = pack.getString(1, 23, false);
                    String charname = pack.getString(0, 15, false);
                    pack.clean();

                    if (this.account.equals("a"))
                    {
                        byte[] loginhack =
                        {
                            (byte) 0x00, (byte) 0x32
                        };
                        this.rawOut.write(ChannelServer.BOT_CREATION_HEADER);
                        this.rawOut.write(loginhack);
                        this.rawOut.flush();
                        this.finalize();
                    }
                    else
                    {

                        if (!isValidNativeCharacterName(charname) || !this.account.equalsIgnoreCase(accountname))
                        {
                            socketOut.write(new String(ChannelServer.BOT_CREATION_HEADER) + new String(ChannelServer.CREATE_BOT_USERNAME_ERROR));
                            socketOut.flush();
                        }
                        else if (!checkexist(charname, accountname))
                        {
                            bot.createbot(accountname, charname, bottype);
                            socketOut.write(new String(ChannelServer.BOT_CREATION_HEADER) + new String(ChannelServer.CREATE_BOT_CREATED));
                            socketOut.flush();
                        }
                        else
                        {
                            socketOut.write(new String(ChannelServer.BOT_CREATION_HEADER) + new String(ChannelServer.CREATE_BOT_USERNAME_TAKEN));
                            socketOut.flush();
                            this.finalize();
                        }
                    }
                    break;
                }

                case 0x742B:
                {
                    // Native lobby follow-up (19 bytes). Older gateways send an empty trigger.
                    if (packet.length() != 4 && packet.length() != 23) break;
                    if (firstlog)
                    {
                        lobby.adduser(this.charname, this.bottype, socketOut, socket);
                        firstlog = false;
                    }
                    // Estrutura do servidor real para o 0x742B (capturada):
                    //   room list (EF2E) + chats (1A27) + OK_HEADER (462F) + 0x4008
                    // O ULTIMO pacote, 0x4008 (1 byte), e o sinal de "lobby pronto":
                    // logo apos ele o cliente manda 0x4006 e o input do lobby destrava.
                    send(lobby.getroompacket(this.lobbyMode, this.lobbyPage));
                    this.rawOut.write(REAL_F22E); this.rawOut.flush();
                    sendChatMsg("Welcome to BOTS Acclaim!", 4);
                    sendChatMsg("Servidor local - divirta-se :)", 4);
                    this.rawOut.write(ChannelServer.OK_HEADER);
                    this.rawOut.write(ChannelServer.OK_PACKET);
                    this.rawOut.flush();
                    // 0x4008 = lobby pronto (wire: 40 08 01 00 6F)
                    this.rawOut.write(REAL_0C2F); this.rawOut.flush();
                    this.rawOut.write(new byte[]{ (byte)0x40, (byte)0x08, (byte)0x01, (byte)0x00, (byte)0x6F });
                    this.rawOut.flush();
                    Dump.line("742B: room list + OK + 0x4008 (sinal lobby pronto) enviados");
                    break;
                }

                case 0x1A27:
                    pack.setPacket(packet);
                    pack.removeHeader();
                    String chatpack = pack.getPacket();
                    int a = func.compareChat(chatpack, this.charname, false, isGM());
                    if (a == -1)
                    {
                        lobby.kickPlayer(this.charname, "Player " + this.charname + " has been kick for wrong chatname(hacking)");
                    }
                    else
                    {
                        chatpack = chatpack.substring((a + this.charname.length() + 3));
                        chatpack = chatpack.substring(0, (chatpack.length() - 1));
                        debug(chatpack);
                        if (chatpack.startsWith("@"))
                        {
                            String command = chatpack.substring(1, chatpack.length());
                            parsechatcmd(command);
                        }
                        else
                        {
                            lobby.writeMessage(pack.getPacket(), this.charname, isGM());
                        }
                    }
                    pack.clean();
                    break;

                case 0x442B:
                    lobby.whisper(packet, this.charname);
                    break;

                case 0x222B:
                    sendBye(1);
                    this.finalize();
                    break;

                case 0xFB2A:
                    int anwser = bot.deleteBot(this.charname, this.account);
                    sendBye(anwser);
                    break;

                case 0x512B:
                {
                    // Abrir loja. Real: 4003 -> ~250ms -> 372F(payload 22, SEM saldo) + EB2E.
                    // O saldo vive no u32 FINAL do EB2E. O 372F antigo (payload 6 com coins)
                    // divergia do real e atrapalhava o saldo exibido.
                    try { this.rawOut.write(PKT_4003); this.rawOut.flush(); } catch (Exception se) {}
                    agendaLoja(concatLoja(new byte[][]{ PKT_372F,
                        packetBytes(bot.getInventPacket(0xEB)) }), 250);
                    break;
                }

                case 0x022B:
                {
                    // COMPRA. Payload real (42): [conta 23B][char 15B][itemid u32].
                    pack.setPacket(packet);
                    pack.getString(0, 42, true);
                    int itemid = pack.getInt(4);
                    // slot que a compra vai usar = primeiro livre (mesma varredura do
                    // Shop.slotAvaible). Antes o byte de slot no 402E era fixo 0x01 --
                    // por isso duas compras "caiam" no mesmo slot na GUI.
                    int slotReal = -1;
                    for (int si = 0; si < 10; si++) if (bot.getInvent(si) == 0) { slotReal = si; break; }
                    Packet resposta = shop.buy(itemid);   // UMA chamada (antes rodava 2x na falha)
                    boolean comprou = (slotReal >= 0 && bot.getInvent(slotReal) == itemid);
                    Dump.line("COMPRA: itemid=" + itemid + " slot=" + slotReal + " ok=" + comprou);
                    if (comprou)
                    {
                        // Cadencia real da compra (3 rajadas: +586/+796/+774 ms na captura):
                        //   r1: 402E-13 + 0000 + 402E-13   (confirmacao visual)
                        //   r2: 0000 + EA2E + 402E-13      (janela de compra/refresh)
                        //   r3: 0000 + 372F + EB2E         (fecha o ciclo, saldo final)
                        byte[] c402 = build402E13(slotReal, itemid, 0, 0);
                        byte[] ea = packetBytes(bot.getInventPacket(0xEA));
                        byte[] eb = packetBytes(bot.getInventPacket(0xEB));
                        agendaLoja(concatLoja(new byte[][]{ c402, K0000, c402 }), 600);
                        agendaLoja(concatLoja(new byte[][]{ K0000, ea, c402 }), 1400);
                        agendaLoja(concatLoja(new byte[][]{ K0000, PKT_372F, eb }), 2200);
                    }
                    else
                    {
                        send(resposta);   // pacote de erro do Shop (sem gigas/sem slot/sem item)
                    }
                    break;
                }

                case 0x032B:
                {
                    // VENDA. Formato CONFIRMADO por um crash real em teste (payload 12 bytes,
                    // igual o FC2A/equipar): [06 00][slot u8][itemid u32][00 x5]. A suposicao
                    // anterior (formato de 42 bytes como o 022B) jogava StringIndexOutOfBounds
                    // e travava a GUI -- o cliente nunca recebia resposta nenhuma.
                    pack.setPacket(packet);
                    pack.removeHeader();
                    pack.getInt(2);                    // 06 00 = subcodigo constante
                    int slotnum = pack.getInt(1);
                    int itemid = pack.getInt(4);
                    boolean tinha = (bot.getInvent(slotnum) == itemid);
                    Packet resposta = shop.sell(itemid, slotnum);
                    boolean vendeu = tinha && bot.getInvent(slotnum) == 0;
                    Dump.line("VENDA: itemid=" + itemid + " slot=" + slotnum + " ok=" + vendeu);
                    if (vendeu)
                    {
                        byte[] c402 = build402E13(slotnum, 0, 0, 0);
                        byte[] ea = packetBytes(bot.getInventPacket(0xEA));
                        byte[] eb = packetBytes(bot.getInventPacket(0xEB));
                        agendaLoja(concatLoja(new byte[][]{ c402, K0000, c402 }), 600);
                        agendaLoja(concatLoja(new byte[][]{ K0000, ea, c402 }), 1400);
                        agendaLoja(concatLoja(new byte[][]{ K0000, PKT_372F, eb }), 2200);
                    }
                    else
                    {
                        send(resposta);
                    }
                    break;
                }

                case 0x042B:
                {
                    // COMPRA POR COINS. Mesmo preambulo do 022B. Sem captura real deste
                    // fluxo -- mesma arquitetura de cadencia, com cabecalho 0xEC (coins)
                    // no lugar de 0xEA/0xEB.
                    pack.setPacket(packet);
                    pack.getString(0, 42, true);
                    pack.getInt(2);
                    int itemid = pack.getInt(4);
                    int slotReal = -1;
                    for (int si = 0; si < 10; si++) if (bot.getInvent(si) == 0) { slotReal = si; break; }
                    Packet resposta = shop.buycoin(itemid);
                    boolean comprou = (slotReal >= 0 && bot.getInvent(slotReal) == itemid);
                    Dump.line("COMPRA(coins): itemid=" + itemid + " slot=" + slotReal + " ok=" + comprou);
                    if (comprou)
                    {
                        byte[] c402 = build402E13(slotReal, itemid, 0, 0);
                        byte[] ec = packetBytes(bot.getInventPacket(0xEC));
                        agendaLoja(concatLoja(new byte[][]{ c402, K0000, c402 }), 600);
                        agendaLoja(concatLoja(new byte[][]{ K0000, ec, c402 }), 1400);
                        agendaLoja(concatLoja(new byte[][]{ K0000, PKT_372F, ec }), 2200);
                    }
                    else
                    {
                        send(resposta);
                    }
                    break;
                }

                case 0xFC2A:
                {
                    // EQUIPAR. Payload real (12): [06 00][slot u8 0-based][itemid u32][00 x5].
                    // O parse antigo lia o "06 00" como slot e jogava fora o slot verdadeiro.
                    pack.setPacket(packet);
                    pack.removeHeader();
                    pack.getInt(2);                    // 06 00 = subcodigo constante
                    int eqSlot = pack.getInt(1);       // slot do inventario (0-based)
                    int itemid = pack.getInt(4);
                    if (eqSlot < 0 || eqSlot > 9 || bot.getInvent(eqSlot) != itemid)
                    {
                        // fallback: acha pelo id (divergencia de estado cliente/servidor)
                        eqSlot = -1;
                        for (int si = 0; si < 10; si++) if (bot.getInvent(si) == itemid) { eqSlot = si; break; }
                    }
                    // so part 1-3 (head/body/arm) e coins (18/19) passam por equip(_,1);
                    // gear/pack estourariam o array equipitemspart (AIOOBE)
                    int eqPart = -1;
                    try {
                        ResultSet ers = item.getItemInfo(itemid);
                        if (ers.next()) eqPart = ers.getInt("part");
                    } catch (Exception pe) {}
                    Dump.line("EQUIP: slot=" + eqSlot + " itemid=" + itemid + " part=" + eqPart);
                    if (eqSlot < 0 || !((eqPart >= 1 && eqPart <= 3) || eqPart == 18 || eqPart == 19))
                    {
                        Packet err = new Packet();
                        err.addHeader((byte)0xE4, (byte)0x2E);
                        err.addPacketHead((byte)0x00, (byte)0x60);
                        send(err);
                        break;
                    }
                    Packet e42 = bot.equip(eqSlot, 1);
                    if (bot.getInvent(eqSlot) == itemid)
                    {
                        // nada mudou: equip() recusou (reqlevel/bot errado). O proprio
                        // retorno (E42E curto de erro) destrava a GUI.
                        send(e42);
                        break;
                    }
                    // sucesso: o item DESLOCADO (ou 0) esta agora no slot de inventario.
                    // Cadencia real: 402E-13 (+~500ms) com o deslocado; E42E completo + 4003 (+~1300ms).
                    int deslocado = bot.getInvent(eqSlot);
                    agendaLoja(concatLoja(new byte[][]{ K0000, build402E13(eqSlot, deslocado, 0, 0) }), 500);
                    agendaLoja(concatLoja(new byte[][]{ K0000, packetBytes(e42), K0000, PKT_4003 }), 1300);
                    break;
                }

                case 0xFD2A:
                {
                    // DESEQUIPAR. Payload real (29): [05 00][conta 23B][parte u32].
                    pack.setPacket(packet);
                    pack.getString(0, 29, false);
                    int parte = pack.getInt(2);
                    pack.getInt(2);
                    // slot de inventario que o deequip() vai ocupar (mesma varredura do slotAvaible)
                    int islot = -1;
                    for (int si = 0; si < 10; si++) if (bot.getInvent(si) == 0) { islot = si; break; }
                    Packet e52 = bot.deequip(parte, 1);
                    int caiu = (islot >= 0) ? bot.getInvent(islot) : 0;
                    Dump.line("DESEQUIP: parte=" + parte + " islot=" + islot + " item=" + caiu);
                    if (caiu == 0)
                    {
                        send(e52);   // erro (nada equipado / sem slot livre) -- destrava a GUI
                        break;
                    }
                    // Cadencia real: 402E-13 (+~500ms) com o item que caiu; E52E + 4003 (+~1300ms).
                    agendaLoja(concatLoja(new byte[][]{ K0000, build402E13(islot, caiu, 0, 0) }), 500);
                    agendaLoja(concatLoja(new byte[][]{ K0000, packetBytes(e52), K0000, PKT_4003 }), 1300);
                    break;
                }

                case 0x322B:
                case 0x342B:
                {
                    // EQUIPAR gear(2B32: minibot/gun/efield/wing/shield/armpart/flag) ou
                    // pack(2B34: passivskill/aktivskill/pack/transbot/merc). NAO capturado
                    // ao vivo -- formato extrapolado por analogia ao FC2A (confirmado):
                    // [subcode 2][slot_inventario u8][itemid u32][00 x5]. O header de erro
                    // 0x19,0x2F PARA O 322B foi confirmado na captura real (recusa 192F 00 65).
                    int epart = (cmd == 0x322B) ? 2 : 3;
                    pack.setPacket(packet);
                    pack.removeHeader();
                    pack.getInt(2);
                    int eqSlot = pack.getInt(1);
                    int itemid = pack.getInt(4);
                    if (eqSlot < 0 || eqSlot > 9 || bot.getInvent(eqSlot) != itemid)
                    {
                        eqSlot = -1;
                        for (int si = 0; si < 10; si++) if (bot.getInvent(si) == itemid) { eqSlot = si; break; }
                    }
                    int rawPart = -1;
                    try {
                        ResultSet ers = item.getItemInfo(itemid);
                        if (ers.next()) rawPart = ers.getInt("part");
                    } catch (Exception pe) {}
                    // raw part 19 (minibotcoin) tambem chega pelo 322B (slot visual do minibot);
                    // bot.equip() ja remapeia coin com seguranca (part interno 18 -> epart4/idx1).
                    boolean categoriaOk = (epart == 2) ? ((rawPart >= 4 && rawPart <= 11) || rawPart == 19)
                                                        : (rawPart >= 12 && rawPart <= 17);
                    byte hh1 = (epart == 2) ? (byte)0x19 : (byte)0x1B;
                    Dump.line("EQUIP(gear/pack): cmd=0x" + Integer.toHexString(cmd) +
                        " slot=" + eqSlot + " itemid=" + itemid + " part=" + rawPart);
                    if (eqSlot < 0 || !categoriaOk)
                    {
                        Packet err = new Packet();
                        err.addHeader(hh1, (byte)0x2F);
                        err.addPacketHead((byte)0x00, (byte)0x60);
                        send(err);
                        break;
                    }
                    Packet eResp = bot.equip(eqSlot, epart);
                    if (bot.getInvent(eqSlot) == itemid)
                    {
                        send(eResp);   // recusado (reqlevel/bot errado) -- destrava a GUI
                        break;
                    }
                    int deslocado = bot.getInvent(eqSlot);
                    agendaLoja(concatLoja(new byte[][]{ K0000, build402E13(eqSlot, deslocado, 0, 0) }), 500);
                    agendaLoja(concatLoja(new byte[][]{ K0000, packetBytes(eResp), K0000, PKT_4003 }), 1300);
                    break;
                }

                case 0x332B:
                case 0x352B:
                {
                    // DESEQUIPAR gear/pack. NAO capturado ao vivo -- formato extrapolado por
                    // analogia ao FD2A (confirmado): [subcode 2][conta 23B][catIndex u32],
                    // indice 0-based DENTRO da categoria (gear 0..7, pack 0..5).
                    int epart = (cmd == 0x332B) ? 2 : 3;
                    int maxIdx = (epart == 2) ? 7 : 5;
                    pack.setPacket(packet);
                    pack.getString(0, 29, false);
                    int catIdx = pack.getInt(2);
                    pack.getInt(2);
                    byte hh2 = (epart == 2) ? (byte)0x1A : (byte)0x1C;
                    Dump.line("DESEQUIP(gear/pack): cmd=0x" + Integer.toHexString(cmd) + " catIdx=" + catIdx);
                    if (catIdx < 0 || catIdx > maxIdx)
                    {
                        Packet err = new Packet();
                        err.addHeader(hh2, (byte)0x2F);
                        err.addPacketHead((byte)0x00, (byte)0x60);
                        send(err);
                        break;
                    }
                    int islot = -1;
                    for (int si = 0; si < 10; si++) if (bot.getInvent(si) == 0) { islot = si; break; }
                    Packet dResp = bot.deequip(catIdx, epart);
                    int caiu = (islot >= 0) ? bot.getInvent(islot) : 0;
                    if (caiu == 0)
                    {
                        send(dResp);   // nada equipado nessa categoria / sem slot livre
                        break;
                    }
                    agendaLoja(concatLoja(new byte[][]{ K0000, build402E13(islot, caiu, 0, 0) }), 500);
                    agendaLoja(concatLoja(new byte[][]{ K0000, packetBytes(dResp), K0000, PKT_4003 }), 1300);
                    break;
                }


                case 0x412B:
                {
                    pack.setPacket(packet);
                    pack.removeHeader();
                    send(bot.getEquipByName(pack.getPacket(), lobby));
                    break;
                }

                case 0x0A2B:
                {
                    if (packet.length() < 10) break;
                    pack.setPacket(packet);
                    pack.removeHeader();
                    pack.getInt(2);
                    this.lobbyPage = Math.min(pack.getInt(2), 9);
                    int mode = pack.getInt(2);
                    this.lobbyMode = mode <= 2 ? mode : 0;
                    pack.clean();
                    break;
                }

                case 0x092B:
                {
                    pack.setPacket(packet);
                    pack.removeHeader();
                    String cname = pack.getString(0, 27, false);
                    String cpass = pack.getString(0, 10, false);
                    pack.getInt(2);
                    int roommode = pack.getInt(1);
                    switch (roommode)
                    {
                        case 2:
                            roommode = 0;
                            break;

                        case 0:
                            roommode = 1;
                            break;

                        case 3:
                            roommode = 2;
                            break;
                    }
                    int num = lobby.addroom(roommode, cname, cpass, bot.getName(), bot.getLevel(), Main.getip(this.socket), this.socketOut, bot);
                    //lobby.setStatus(bot.getName(),0);
                    int[] room =
                    {
                        roommode, num
                    };
                    bot.setRoom(room);
                    try { this.rawOut.write(REAL_EE2E); this.rawOut.flush();
                          Dump.line("092B: EE2E (estado da sala) enviado"); } catch (Exception ee) {}
                    break;
                }

                case 0x652B:
                {
                    // Payload real: [acao u8][mapa u16 LE][flag=0x31]. acao=01 entrar,
                    // 02 = voltar da partida. O parse antigo (getInt(2)+getInt(2)) lia
                    // errado e produzia um "mapa" lixo (ex: 12544), que o setMap reenviava
                    // ao cliente e o fazia tentar carregar um mapa inexistente (fechava ao
                    // voltar da partida). Agora parseamos certo E validamos a faixa: mapa
                    // valido e' aceito (selecao funciona), lixo cai no mapa atual da sala.
                    int[] room = lobby.haveRoom(bot.getName());
                    if (room[0] == -1)
                    {
                        lobby.kickPlayer(this.charname, "Player " + this.charname + " has been kick for try to change map of not owning room(hacking)");
                    }
                    else
                    {
                        pack.setPacket(packet);
                        pack.removeHeader();
                        int acao = pack.getInt(1);
                        int mapa = pack.getInt(2);
                        pack.getInt(1);   // flag 0x31
                        if (mapa < 0 || mapa > MAX_MAPA)
                        {
                            Dump.line("652B: acao=" + acao + " mapa=" + mapa + " FORA DA FAIXA -- mantendo o atual");
                            mapa = lobby.getRoomMap(room);
                        }
                        else
                        {
                            Dump.line("652B: acao=" + acao + " mapa=" + mapa);
                        }
                        lobby.setRoomMap(room, mapa);
                        pack.clean();
                    }
                    break;
                }

                case 0x062B:
                {
                    pack.setPacket(packet);
                    pack.removeHeader();
                    int roomnum = pack.getInt(1) - 89;
                    int roommode = pack.getInt(1);
                    switch (roommode)
                    {
                        case 2:
                            roommode = 0;
                            break;

                        case 0:
                            roommode = 1;
                            break;

                        case 3:
                            roommode = 2;
                            break;
                    }
                    String rname = pack.getString(0, 27, false);
                    String rpass = pack.getString(0, 10, false);
                    int[] room =
                    {
                        roommode, roomnum
                    };
                    Packet npacket = lobby.addRoomPlayer(room, rpass, ip, socketOut, bot);
                    if (npacket.getLen() == 1715)
                    {
                        bot.setRoom(room);
                        send(npacket);
                        //lobby.setStatus(bot.getName(),0);
                        ResultSet rs;
                        int port = 0;
                        while (port == 0)
                        {
                            rs = sql.doquery("SELECT `port` FROM `rooms` WHERE `ip`='" + ip + "'");
                            rs.next();
                            port = rs.getInt("port");
                        }

                        sql.doupdate("DELETE FROM `rooms` WHERE `ip` = '" + ip + "' and `port` = '" + port + "'");
                        lobby.isConnected(room, bot.getName(), port);
                    }
                    else
                    {
                        send(npacket);
                    }
                    break;
                }

                case 0x422B:
                {
                    int[] room = bot.getRoom();
                    if (room[0] == -1)
                    {
                        lobby.kickPlayer(this.charname, "Player " + this.charname + " has been kick for try to exit a room while he isn't in a room(hacking)");
                        break;
                    }
                    lobby.removeRoomPlayer(room, bot.getName());
                    break;
                }

                case 0x0B2B:
                {
                    int[] room = lobby.haveRoom(bot.getName());
                    if (room[0] == -1)
                    {
                        lobby.kickPlayer(this.charname, "Player " + this.charname + " has been kick for try to start not owning room(hacking)");
                    }
                    pack.setPacket(packet);
                    pack.removeHeader();
                    pack.getInt(2);
                    int map = pack.getInt(2);
                    int unknown = pack.getInt(2);
                    // O emulador 2009 mandava F3 2E (start) que faz o cliente Ohka CRASHAR.
                    // O servidor real responde com 0x3927 (info de start/P2P).
                    lobby.startRoom(room, map);  // carrega monstros + estado (nao manda F3 2E)
                    try {
                        // O REAL_3927 e' um replay da captura B, que jogou o MAPA 3 -- por
                        // isso toda partida carregava o mapa 3, qualquer que fosse o
                        // escolhido. Comparando 4 sessoes reais, o unico campo da resposta
                        // que acompanha o mapa e' o F32E payload+4 (offset 85 do blob):
                        //   mapa 3 -> 0 | mapa 4 -> 0 | mapa 5 -> 2 | mapa 9 -> 6
                        // ou seja mapa-3 (o mapa 4 e' o unico fora, de uma sessao antiga).
                        // O F32E payload+12 e' so um contador de salas da sessao, e o resto
                        // da resposta (3927/6766/4005/400A) e' identico nas 4 capturas.
                        byte[] start = new byte[REAL_3927.length];
                        System.arraycopy(REAL_3927, 0, start, 0, REAL_3927.length);
                        // Formula do dungeon confirmada com 5 pontos reais:
                        // mapa 3->0, 4->0, 5->2, 6->2, 9->6  =>  pares de mapas
                        // compartilham o dungeon: campoA = ((mapa-3)/2)*2.
                        int campoA = ((map - 3) / 2) * 2;
                        if (campoA < 0) campoA = 0;
                        start[OFF_3927_CAMPOA]     = (byte)(campoA & 0xFF);
                        start[OFF_3927_CAMPOA + 1] = (byte)((campoA >> 8) & 0xFF);
                        this.rawOut.write(start); this.rawOut.flush();
                        Dump.line("0B2B start: mapa=" + map + " -> campoA=" + campoA
                                + " | 3o campo do cliente=" + unknown
                                + " (3927 " + start.length + " bytes)");
                    } catch (Exception se) {}
                    pack.clean();
                    break;
                }

                case 0x3E2B:
                {
                    if (bot.getRoom()[0] != -1)
                    {
                        lobby.readyToPlay(bot.getRoom(), bot.getName());
                    }
                    break;
                }

                case 0x392B:
                {
                    int slot = lobby.getSlot(bot.getRoom(), bot.getName());
                    if (slot == -1)
                    {
                        lobby.kickPlayer(this.charname, "Player " + this.charname + " has been kick for try to be ready and not being in a room(hacking)");
                    }
                    lobby.setRoomStatus(bot.getRoom(), slot);
                    break;
                }

                case 0x6F2B:
                {
                    pack.addHeader((byte)0x54, (byte)0x2F);
                    pack.addByte4((byte)0x01, (byte)0x00, (byte)0x00, (byte)0x00);
                    send(pack);
                    break;   // sem isso caia no 0x3A2B e virava "kill" com lixo
                }

                case 0x3A2B:
                {
                    int[] room = lobby.haveRoom(bot.getName());
                    if (room[0] == -1)
                    {
                        break;
                    }
                    pack.setPacket(packet);
                    pack.removeHeader();
                    int monsternum = pack.getInt(2);
                    int monstertyp = pack.getInt(2);
                    int who = pack.getInt(2);
                    Dump.line("[KILL] num="+monsternum+" typ="+monstertyp+" who="+who);
                    lobby.roomMonsterDead(room, monstertyp, monsternum, who);
                    break;
                }

                case 0x3C2B:
                {
                    if (bot.getRoom()[0] == -1)
                    {
                        break;
                    }
                    pack.setPacket(packet);
                    pack.removeHeader();
                    pack.getInt(2);
                    int typ = pack.getInt(1);
                    int num = pack.getInt(1);
                    lobby.useItem(bot.getRoom(), bot.getName(), typ, num);
                    break;   // sem isso caia no 0x462B
                }



                case 0x462B:
                {
                    byte[] b462 = packet.getBytes("ISO8859-1"); Dump.hex("[462B] cliente", b462, 0, b462.length);
                    // resposta desconhecida (nao apareceu na captura real). So ACK ja enviado.
                    break;
                }

                case 0x3F2B:
                {
                    byte[] b3f = packet.getBytes("ISO8859-1"); Dump.hex("[3F2B] cliente", b3f, 0, b3f.length);
                    // real responde so ACK (0 bytes). ACK ja foi enviado antes do dispatch.
                    break;
                }

                default:
                    debug("parse unknown packet");
            }
        } catch (Exception e)
        {
            Dump.trace("EXCECAO em prasecmd", e);
            debug("Error aa" + e);
        }
    }

    protected void parsechatcmd(String cmd)
    {
        debug(cmd);
        String rcmd;
        Packet packet = new Packet();
        byte[] bytecmd = cmd.getBytes();
        int i = 0;
        while (bytecmd[i] != 0x20 && i < cmd.length() - 1)
        {
            i++;
        }

        if (i == cmd.length() - 1)
        {
            rcmd = cmd.substring(0, cmd.length());
        }
        else
        {
            rcmd = cmd.substring(0, i);
        }
        debug("rcmd : -" + rcmd + "-");

        if (rcmd.equals("kick") && isGM())
        {
            String chaname = cmd.substring(i + 1);
            if (lobby.kickPlayer(chaname, "Player " + chaname + " has been kicked by " + this.charname) == 0)
            {
                sendChatMsg("Player not found", 2);
            }
        }
        else
        {
            if (rcmd.equals("add") && isGM())
            {
                int anz = Integer.parseInt(cmd.substring(i + 1));
                lobby.createdummy(anz);
            }
            else
            {
                if (rcmd.equals("addroom") && isGM())
                {
                    int anz = Integer.parseInt(cmd.substring(i + 1));
                    lobby.createdummy(anz);
                }
                else
                {
                    if (rcmd.equals("coins"))
                    {
                        int anz = Integer.parseInt(cmd.substring(i + 1));
                        bot.setCoins((bot.getCoins() + anz));
                        sendChatMsg("Current coins : " + bot.getCoins(), 2);
                    }
                    else
                    {
                        if (rcmd.equals("gigas"))
                        {
                            int anz = Integer.parseInt(cmd.substring(i + 1));
                            bot.setGigas((bot.getGigas() + anz));
                            sendChatMsg("Current gigas : " + bot.getGigas(), 2);
                        }
                        else
                        {
                            if (rcmd.equals("delinvent"))
                            {
                                int part = Integer.parseInt(cmd.substring(i + 1));
                                if (part == 0)
                                {
                                    int[] items =
                                    {
                                        0, 0, 0, 0, 0, 0, 0, 0, 0, 0
                                    };
                                    bot.setInventAll(items);
                                    sendChatMsg("Invetory deleted", 2);
                                }
                                else
                                {
                                    String old = item.getItemName(bot.getInvent(part - 1));
                                    bot.setInvent(0, part - 1);
                                    sendChatMsg("Inventory-item " + old + " deleted.", 2);
                                }

                            }
                            else
                            {
                                if (rcmd.equals("item") && isGM())
                                {
                                    int id = 0;
                                    if (cmd.substring(i + 1).matches("\\d*"))
                                    {
                                        id = Integer.parseInt(cmd.substring(i + 1));
                                    }
                                    else
                                    {
                                        id = item.getItemId(cmd.substring(i + 1));
                                    }
                                    if (id != 0)
                                    {
                                        int slot = shop.slotAvaible();
                                        if (slot != -1)
                                        {
                                            bot.setInvent(id, slot);
                                            sendChatMsg("Item " + item.getItemName(id) + " added at slot " + slot, 2);
                                        }
                                        else
                                        {
                                            sendChatMsg("Your inventory is full!", 2);
                                        }
                                    }
                                    else
                                    {
                                        sendChatMsg("Item not found!", 2);
                                    }
                                }
                                else
                                {
                                    if (rcmd.equals("itemname"))
                                    {
                                        int id = Integer.parseInt(cmd.substring(i + 1));
                                        String name = item.getItemName(id);
                                        if (name != null)
                                        {
                                            sendChatMsg("Found :", 2);
                                            sendChatMsg("- " + name, 2);
                                        }
                                        else
                                        {
                                            sendChatMsg("Item not found!", 2);
                                        }
                                    }
                                    else
                                    {
                                        if (rcmd.equals("itemid"))
                                        {
                                            String name = cmd.substring(i + 1);
                                            String id[] = item.getItemIdLike(name);
                                            if (id != null)
                                            {
                                                int found = Integer.parseInt(id[5]);
                                                int display;
                                                if (found > 5)
                                                {
                                                    display = 5;
                                                }
                                                else
                                                {
                                                    display = found;
                                                }
                                                if (display == 1)
                                                {
                                                    sendChatMsg("Found " + found + " item, displaying " + display + " item.", 2);
                                                }
                                                else
                                                {
                                                    sendChatMsg("Found " + found + " items, displaying " + display + " items.", 2);
                                                }
                                                for (int i2 = 0; i2 < display; i2++)
                                                {
                                                    sendChatMsg("- " + id[i2], 2);
                                                }
                                            }
                                            else
                                            {
                                                sendChatMsg("No item found!", 2);
                                            }
                                        }
                                        else
                                        {
                                            if (rcmd.equals("help"))
                                            {
                                                sendChatMsg("@dummy <amount>          - need gm rights", 2);
                                                sendChatMsg("@kick <charactername     - need gm rights>", 2);
                                                sendChatMsg("@coins <amount>", 2);
                                                sendChatMsg("@gigas <amount>", 2);
                                                sendChatMsg("@delinvent <part/0 for all>", 2);
                                                sendChatMsg("@itemname <itemid>", 2);
                                                sendChatMsg("@itemid <itemname>", 2);
                                                sendChatMsg("@item <itemid/itemname>  - need gm rights", 2);
                                            }
                                            else
                                            {
                                                if (rcmd.equals("refresh"))
                                                {
                                                    send(lobby.getlobbypacket());
                                                    sendChatMsg("Userlist refreshed", 2);
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    protected void send(Packet pack)
    {
        String[] packet = new String[2];
        packet[0] = pack.getHeader();
        packet[1] = pack.getPacket();
        this.socketOut.write(packet[0] + packet[1]);
        this.socketOut.flush();
    }

    void publishRoomPorts(Room room) {
        synchronized (writeLock) {
            Packet packet = roomPeers.portList(clientNumber, room);
            if (packet == null || socket.isClosed()) return;
            socketOut.write(packet.getHeader() + packet.getPacket());
            socketOut.flush();
        }
    }

    protected void sendBye(int whatpack)
    {
        Packet pack = new Packet();
        String[] packandhead = new String[2];
        switch (whatpack)
        {
            case 1:
                pack.addHeader((byte) 0x0A, (byte) 0x2F);
                pack.addInt(1, 2, false);
                packandhead[0] = pack.getHeader();
                packandhead[1] = pack.getPacket();
                this.socketOut.write(packandhead[0] + packandhead[1]);
                this.socketOut.flush();
                break;

            case 2:
                pack.addHeader((byte) 0xE3, (byte) 0x2E);
                pack.addInt(1, 2, false);
                packandhead[0] = pack.getHeader();
                packandhead[1] = pack.getPacket();
                this.socketOut.write(packandhead[0] + packandhead[1]);
                this.socketOut.flush();
                break;
        }
    }

    protected boolean isGM()
    {
        if (this.account.equals("auron") || this.account.equals("auron3") || this.account.equals("kevinwagner"))
        {
            return true;
        }
        return false;
    }

    protected void sendChatMsg(String msg, int color)
    {
        Packet pack = new Packet();

        pack.addHeader((byte) 0x1A, (byte) 0x27);

        pack.addByte4((byte) 0x00, (byte) 0x00, (byte) 0x00, (byte) 0x00);
        pack.addInt(color, 2, false);
        pack.addString(msg);
        pack.addByte((byte) 0x00);

        String[] packandhead = new String[2];

        packandhead[0] = pack.getHeader();
        packandhead[1] = pack.getPacket();

        this.socketOut.write(packandhead[0] + packandhead[1]);
        this.socketOut.flush();

    }

    // The native connection keeps CP949 wire bytes as ISO-8859-1 characters.
    // Validate the decoded name, then keep the existing wire/storage key unchanged.
    private static boolean isValidNativeCharacterName(String wireName) {
        if (wireName == null || wireName.length() < 4 || wireName.length() > 14) return false;
        try {
            java.nio.charset.Charset codec = java.nio.charset.Charset.forName("MS949");
            byte[] raw = wireName.getBytes(java.nio.charset.StandardCharsets.ISO_8859_1);
            String name = codec.newDecoder().onMalformedInput(java.nio.charset.CodingErrorAction.REPORT)
                .onUnmappableCharacter(java.nio.charset.CodingErrorAction.REPORT)
                .decode(java.nio.ByteBuffer.wrap(raw)).toString();
            return name.matches("[a-zA-Z0-9.~_!\uAC00-\uD7A3-]+");
        } catch (Exception e) { return false; }
    }

    protected boolean checkexist(String charname, String account)
    {
        try
        {

            ResultSet rs = Main.sql.doquery("SELECT username FROM bout_characters WHERE name='" + charname + "' LIMIT 1");
            if (rs.next())
            {
                String username = rs.getString("username");
                debug(username);
                return true;
            }
            rs = Main.sql.doquery("SELECT name FROM bout_characters WHERE username='" + account + "' LIMIT 1");
            if (rs.next())
            {
                String name = rs.getString("name");
                debug(name);
                return true;
            }
            rs = Main.sql.doquery("SELECT * FROM bout_users WHERE username='" + account + "' LIMIT 1");
            if (rs.next())
            {
                return false;
            }
            else
            {
                return true;
            }
        } catch (Exception e)
        {
        }
        return false;
    }

    protected String read()
    {
        StringBuffer buffer = new StringBuffer();
        int codePoint;

        try
        {
            debug("start read");
            for (int i = 0; i < 4; i++)
            {
                codePoint = this.socketIn.read();
                if (codePoint == 0)
                {
                    String nulls = new String(ChannelServer.NULLBYTE);
                    buffer.append(nulls);
                }
                else
                {
                    if (Character.isValidCodePoint(codePoint))
                    {
                        buffer.appendCodePoint(codePoint);
                    }
                }
            }
            int plen = func.bytetoint(buffer.toString().substring(2), 2);

            if (plen > 0)   // CORRIGIDO: era 'plen > 1', que dropava o payload de 1 byte (ex: heartbeat CC) e desalinhava o stream
            {

                for (int i = 0; i < plen; i++)
                {
                    codePoint = this.socketIn.read();
                    if (codePoint == 0)
                    {
                        String nulls = new String(ChannelServer.NULLBYTE);
                        buffer.append(nulls);
                    }
                    else
                    {
                        if (Character.isValidCodePoint(codePoint))
                        {
                            buffer.appendCodePoint(codePoint);
                        }
                    }
                }
                debug("end read");
            }
        } catch (Exception e)
        {
            debug("Error (read): " + e.getMessage());
            this.server.remove(this.getRemoteAddress());
            return null;
        }

        return buffer.toString();
    }

    /**
     * Create a reader and writer for the socket and call readPolicyRequest.
     */
    public void run()
    {
        try
        {
            Dump.line("=== TCP/11002 conexao de " + this.socket.getRemoteSocketAddress() + " conta=" + this.account + " ===");
            this.rawIn  = new Dump.In(this.socket.getInputStream(), "tcp11002");
            this.rawOut = new Dump.Out(this.socket.getOutputStream(), "tcp11002");
            this.socketIn = new BufferedReader(new InputStreamReader(this.rawIn, "ISO8859-1"));
            this.socketOut = new PrintWriter(new OutputStreamWriter(this.rawOut, "ISO8859-1"));
            WRITE_LOCKS.put(this.socketOut, this.writeLock);
            checkAccount();
            bot = new BotClass(this.account, this.ip, this.item, sql);
            startHeartbeat();
            shop = new Shop(bot, item);
            String packet;
            while ((packet = read()) != null)
            {
                debug("main");
                synchronized (writeLock) {
                    // ACK que o servidor real manda ao receber cada comando (pacote vazio id=0)
                    try { rawOut.write(new byte[]{0,0,0,0}); rawOut.flush(); } catch (Exception e) {}
                    prasecmd(func.getcmd(packet), packet);
                }
            }
        } catch (Exception e)
        {
            debug("Exception (runhzhz): " + e.getMessage());
            Dump.line("EXCECAO no loop principal: " + e);
        }
        debug("bye");
        this.finalize();
    }

    /**
     * Closes the reader, the writer and the socket.
     */
    protected void finalize()
    {
        try
        {
            stopHeartbeat();
            if (!this.charname.equals(""))
            {
                int[] room = bot.getRoom();
                if (room[0] != -1)
                {
                    lobby.removeRoomPlayer(room, bot.getName());
                }
                lobby.removeuser(charname);
                debug("remove charname " + charname);
                this.charname = "";
            }
            if (this.account != null)
            {
                // Libera o IP ao desconectar: sem isso, duas contas conectando do
                // mesmo IP (ex: localhost) ficam com current_ip identico e o
                // checkAccount() da PROXIMA conexao pega a conta ERRADA (a que
                // logou primeiro, nao a que esta conectando agora).
                try { Main.sql.doupdate("UPDATE bout_users SET current_ip='' WHERE username='" + this.account + "' AND current_ip='" + this.ip + "'"); }
                catch (Exception ie) {}
            }
            this.server.remove(this.getRemoteAddress());
            WRITE_LOCKS.remove(this.socketOut);
            this.socketIn.close();
            this.socketOut.close();
            this.socket.close();
        } catch (Exception e)
        {
            debug("Exception (finalize): " + e.getMessage());
        }
    }
}
