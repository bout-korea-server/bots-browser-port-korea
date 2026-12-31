package ChannelServer;

import java.io.PrintWriter;
import java.sql.ResultSet;
/*
 * To change this template, choose Tools | Templates
 * and open the template in the editor.
 */

/**
 *
 * @author Marius
 */
public class Room
{

    // ==== Fim de fase: pacotes de resultado capturados do servidor real ====
    private static final byte[] TPL_1F2F = {
        (byte)0x01, (byte)0x00, (byte)0x08, (byte)0x00, (byte)0x64, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x12, (byte)0x00, (byte)0xAA, (byte)0x0D,
        (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x02, (byte)0x00, (byte)0x04, (byte)0x00, (byte)0x00, (byte)0x00,
        (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x57, (byte)0x00,
        (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00,
        (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00,
        (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00,
        (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00,
        (byte)0x00, (byte)0x00, (byte)0x30, (byte)0x00, (byte)0x3C, (byte)0x00, (byte)0x71, (byte)0x00, (byte)0x84, (byte)0x00, (byte)0x01, (byte)0x00,
        (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00,
        (byte)0x00, (byte)0x00, (byte)0x12, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x08, (byte)0x00,
        (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00,
        (byte)0x00, (byte)0x00, (byte)0xB1, (byte)0x05, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00,
        (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x2A, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00,
        (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00,
        (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00,
        (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00,
        (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x22, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00,
        (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00,
        (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00,
        (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00,
        (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00,
        (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00,
        (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00,
        (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00,
        (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x01, (byte)0x00, (byte)0x01, (byte)0x2E, (byte)0x06, (byte)0x00,
        (byte)0x00
    };

    private static final byte[] TPL_2A2F = {(byte)0x00};

    // Rajada capturada do real logo apos matar o gatekeeper (typ 11): habilita
    // a area do mini-boss (typ 82) e boss (typ 102).
    private static final byte[] REAL_BOSS_BURST = {
        (byte)0x23, (byte)0x2F, (byte)0x04, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x28, (byte)0x12, (byte)0x40, (byte)0x11, (byte)0x31, (byte)0x00,
        (byte)0x08, (byte)0x34, (byte)0x00, (byte)0xB1, (byte)0x05, (byte)0x00, (byte)0x00, (byte)0x38, (byte)0x00, (byte)0x30, (byte)0x00, (byte)0x00,
        (byte)0x00, (byte)0x3C, (byte)0x00, (byte)0x3C, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x40, (byte)0x00, (byte)0x71, (byte)0x00, (byte)0x00,
        (byte)0x00, (byte)0x44, (byte)0x00, (byte)0x84, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x5C, (byte)0x00, (byte)0xEA, (byte)0x03, (byte)0x00,
        (byte)0x00, (byte)0x6C, (byte)0x00, (byte)0x1F, (byte)0x04, (byte)0x00, (byte)0x00, (byte)0x60, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00,
        (byte)0x00, (byte)0x2A, (byte)0x27, (byte)0x02, (byte)0x00, (byte)0x01, (byte)0x00
    };

    /** Envia bytes crus (pacotes ja montados) para todos na sala, via ISO8859-1. */
    private void sendRawAll(byte[] raw)
    {
        try {
            String s = new String(raw, "ISO8859-1");
            for (int i=0;i<8;i++) if (this.roomsocks[i]!=null) { this.roomsocks[i].write(s); this.roomsocks[i].flush(); }
        } catch (Exception e) { Dump.trace("sendRawAll", e); }
    }

    // Sequencia real de FIM DE FASE (apos matar o boss): 4006(55)+232F+1F2F(resultado)+2A2F+4A2F.
    // O 4A2F/4006 sao o gatilho de EXIBIR a tela de resultado; so 1F2F+2A2F nao mostrava nada.
    private static final byte[] REAL_COMPLETE = {
        (byte)0x40, (byte)0x06, (byte)0x01, (byte)0x00, (byte)0x55, (byte)0x23, (byte)0x2F, (byte)0x04, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x03,
        (byte)0x57, (byte)0x1F, (byte)0x2F, (byte)0x2D, (byte)0x01, (byte)0x01, (byte)0x00, (byte)0x08, (byte)0x00, (byte)0x64, (byte)0x00, (byte)0x00,
        (byte)0x00, (byte)0x12, (byte)0x00, (byte)0xAA, (byte)0x0D, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x02,
        (byte)0x00, (byte)0x04, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00,
        (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x57, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00,
        (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00,
        (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00,
        (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00,
        (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x30, (byte)0x00, (byte)0x3C, (byte)0x00, (byte)0x71,
        (byte)0x00, (byte)0x84, (byte)0x00, (byte)0x01, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00,
        (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x12, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00,
        (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x08, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00,
        (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0xB1, (byte)0x05, (byte)0x00, (byte)0x00, (byte)0x00,
        (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x2A,
        (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00,
        (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00,
        (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00,
        (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x22,
        (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00,
        (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00,
        (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00,
        (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00,
        (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00,
        (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00,
        (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00,
        (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x00, (byte)0x01,
        (byte)0x00, (byte)0x01, (byte)0x2E, (byte)0x06, (byte)0x00, (byte)0x00, (byte)0x2A, (byte)0x2F, (byte)0x01, (byte)0x00, (byte)0x00, (byte)0x4A,
        (byte)0x2F, (byte)0x04, (byte)0x00, (byte)0x01, (byte)0x00, (byte)0x04, (byte)0x00
    };

    // offset do corpo do 1F2F dentro de REAL_COMPLETE:
    //   4006 = 4+1 = 5 bytes, 232F = 4+4 = 8 bytes, entao o header do 1F2F comeca em 13
    //   e seu corpo em 13+4 = 17.
    private static final int OFF_1F2F_BODY = 17;

    /** escreve um inteiro little-endian de n bytes em b[off..] */
    private static void putLE(byte[] b, int off, int val, int n)
    {
        for (int k = 0; k < n; k++)
        {
            if (off + k >= b.length) return;
            b[off + k] = (byte)((val >> (8 * k)) & 0xFF);
        }
    }

    // ================= FIM DE FASE (cadencia medida no servidor real) =================
    // Duas capturas independentes mostram a MESMA cadencia apos o kill do boss:
    //   kill -> 1F2F : 5628 ms (captura A) / 5048 ms (captura B)
    //   1F2F -> 2A2F : 5992 ms (captura A) / 5995 ms (captura B)  == 6 s
    // O 1F2F carrega os dados do resultado; o 2A2F encerra a fase. Antes mandavamos os
    // dois no MESMO write (delta 0 ms), entao a tela era encerrada no mesmo frame em que
    // nascia -- por isso nunca aparecia. Agora respeitamos os intervalos.
    // Removidos do envio: 4006(55) = tick global de 30 s, e 232F = ACK de coleta de drop.
    // Ambos foram capturados por coincidencia e nao pertencem ao fim de fase.
    // Recompensa por concluir a fase. Calibrado para: ~level 5 em 2 partidas,
    // level 10 em ~9, level 20 em ~67 (curva expToNext = 100 + level^2 * 20).
    private static final int EXP_BASE_FASE   = 200;
    private static final int EXP_POR_KILL    = 15;
    private static final int GIGAS_BASE_FASE = 150;
    private static final int GIGAS_POR_KILL  = 10;

    private static final int DELAY_1F2F = 5200;
    private static final int DELAY_2A2F = 6000;
    private static final int DELAY_4A2F = 400;

    private static final byte[] PKT_2A2F = { (byte)0x2A,(byte)0x2F,(byte)0x01,(byte)0x00,(byte)0x00 };
    // No real o 4A2F e RESPOSTA ao 652B do cliente. Mantemos como push tardio so para nao
    // prender o jogador na stage enquanto o handler do 652B nao e corrigido.
    private static final byte[] PKT_4A2F = { (byte)0x4A,(byte)0x2F,(byte)0x04,(byte)0x00,
                                             (byte)0x01,(byte)0x00,(byte)0x04,(byte)0x00 };

    private static final java.util.concurrent.ScheduledExecutorService FIM_SCHED =
        java.util.concurrent.Executors.newScheduledThreadPool(2,
            new java.util.concurrent.ThreadFactory() {
                public Thread newThread(Runnable r) {
                    Thread t = new Thread(r, "fim-de-fase");
                    t.setDaemon(true);
                    return t;
                }
            });

    /** identifica a partida corrente; muda a cada start e invalida timers pendentes */
    private volatile int matchId = 0;

    // ---- Deteccao de BOSS por mapa ----------------------------------------
    // Cada mapa tem seus proprios tipos de monstro: o mapa 0 (treino) usa
    // typ 102 para o boss e typ 11 para o gatekeeper; o mapa 5 usa typs
    // 21/23/24/25 nos comuns e typ 4 no unico monstro especial (num mais alto).
    // Nao ha tabela de monstros por mapa nos arquivos do cliente que eu tenha
    // conseguido decodificar (dungeon.bin so tem nomes; p_monai.bin e opaco),
    // entao mantemos um mapa conhecido aqui e crescemos conforme testamos.
    // Chave = mapa, valor = typ do boss.
    // ================= Mecanica de fase POR DUNGEON =================
    // Cada PAR de mapas compartilha um dungeon (campoA = ((mapa-3)/2)*2, confirmado
    // com 5 pontos reais: mapas 3/4->0, 5/6->2, 9->6). O mecanismo, provado na
    // captura da vitoria real do mapa 6 (_setup/captura-mapa6-vitoria.log):
    //  1. o jogador mata os monstros comuns;
    //  2. ao matar o GATEKEEPER/boss do dungeon, o servidor manda uma RAJADA de
    //     habilitacao e os typ-82 (estruturas/mini-bosses) MORREM SOZINHOS em lote
    //     ("matar o boss faz os outros morrerem" -- o Bruno estava certo);
    //  3. quando o total de monstros do dungeon morre, o servidor manda o resultado
    //     (~5,5s depois) e o cliente mostra VICTORY.
    // Tabelas derivadas das capturas reais; dungeons novos: jogar 1x no real e anotar.
    private static final java.util.Map MONSTROS_POR_DUNGEON = new java.util.HashMap();
    private static final java.util.Map GATEKEEPER_POR_DUNGEON = new java.util.HashMap();
    static {
        MONSTROS_POR_DUNGEON.put(new Integer(0), new Integer(38));   // treino/mapas 3-4
        MONSTROS_POR_DUNGEON.put(new Integer(2), new Integer(29));   // mapas 5-6
        GATEKEEPER_POR_DUNGEON.put(new Integer(0), new Integer(11)); // typ 11
        GATEKEEPER_POR_DUNGEON.put(new Integer(2), new Integer(4));  // typ 4
        carregaDungeons();   // dungeons aprendidos jogando (sobrescrevem/estendem)
    }

    /** payload do 232F que abre a rajada, por dungeon (capturado). */
    private static final byte[] B232F_D0 = {(byte)0x23,(byte)0x2F,(byte)0x04,(byte)0x00,
        (byte)0x00,(byte)0x00,(byte)0x28,(byte)0x12};
    private static final byte[] B232F_D2 = {(byte)0x23,(byte)0x2F,(byte)0x04,(byte)0x00,
        (byte)0x00,(byte)0x00,(byte)0x28,(byte)0x16};



    /** Rede de seguranca: se nenhum kill chegar por este tempo e ja houver kills
     *  suficientes, conclui assim mesmo -- assim nenhum mapa fica preso para sempre
     *  so porque ainda nao sabemos qual e' o boss dele. */
    // Conclusao por INATIVIDADE: quando o mapa esta limpo (todos os monstros mortos
    // pelo cliente), nao chega mais kill nenhum. A maior pausa entre kills durante o
    // jogo real medida foi 6,6s; 12s de silencio = mapa limpo com folga. Ai mandamos
    // o resultado -> o cliente ja tem 0 vivos -> VICTORY. Funciona em QUALQUER mapa
    // sem precisar saber a contagem de monstros de cada um.
    private static final int IDLE_CHECK_MS    = 2000;
    private static final int IDLE_MIN_KILLS   = 5;

    // ================= APRENDIZADO AUTOMATICO DE DUNGEON =================
    // Dungeon sem contagem conhecida entra em MODO APRENDIZADO, jogado no NOSSO
    // servidor (sem precisar do cliente original):
    //   1. o jogador mata o que consegue;
    //   2. ficou IDLE_DESTRAVA_MS parado -> mandamos a rajada (os typ-82/estruturas
    //      destravam e morrem), permitindo terminar o mapa;
    //   3. ficou IDLE_APRENDE_MS parado DEPOIS da rajada -> concluimos com VITORIA e
    //      GRAVAMOS a contagem daquele dungeon em dungeons.txt.
    // Da proxima vez o dungeon ja tem contagem exata e conclui na hora do ultimo kill.
    private static final int IDLE_DESTRAVA_MS = 15000;
    private static final int IDLE_APRENDE_MS  = 15000;

    private static final String ARQ_DUNGEONS = "dungeons.txt";
    private volatile boolean rajadaEnviada = false;
    /** typ do ultimo monstro morto -- vira o gatekeeper aprendido quando a rajada e' necessaria. */
    private volatile int ultimoTypMorto = -1;

    /** Carrega os dungeons ja aprendidos (dungeon=N monstros=M gatekeeper=T por linha). */
    private static void carregaDungeons()
    {
        java.io.BufferedReader br = null;
        try {
            java.io.File f = new java.io.File(ARQ_DUNGEONS);
            if (!f.exists()) return;
            br = new java.io.BufferedReader(new java.io.FileReader(f));
            String ln;
            while ((ln = br.readLine()) != null)
            {
                ln = ln.trim();
                if (ln.length() == 0 || ln.charAt(0) == '#') continue;
                String[] p = ln.split("[ \t]+");
                int dg = -1, mons = -1, gk = -1;
                for (int i = 0; i < p.length; i++)
                {
                    int eq = p[i].indexOf('=');
                    if (eq < 0) continue;
                    String k = p[i].substring(0, eq), v = p[i].substring(eq + 1);
                    try {
                        if (k.equals("dungeon")) dg = Integer.parseInt(v);
                        else if (k.equals("monstros")) mons = Integer.parseInt(v);
                        else if (k.equals("gatekeeper")) gk = Integer.parseInt(v);
                    } catch (Exception e) { }
                }
                if (dg >= 0 && mons > 0) MONSTROS_POR_DUNGEON.put(new Integer(dg), new Integer(mons));
                if (dg >= 0 && gk > 0)   GATEKEEPER_POR_DUNGEON.put(new Integer(dg), new Integer(gk));
            }
            Dump.line("[DUNGEON] " + ARQ_DUNGEONS + " carregado (" + MONSTROS_POR_DUNGEON.size() + " dungeons)");
        } catch (Exception e) { Dump.trace("carregaDungeons", e); }
        finally { try { if (br != null) br.close(); } catch (Exception e) { } }
    }

    /** Grava o que aprendemos, para valer nas proximas partidas e apos reiniciar. */
    private static synchronized void gravaDungeon(int dg, int monstros)
    {
        MONSTROS_POR_DUNGEON.put(new Integer(dg), new Integer(monstros));
        java.io.PrintWriter pw = null;
        try {
            pw = new java.io.PrintWriter(new java.io.FileWriter(ARQ_DUNGEONS));
            pw.println("# dungeon=<id>  monstros=<total>  gatekeeper=<typ>");
            pw.println("# aprendido automaticamente jogando; editar a mao se precisar");
            java.util.Iterator it = MONSTROS_POR_DUNGEON.keySet().iterator();
            while (it.hasNext())
            {
                Integer k = (Integer) it.next();
                Object gk = GATEKEEPER_POR_DUNGEON.get(k);
                pw.println("dungeon=" + k + "  monstros=" + MONSTROS_POR_DUNGEON.get(k)
                           + (gk != null ? ("  gatekeeper=" + gk) : ""));
            }
            Dump.line("[DUNGEON] aprendido: dungeon " + dg + " tem " + monstros
                      + " monstros -- gravado em " + ARQ_DUNGEONS);
        } catch (Exception e) { Dump.trace("gravaDungeon", e); }
        finally { if (pw != null) pw.close(); }
    }

    private volatile long ultimoKillMs = 0;
    private volatile boolean faseConcluida = false;

    // ---- Caixas de drop no chao -------------------------------------------
    // Formato real (capturado): a morte do monstro vai no 252F como
    //   [01 00][num u32][k u16][handle u16]
    // com k=1 e um "handle" quando ha drop. O cliente desenha a caixa e, ao
    // coletar, manda 3C2B [sala u16][handle_lo u8][handle_hi u8]; o servidor
    // responde 232F com o mesmo handle. Aqui guardamos handle -> itemid ate a
    // coleta, e so entao o item entra no inventario.
    private final java.util.Map caixas = new java.util.HashMap();  // handle -> Integer(itemid)
    private int proximoHandle = 0x01;

    /** Maior "num" de monstro que o cliente ja reportou nesta partida. Serve para
     *  saber ate onde varrer quando o boss morre e os vivos precisam morrer junto. */
    private volatile int maxNumVisto = 0;

    /** Chance de um monstro comum largar caixa (o boss larga sempre). */
    private static final int CHANCE_DROP_PCT = 22;


    /** Monta o pacote 1F2F (305 bytes) com o level/exp REAIS do jogador. */
    private static byte[] build1F2F(int level, int exp, int campoA)
    {
        byte[] p = new byte[4 + TPL_1F2F.length];
        p[0] = (byte)0x1F; p[1] = (byte)0x2F;
        p[2] = (byte)0x2D; p[3] = (byte)0x01;              // len = 0x012D = 301
        System.arraycopy(TPL_1F2F, 0, p, 4, TPL_1F2F.length);
        putLE(p, 4 + 8,   level, 2);                       // level u16
        putLE(p, 4 + 10,  exp,   4);                       // exp   u32
        putLE(p, 4 + 110, level, 2);                       // 2o campo que vale o level nas 2 capturas
        // off118 e' DEPENDENTE DO DUNGEON: vitoria real do mapa 4 (campoA 0) tem 8,
        // a do mapa 6 (campoA 2) tem 10 => off118 = campoA + 8. Mandar o valor do
        // template (8) em outro dungeon fazia o cliente REJEITAR o resultado -> DEFEAT
        // mesmo com o mapa 100% limpo.
        putLE(p, 4 + 118, campoA + 8, 2);
        return p;
    }

    /** Mesma formula do 0B2B: pares de mapas compartilham dungeon (3/4->0, 5/6->2, 9->6). */
    private int campoADoMapa()
    {
        int c = ((this.roommap - 3) / 2) * 2;
        return c < 0 ? 0 : c;
    }

    /** Escreve bytes crus pegando o writeLock da conexao (senao o heartbeat corrompe o stream). */
    private static void sendRawLocked(PrintWriter w, byte[] raw)
    {
        try {
            String s = new String(raw, "ISO8859-1");
            Object lock = ChannelServerConnection.WRITE_LOCKS.get(w);
            if (lock == null) lock = w;
            synchronized (lock) { w.write(s); w.flush(); }
        } catch (Exception e) { Dump.trace("sendRawLocked", e); }
    }

    /** Agenda com guarda de Throwable: uma excecao nao pode matar a thread do scheduler. */
    private static void agenda(final Runnable r, int delayMs)
    {
        FIM_SCHED.schedule(new Runnable() {
            public void run() { try { r.run(); } catch (Throwable t) { Dump.trace("fim-de-fase", t); } }
        }, delayMs, java.util.concurrent.TimeUnit.MILLISECONDS);
    }

    /** So envia se o jogador ainda esta na MESMA partida e no MESMO socket. */
    private boolean aindaVale(int myMatch, int i, PrintWriter w)
    {
        return w != null && this.matchId == myMatch && this.roomsocks[i] == w;
    }

    /** Encerra a fase uma unica vez (protege contra boss + watchdog disparando juntos). */
    private synchronized void concluirFase()
    {
        if (this.faseConcluida) return;
        this.faseConcluida = true;
        for (int i = 0; i < this.monster.length; i++) this.monster[i] = -1;
        sendResult();
        for (int i = 0; i < 8; i++) this.killcount[i] = 0;
    }

    /** Rede de seguranca: conclui a fase se o jogador parou de matar ha bastante tempo.
     *  Evita que um mapa cujo boss ainda nao mapeamos fique preso para sempre. */
    private void armarWatchdogFase()
    {
        // So atua em dungeon AINDA NAO APRENDIDO. Se ja sabemos a contagem, a
        // conclusao vem exata na hora do ultimo kill (monsterKilled) e este
        // vigia nao faz nada.
        final int myMatch = this.matchId;
        agenda(new Runnable() { public void run() {
            if (Room.this.matchId != myMatch || Room.this.faseConcluida) return;
            int dg = Room.this.campoADoMapa();
            if (MONSTROS_POR_DUNGEON.get(new Integer(dg)) != null) return;  // ja aprendido
            long parado = System.currentTimeMillis() - Room.this.ultimoKillMs;
            if (Room.this.totalKills >= IDLE_MIN_KILLS)
            {
                if (!Room.this.rajadaEnviada && parado >= IDLE_DESTRAVA_MS)
                {
                    Room.this.rajadaEnviada = true;
                    // O monstro morto logo antes de travar E' o gatekeeper deste dungeon:
                    // aprendemos junto, para as proximas partidas a rajada sair na hora
                    // dele morrer (sem os 15s de espera).
                    if (Room.this.ultimoTypMorto > 0)
                        GATEKEEPER_POR_DUNGEON.put(new Integer(dg), new Integer(Room.this.ultimoTypMorto));
                    Room.this.sendRawAll(REAL_BOSS_BURST);
                    Dump.line("[APRENDIZADO] dungeon " + dg + ": " + Room.this.totalKills
                              + " kills e " + parado + "ms parado -> rajada enviada"
                              + " (gatekeeper aprendido: typ " + Room.this.ultimoTypMorto
                              + "; as estruturas devem destravar, termine o mapa)");
                }
                else if (Room.this.rajadaEnviada && parado >= IDLE_APRENDE_MS)
                {
                    Dump.line("[APRENDIZADO] dungeon " + dg + " concluido com "
                              + Room.this.totalKills + " monstros -> VITORIA");
                    gravaDungeon(dg, Room.this.totalKills);
                    Room.this.concluirFase();
                    return;
                }
            }
            armarWatchdogFase();   // segue vigiando
        }}, IDLE_CHECK_MS);
    }

    /** Fim de fase: 1F2F (abre o resultado) -> 6 s -> 2A2F (encerra) -> 4A2F (volta a sala). */
    private void sendResult()
    {
        final int myMatch = this.matchId;
        final PrintWriter[] socks = new PrintWriter[8];
        final byte[][] pkts = new byte[8][];
        final byte[][] invPkts = new byte[8][];
        for (int i = 0; i < 8; i++)
        {
            if (this.roomsocks[i] == null || this.bot[i] == null) continue;

            // Recompensa da partida ANTES de montar o 1F2F, para a tela de resultado
            // ja mostrar level/exp atualizados. Sem isso o exp ficava sempre 0 no banco
            // (nao existia nenhum caminho que creditasse exp).
            int expGanha = EXP_BASE_FASE + (this.killcount[i] * EXP_POR_KILL);
            int gigasGanhos = GIGAS_BASE_FASE + (this.killcount[i] * GIGAS_POR_KILL);
            int subiu = this.bot[i].addExp(expGanha);
            this.bot[i].setGigas(this.bot[i].getGigas() + gigasGanhos);
            // slot que o drop vai ocupar (mesma varredura do slotAvaible), capturado
            // ANTES: o cliente so mostra o item se receber o 402E-13 daquele slot.
            int dropSlot = -1;
            for (int s = 0; s < 10; s++)
                if (this.bot[i].getInvent(s) == 0) { dropSlot = s; break; }
            int drop = this.bot[i].concederDrop();
            Dump.line("[FASE] " + this.roomplayer[i] + ": +" + expGanha + " exp, +" + gigasGanhos
                    + " gigas, kills=" + this.killcount[i]
                    + (drop > 0 ? (", DROP item " + drop) : ", sem drop (inventario cheio?)")
                    + (subiu > 0 ? (" -- SUBIU " + subiu + " nivel(is) -> " + this.bot[i].getLevel()) : ""));

            socks[i] = this.roomsocks[i];
            pkts[i]  = build1F2F(this.bot[i].getLevel(), this.bot[i].getExp(), campoADoMapa());

            // Inventario atualizado (com o drop) junto do resultado, senao o item so
            // aparece no proximo login. Mesmo pacote que a compra usa para refrescar.
            if (drop > 0 && dropSlot >= 0)
            {
                try {
                    // 402E-13 (atualiza O SLOT na GUI) + EA2E (lista completa).
                    // So o EA2E nao bastava: o item ficava no banco mas invisivel.
                    byte[] c402 = new byte[17];
                    c402[0]=(byte)0x40; c402[1]=(byte)0x2E; c402[2]=(byte)0x0D; c402[3]=(byte)0x00;
                    c402[4]=(byte)0x01; c402[5]=(byte)0x00; c402[6]=(byte)0x01; c402[7]=(byte)dropSlot;
                    putLE(c402, 8, drop, 4);      // itemid
                    putLE(c402, 12, 0, 4);        // qty
                    c402[16]=(byte)0x00;          // flag
                    Packet inv = this.bot[i].getInventPacket(0xEA);
                    byte[] ea = (inv.getHeader() + inv.getPacket()).getBytes("ISO8859-1");
                    byte[] junto = new byte[c402.length + ea.length];
                    System.arraycopy(c402, 0, junto, 0, c402.length);
                    System.arraycopy(ea, 0, junto, c402.length, ea.length);
                    invPkts[i] = junto;
                } catch (Exception e) { Dump.trace("inv drop", e); }
            }
        }

        agenda(new Runnable() { public void run() {
            for (int i = 0; i < 8; i++)
                if (aindaVale(myMatch, i, socks[i]))
                {
                    sendRawLocked(socks[i], pkts[i]);
                    if (invPkts[i] != null) sendRawLocked(socks[i], invPkts[i]);
                }
            Dump.line("[FASE] 1F2F enviado (t+" + DELAY_1F2F + "ms) -- resultado deve aparecer");
        }}, DELAY_1F2F);

        agenda(new Runnable() { public void run() {
            for (int i = 0; i < 8; i++)
                if (aindaVale(myMatch, i, socks[i])) sendRawLocked(socks[i], PKT_2A2F);
            Dump.line("[FASE] 2A2F enviado (+" + DELAY_2A2F + "ms) -- encerra a fase");
        }}, DELAY_1F2F + DELAY_2A2F);

        agenda(new Runnable() { public void run() {
            for (int i = 0; i < 8; i++)
                if (aindaVale(myMatch, i, socks[i])) sendRawLocked(socks[i], PKT_4A2F);
            Dump.line("[FASE] 4A2F enviado -- volta para a sala");
        }}, DELAY_1F2F + DELAY_2A2F + DELAY_4A2F);
    }

    private int[] roomnum = new int[2];
    private byte roomtyp = -1;
    private String roomname = new String();
    private String roompass = new String();
    private String roomowner = new String();
    private int roomlevel = -1;
    private volatile byte roomstatus = 1;
    private int roommap = -1;
    private String roomip = new String();
    private String[] roomplayer = new String[8];
    private PrintWriter[] roomsocks = new PrintWriter[8];
    private byte[][] roomips = new byte[8][4];
    private BotClass[] bot = new BotClass[8];
    private int[] roomposi = new int[8];
    private int[] roomid = new int[8];
    private int[] roomport = new int[8];
    private boolean[] roomready = new boolean[8];
    private boolean[] roomreadytoplay = new boolean[8];
    private SQLDatabase sql;
    private boolean[] dead = new boolean[8];
    private int[] killcount = new int[8];
    private int totalKills = 0; // monstros distintos mortos na partida atual
    private int[] monster;
    private Sector sector;
    private int lala = 0;
    private int[] items;

    public Room(int[] rnum, String rname, String rpass, int rlvl, String rowner, String rip, PrintWriter osock, BotClass _bot, SQLDatabase _sql)
    {
        try
        {
            this.sql = _sql;
            this.roomnum = rnum;
            this.roomname = rname;
            this.roompass = rpass;
            this.roomlevel = rlvl;
            this.roomowner = rowner;
            this.roomip = rip;
            this.roomplayer[0] = rowner;
            this.roomsocks[0] = osock;
            this.bot[0] = _bot;
            this.roomport[0] = 0;
            this.roomposi[0] = 0x70;
            this.roomid[0] = 0;
            this.roomready[0] = true;
            this.roomreadytoplay[0] = false;

            String[] ip = rip.split("\\.");
            for (int i = 0; i < 4; i++)
            {
                this.roomips[0][i] = (byte) Integer.parseInt(ip[i]);
            }

            switch (roomnum[0])
            {
                case 0:
                    this.roomtyp = 2;
                    this.sector = new Sector();
                    break;

                case 1:
                    this.roomtyp = 0;
                    break;

                case 2:
                    this.roomtyp = 3;
                    break;
            }

            sql.doupdate("INSERT INTO `rooms` (`ip`) VALUES ('" + this.roomip + "')");

            Packet pack = new Packet();
            pack.addHeader((byte) 0xEE, (byte) 0x2E);
            pack.addPacketHead((byte) 0x01, (byte) 0x00);
            pack.addByte((byte) (this.roomnum[1] + 89));
            switch (this.roomnum[0])
            {
                case 0:
                    pack.addByte((byte) 0x02);
                    break;

                case 1:
                    pack.addByte((byte) 0x00);
                    break;

                case 2:
                    pack.addByte((byte) 0x03);
                    break;

            }
            String[] aip = this.roomip.split("\\.");
            pack.addByte4((byte) Integer.parseInt(aip[0]),
                    (byte) Integer.parseInt(aip[1]),
                    (byte) Integer.parseInt(aip[2]),
                    (byte) Integer.parseInt(aip[3]));

            writeRoomPlayer(0, pack);
            pack.clean();

            // Cliente Ohka: a porta P2P vem via VIRTUAL_IP (472B) por TCP, nao pelo UDP 11011
            // de 2009. Aqui apenas tenta ler uma vez (sem bloquear) - a porta pode ser 0,
            // resolvida na hora de iniciar a partida. O loop original travava a conexao.
            ResultSet rs = sql.doquery("SELECT `port` FROM `rooms` WHERE `ip`='" + this.roomip + "'");
            try { if (rs != null && rs.next()) this.roomport[0] = rs.getInt("port"); } catch (Exception ex) {}




            pack.addHeader((byte) 0x4A, (byte) 0x2F);
            pack.addByte4((byte) 0x01, (byte) 0x00, (byte) 0x00, (byte) 0x00);
            writeRoomPlayer(0, pack);
            pack.clean();
            this.roommap = 0;

            pack.addHeader((byte) 0x39, (byte) 0x27);
            pack.addInt(7033, 2, true);
            for (int i = 0; i < 7; i++)
            {

                pack.addByte2((byte) 0x00, (byte) 0x00);
            }
            writeRoomPlayer(0, pack);

        } catch (Exception e)
        {
        }
    }

    public int getNativeNumber()
    {
        return (roomnum[0] == 0 ? 600 : roomnum[0] == 2 ? 1200 : 0) + roomnum[1] + 1;
    }

    public boolean isEmpty()
    {
        if (this.roomowner.equals(""))
        {
            return true;
        }
        else
        {
            return false;
        }
    }

    public boolean removePlayer(String player)
    {
        int slot = getSlot(player);
        int a = 0;
        boolean setowner = false;
        for (int i = 0; i < 8; ++i)
        {
            if (this.roomplayer[i] != null && this.roomplayer[i].equals(player))
            {
                if (this.roomowner.equals(player))
                {
                    setowner = true;
                }
                writeRoomPlayer(i, getQuitPacket(slot));
                this.roomplayer[i] = "";
                this.roomsocks[i] = null;
                this.roomready[i] = false;
                this.roomposi[i] = 0;
                this.bot[i] = null;
                this.roomport[i] = -1;
                this.roomid[i] = -1;

                for (int i2 = 0; i2 < 4; ++i2)
                {
                    this.roomips[i][i2] = 0;
                }
            }
            else
            {
                if (this.roomsocks[i] == null)
                {
                    ++a;
                }
            }
        }
        if (a >= 7)
        {
            return true;
        }
        else
        {
            if (!setowner)
            {
                writeRoomAll(getQuitPacket(slot));
                return false;
            }
            for (int i = 0; i < 8; ++i)
            {
                if (this.roomplayer[i] != null && !this.roomplayer[i].equals(""))
                {
                    this.roomowner = this.roomplayer[i];
                    this.roomposi[i] = 0x70;
                    writeRoomAll(getQuitPacket(slot));
                    return false;
                }
            }
        }
        return true;
    }

    public String getName()
    {
        return this.roomname;
    }

    public String getPass()
    {
        return this.roompass;
    }

    public int getLevel()
    {
        return this.roomlevel;
    }

    public int getStatus()
    {
        return this.roomstatus;
    }

    public String getOwner()
    {
        return this.roomowner;
    }

    public int getMap()
    {
        return this.roommap;
    }

    public void setMap(int map)
    {
        this.roommap = map;
        Packet packet = new Packet();
        packet.addHeader((byte) 0x4A, (byte) 0x2F);
        packet.addPacketHead((byte) 0x01, (byte) 0x00);
        packet.addInt(map, 2, false);
        writeRoomAll(packet);
    }

    protected void writeRoomAll(Packet pack)
    {
        for (int i = 0; i < 8; i++)
        {
            Packet packet = pack;
            if (this.roomsocks[i] != null)
            {
                this.roomsocks[i].write(packet.getHeader() + packet.getPacket());
                this.roomsocks[i].flush();
            }
        }
    }

    protected void writeRoomAllExcept(int num, Packet packet)
    {
        for (int i = 0; i < 8; i++)
        {
            if (this.roomsocks[i] != null && i != num)
            {
                this.roomsocks[i].write(packet.getHeader() + packet.getPacket());
                this.roomsocks[i].flush();
            }
        }
    }

    protected void writeRoomPlayer(int num, Packet packet)
    {
        this.roomsocks[num].write(packet.getHeader() + packet.getPacket());
        this.roomsocks[num].flush();
    }

    public void startRoom()
    {
        for (int i = 0; i < 8; i++)
        {
            if (this.roomsocks[i] != null && !this.roomready[i])
            {
                for (int i2=0; i2<8; i2++)
                    this.killcount[i2] = 0;
                return;  // (removido o F3 2E que crashava o Ohka)
            }
        }

        this.roomstatus = 3;

        // O template 0x3927 renderiza o MAPA 0 (treinamento), o unico com tabela de
        // monstros no emulador. Carregamos os monstros do mapa 0 para bater com o que o
        // cliente mostra -- assim TODOS os monstros morrem. Outros mapas precisam de suas
        // proprias tabelas de monstro (dado a extrair do cliente) para funcionar.
        // O cliente indexa monstros por "num" que pode passar de 37 (ex.: area do
        // boss). Em vez de depender do indice, mantemos um array grande com TODOS
        // vivos e contamos kills distintos ate atingir o total do mapa (Mapmon).
        sector.getMapMonster(0);              // seta sector.Mapmon = 38
        if (sector.Mapmon <= 0) sector.Mapmon = 38;
        this.monster = new int[256];
        for (int m = 0; m < this.monster.length; m++) this.monster[m] = 1; // 1 = vivo
        this.totalKills = 0;
        this.matchId++;   // invalida timers de fim de fase da partida anterior
        this.faseConcluida = false;
        this.rajadaEnviada = false;
        this.ultimoTypMorto = -1;
        this.caixas.clear();
        this.maxNumVisto = 0;
        this.ultimoKillMs = System.currentTimeMillis();
        armarWatchdogFase();   // so age em dungeon ainda nao aprendido
        // NAO enviamos o F3 2E aqui: ele faz o cliente Ohka crashar. O pacote de start
        // (0x3927) e enviado pelo handler do 0B2B em ChannelServerConnection.
    }

    public void readyToPlay(String name)
    {
        for (int i = 0; i<8; i++)
        {
            if (this.roomsocks[i] != null && this.roomplayer[i].equals(name))
            {
                roomreadytoplay[i] = true;
                checkStart();
                return;
            }
        }
    }

    private void checkStart()
    {
        for (int i = 0; i<8; i++)
            if (this.roomsocks[i] != null && !roomreadytoplay[i])
                return;

        Packet packet = new Packet();
        packet.addHeader((byte) 0x24, (byte) 0x2F);
        packet.addByte((byte) 0xCC);
        writeRoomAll(packet);
    }


    public Packet addPlayer(String player, String pass, String rip, PrintWriter socks, BotClass botc)
    {
        try {
        if (!this.roompass.equals(pass)) //wrong pass
        {
            Packet packet = new Packet();
            packet.addHeader((byte) 0x28, (byte) 0x2F);
            packet.addByte2((byte) 0x00, (byte) 0x3E);
            return packet;
        }
        if (this.roomstatus == 3) //already starten
        {
            Packet packet = new Packet();
            packet.addHeader((byte) 0x28, (byte) 0x2F);
            packet.addByte2((byte) 0x00, (byte) 0x3B);
            return packet;
        }
        for (int i = 0; i < 8; i++)
        {
            if (this.roomsocks[i] == null)
            {
                sql.doupdate("INSERT INTO `rooms` (`ip`) VALUES ('" + rip + "')");
                this.roomplayer[i] = player;
                this.bot[i] = botc;
                this.roomposi[i] = 0x50;

                this.roomport[i] = 0;
                this.roomid[i] = i;
                this.roomreadytoplay[i] = false;

                this.roomready[i] = false;

                String[] ip = rip.split("\\.");
                for (int i2 = 0; i2 < 4; i2++)
                {
                    this.roomips[i][i2] = (byte) Integer.parseInt(ip[i2]);
                }
                


                Packet packet = new Packet();
                packet.addHeader((byte) 0x29, (byte) 0x27);
                packet.addString(generateUserPack(i));
                this.writeRoomAll(packet);
                this.roomsocks[i] = socks;

                return getRoomPacket();
            }
        }
        Packet packet = new Packet();
        packet.addHeader((byte) 0x28, (byte) 0x2F);
        packet.addByte2((byte) 0x00, (byte) 0x50);
        return packet;
        } catch (Exception e){

        }
        return null;
    }

    public void isConnected(String name, int port)
    {
        for (int i = 0; i < 8; i++)
        {
            if (this.roomplayer[i].equals(name))
            {
                this.roomport[i] = port;
                this.writeRoomAll(this.getConnectedPacket());
                return;
            }
        }

    }

    private String generateUserPack(int num)
    {
        Packet packet = new Packet();
        packet.addInt(this.bot[num].getLevel(), 2, false);
        int[] equip = this.bot[num].getEquipAll();
        for (int i = 0; i < 19; i++)
        {
            packet.addInt(equip[i], 4, false);
        }
        packet.addByte2((byte) 0x02, (byte) 0x00);
        packet.addByte2((byte) (this.roomnum[1]), (byte) this.roomid[num]);

        for (int i = 0; i < 4; i++)
        {
            packet.addByte(this.roomips[num][i]);
        }

        for (int i = 0; i < 2; i++)
        {
            packet.addByte4((byte) 0x00, (byte) 0x00, (byte) 0x00, (byte) 0x00);
        }
        packet.addByte2((byte) 0x00, (byte) 0x00);

        if (num == 0)
        //packet.addByte2((byte)27, (byte)(this.roomid[num]+161));
        {
            packet.addInt(this.roomport[num], 2, true);
        }
        else
        {
            packet.addByte2((byte) 0x00, (byte) 0x00);
        }

        for (int i = 0; i < 4; i++)
        {
            packet.addByte(this.roomips[num][i]);
        }

        for (int i = 0; i < 5; i++)
        {
            packet.addByte2((byte) 0x00, (byte) 0x00);
        }

        packet.addByte((byte) this.roomposi[num]);


        for (int i = 0; i < 5; i++)
        {
            packet.addByte4((byte) 0x00, (byte) 0x00, (byte) 0x00, (byte) 0x00);
        }

        packet.addInt(bot[num].getAttMin()+bot[num].getAttMinB(), 2, false);
        packet.addInt(bot[num].getAttMax()+bot[num].getAttMaxB(), 2, false);
        packet.addInt(bot[num].getAttMinTrans()+bot[num].getAttMinTransB(), 2, false);
        packet.addInt(bot[num].getAttMaxTrans()+bot[num].getAttMaxTransB(), 2, false);
        packet.addInt(bot[num].getHp()+bot[num].getHpB(), 2, false);
        packet.addInt(0, 2, false);
        packet.addInt(bot[num].getTransGauge()+bot[num].getTransGaugeB(), 2, false);
        packet.addInt(bot[num].getCrit()+bot[num].getCritB(), 2, false);
        packet.addInt(bot[num].getEvade()+bot[num].getEvadeB(), 2, false);
        packet.addInt(bot[num].getSpecialTrans()+bot[num].getSpecialTransB(), 2, false);
        packet.addInt(bot[num].getSpeed()+bot[num].getSpeedB(), 2, false);
        packet.addInt(bot[num].getTransDef()+bot[num].getTransDefB(), 2, false);
        packet.addInt(bot[num].getTransBotAtt()+bot[num].getTransBotAttB(), 2, false);
        packet.addInt(bot[num].getTransSpeed()+bot[num].getTransSpeedB(), 2, false);
        packet.addInt(bot[num].getRangeAtt()+bot[num].getRangeAttB(), 2, false);
        packet.addInt(bot[num].getLuk()+bot[num].getLukB(), 2, false);
        packet.addInt(bot[num].getBot(), 2, false);

        packet.addByte((byte) num);
        packet.addByte4((byte) 0x00, (byte) 0x00, (byte) 0x00, (byte) 0x00);

        String name = this.roomplayer[num];

        byte[] nullbyteb =
        {
            0x00
        };
        String nullbyte = new String(nullbyteb);

        while (name.length() != 15)
        {
            name += nullbyte;
        }

        packet.addString(name);

        for (int i = 0; i < 21; i++)
        {
            packet.addByte((byte) 0x00);
        }

        return packet.getPacket();

    }

    private Packet getRoomPacket()
    {
        Packet packet = new Packet();
        packet.addHeader((byte) 0x28, (byte) 0x2F);
        packet.addPacketHead((byte) 0x01, (byte) 0x00);
        for (int i = 0; i < 8; i++)
        {
            if (this.roomsocks[i] != null)
            {
                packet.addString(this.generateUserPack(i));
            }
            else
            {
                for (int z = 0; z < 52; z++)
                {
                    packet.addByte4((byte) 0x00, (byte) 0x00, (byte) 0x00, (byte) 0x00);
                }
            }
        }
        packet.addByte2((byte) (this.roomnum[1] + 89), this.roomtyp);
        String cname = this.roomname;

        byte[] nullbyteb =
        {
            0x00
        };
        String nullbyte = new String(nullbyteb);

        while (cname.length() != 38)
        {
            cname += nullbyte;
        }

        packet.addString(cname);
        packet.addByte2((byte) this.roomtyp, (byte) 0x08);
        packet.addByte2((byte) 0x01, (byte) 0x00);
        packet.addByte2((byte) 0x00, (byte) 0x00);
        packet.addByte((byte) 0x00); //key
        packet.addByte2((byte) 0x00, (byte) 0x00);

        //16 --- locked
        return packet;
    }

    public int getSlot(String user)
    {
        for (int i = 0; i < 8; i++)
        {
            if (this.roomplayer[i].equals(user))
            {
                return i;
            }
        }
        return -1;
    }


    private Packet getQuitPacket(int slot)
    {
        Packet pack = new Packet();
        pack.addHeader((byte) 0x2E, (byte) 0x27);
        pack.addByte4((byte) 0x01, (byte) 0x00, (byte) slot, (byte) 0x01);
        for (int i = 0; i < 8; i++)
        {
            if (this.roomsocks[i] != null)
            {
                pack.addByte((byte) this.roomposi[i]);
            }
            else
            {
                pack.addByte((byte) 0x00);
            }
        }
        return pack;
    }

    public Packet getConnectedPacket()
    {
        Packet packet = new Packet();
        packet.addHeader((byte) 0x39, (byte) 0x27);
        for (int i = 0; i < 8; i++)
        {
            if (this.roomsocks[i] != null)
            {
                packet.addInt(this.roomport[i], 2, true);
            }
            else
            {
                packet.addByte2((byte) 0x00, (byte) 0x00);
            }
        }
        return packet;
    }

    public int getOwnerPort()
    {
        for (int i = 0; i < 8; i++)
        {
            if (this.roomplayer[i] != null && this.roomplayer[i].equals(this.roomowner))
            {
                return this.roomport[i];
            }
        }
        return -1;
    }

    public void changeStatus(int slot)
    {
        if (!this.roomready[slot])
        {
            this.roomready[slot] = true;
        }
        else
        {
            this.roomready[slot] = false;
        }

        Packet packet = new Packet();
        packet.addHeader((byte) 0x20, (byte) 0x2F);
        packet.addInt(slot, 2, false);
        packet.addByte4((byte) 0x00, (byte) 0x00, (byte) 0x01, (byte) 0x00);
        if (this.roomready[slot])
        {
            packet.addByte4((byte) 0x01, (byte) 0x00, (byte) 0x00, (byte) 0x00);
        }
        else
        {
            packet.addByte4((byte) 0x00, (byte) 0x00, (byte) 0x00, (byte) 0x00);
        }

        for (int i = 0; i < 8; i++)
        {
            if (this.roomsocks != null)
            {
                writeRoomPlayer(i, packet);
            }
        }

    }

    public void died(String name)
    {
        for (int i = 0; i<8; i++)
            if (this.roomsocks[i] != null && this.roomplayer[i].equals(name))
                this.dead[i] = true;
    }

    public void monsterKilled(int typ, int num, int killedby)
    {
        try {
        // A tabela getMapMonster(0) do emulador nao bate 100% com os monstros do cliente
        // Ohka (ex: Gamma = typ 6 onde a tabela tem typ 2). O cliente sabe o que matou,
        // entao aceitamos a morte de qualquer monstro ainda vivo, usando o typ do cliente.
        if (num >= 0 && num < this.monster.length && this.monster[num] != -1)
        {
            this.monster[num] = -1;
            this.totalKills++;
            this.killcount[killedby]++;
            Packet packet = new Packet();
            packet.addHeader((byte)0x25, (byte)0x2F);
            packet.addPacketHead((byte)0x01, (byte)0x00);
            packet.addInt(num, 2, false);
            packet.addByte2((byte)0x00, (byte)0x00);
            // Sorteia a caixa de drop (chance fixa por monstro; o boss nao e' mais
            // detectado por typ, entao usamos so a chance percentual).
            int itemCaixa = 0;
            if (this.bot[killedby] != null
                && (this.totalKills * 7919) % 100 < CHANCE_DROP_PCT)
            {
                itemCaixa = this.bot[killedby].sorteiaDrop();
            }
            if (itemCaixa > 0)
            {
                int hLo = this.proximoHandle++;
                if (this.proximoHandle > 0xFE) this.proximoHandle = 0x01;
                // byte alto = VISUAL do drop: 0x06 renderiza o RevivalPack (rebirth);
                // a caixa de item da captura real usa 0x56.
                int hHi = 0x56;
                this.caixas.put(new Integer((hLo << 8) | hHi), new Integer(itemCaixa));
                packet.addByte4((byte) 0x01, (byte) 0x00, (byte) hLo, (byte) hHi);
                Dump.line("[DROP] caixa no chao: item=" + itemCaixa
                          + " handle=" + hLo + "," + hHi);
            }
            else
                packet.addByte4((byte) 0x00, (byte) 0x00, (byte) 0x00, (byte) 0x00);



            writeRoomAll(packet);

            this.ultimoKillMs = System.currentTimeMillis();
            this.ultimoTypMorto = typ;
            if (num > this.maxNumVisto) this.maxNumVisto = num;

            // Gatekeeper do DUNGEON: ao morrer, mandamos a rajada de habilitacao e os
            // typ-82 morrem sozinhos no cliente (que reporta os kills em lote).
            int dg = campoADoMapa();
            Integer gk = (Integer) GATEKEEPER_POR_DUNGEON.get(new Integer(dg));
            if (gk != null && typ == gk.intValue())
            {
                byte[] b232 = (dg == 2) ? B232F_D2 : B232F_D0;
                byte[] resto = new byte[REAL_BOSS_BURST.length - 8];
                System.arraycopy(REAL_BOSS_BURST, 8, resto, 0, resto.length); // 4011+2A27
                byte[] rajada = new byte[b232.length + resto.length];
                System.arraycopy(b232, 0, rajada, 0, b232.length);
                System.arraycopy(resto, 0, rajada, b232.length, resto.length);
                sendRawAll(rajada);
                Dump.line("[BOSS] gatekeeper typ" + typ + " do dungeon " + dg
                          + " morto -> rajada de habilitacao enviada");
            }

            // Conclusao por CONTAGEM: quando o cliente mata o ultimo monstro do
            // dungeon, totalKills atinge o total -> VITORIA (cadencia igual ao real).
            Integer total = (Integer) MONSTROS_POR_DUNGEON.get(new Integer(campoADoMapa()));
            if (total != null)
            {
                if (this.totalKills >= total.intValue())
                {
                    Dump.line("[FASE] mapa " + this.roommap + " completo: "
                              + this.totalKills + "/" + total + " -> VITORIA");
                    concluirFase();
                }
            }
            else
            {
                // Mapa sem contagem conhecida: NAO concluimos (evita DEFEAT por concluir
                // com monstros vivos). Logamos o progresso para poder derivar o total
                // depois (jogar ate o fim uma vez e ver o maior totalKills).
                Dump.line("[FASE] dungeon " + campoADoMapa() + " (mapa " + this.roommap
                          + ") sem contagem conhecida (kills=" + this.totalKills
                          + ", maxNum=" + this.maxNumVisto
                          + ") -- adicionar em MONSTROS_POR_DUNGEON");
            }

        }
        } catch (Exception e){

        }
    }

    private void writeRoomMessage(String msg)
    {
        Packet packet = new Packet();
        packet.addHeader((byte)0x1A, (byte)0x27);
        packet.addByte4((byte)0x01, (byte)0x00, (byte)0x0F, (byte)0x00);
        packet.addByte2((byte)0x01, (byte)0x00);
        packet.addString("[Room] ");
        packet.addString(msg);
        packet.addByte((byte)0x00);
        writeRoomAll(packet);
    }

    public void useItem(String who, int typ, int num)
    {
        int slot = getSlot(who);
        // ACK da coleta (mesmo formato do real: 232F + o handle recebido)
        Packet packet = new Packet();
        packet.addHeader((byte)0x23, (byte)0x2F);
        packet.addInt(slot, 2, false);
        packet.addByte((byte)typ);
        packet.addByte((byte)num);
        writeRoomAll(packet);

        // Se esse handle era uma caixa nossa, o item entra no inventario AGORA.
        Integer chave = new Integer(((typ & 0xFF) << 8) | (num & 0xFF));
        Integer item = (Integer) this.caixas.remove(chave);
        if (item == null || slot < 0 || slot > 7 || this.bot[slot] == null) return;
        int itemid = item.intValue();
        int islot = this.bot[slot].entregaItem(itemid);
        if (islot < 0)
        {
            Dump.line("[DROP] " + who + " coletou item=" + itemid + " mas o inventario esta cheio");
            return;
        }
        Dump.line("[DROP] " + who + " coletou item=" + itemid + " -> slot " + islot);
        try {
            // Mesma dupla da compra: 402E-13 atualiza O SLOT na GUI, EA2E a lista.
            byte[] c402 = new byte[17];
            c402[0]=(byte)0x40; c402[1]=(byte)0x2E; c402[2]=(byte)0x0D; c402[3]=(byte)0x00;
            c402[4]=(byte)0x01; c402[5]=(byte)0x00; c402[6]=(byte)0x01; c402[7]=(byte)islot;
            putLE(c402, 8, itemid, 4);
            putLE(c402, 12, 0, 4);
            c402[16]=(byte)0x00;
            Packet inv = this.bot[slot].getInventPacket(0xEA);
            byte[] ea = (inv.getHeader() + inv.getPacket()).getBytes("ISO8859-1");
            byte[] junto = new byte[c402.length + ea.length];
            System.arraycopy(c402, 0, junto, 0, c402.length);
            System.arraycopy(ea, 0, junto, c402.length, ea.length);
            if (this.roomsocks[slot] != null) sendRawLocked(this.roomsocks[slot], junto);
        } catch (Exception e) { Dump.trace("drop coleta", e); }
    }
}
