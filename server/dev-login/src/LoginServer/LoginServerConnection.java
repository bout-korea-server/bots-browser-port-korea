/*
 * LoginServerConnection.java
 * Handler de login. Fala DOIS protocolos:
 *   - 2009 (cliente Acclaim original): "H<user>\0" e depois md5hex+"\0", em leituras separadas
 *   - Ohka   (cliente moderno):        pacote unico [id:2][len:2] + user(23) + senha(33) + trailer
 */

package LoginServer;

import java.security.*;
import java.net.*;
import java.io.*;
import java.sql.*;

public class LoginServerConnection extends Thread {

    /** id do pacote de login do cliente Ohka: 0x2AF8 (= 11000) */
    public static final int CMD_LOGIN = 0x2AF8;
    /** offset da senha dentro do payload (logo apos os 23 bytes de "H"+usuario) */
    public static final int OFF_PASS = 23;

    protected Socket socket;
    protected InputStream in;
    protected OutputStream out;
    protected LoginServer server;

    public String user;
    public String pass;
    public int LOGIN_ID;
    public String LOGIN_USERNAME;
    public String LOGIN_PASSWORD_PLAIN;
    public int LOGIN_BANNED;
    public int LOGIN_ALLOG;
    public int LOGIN_RESULT;
    public String LOGIN_RESULTSTR;

    public LoginServerConnection(Socket socket, LoginServer server) {
        this.socket = socket;
        this.server = server;
    }

    public SocketAddress getRemoteAddress() {
        return this.socket.getRemoteSocketAddress();
    }

    protected void debug(String msg) {
        Main.debug("LoginServerConnection (" + this.socket.getRemoteSocketAddress() + ")", msg);
    }

    // ---------------------------------------------------------------- leitura

    /** Le exatamente n bytes ou devolve null se o socket fechar antes. */
    private byte[] readFully(int n) throws IOException {
        byte[] b = new byte[n];
        int got = 0;
        while (got < n) {
            int r = in.read(b, got, n - got);
            if (r < 0) return null;
            got += r;
        }
        return b;
    }

    /** String terminada em NUL a partir de off, no maximo max bytes. */
    private static String cstring(byte[] b, int off, int max) {
        if (off >= b.length) return "";
        int end = off;
        int limit = Math.min(b.length, off + max);
        while (end < limit && b[end] != 0) end++;
        try {
            return new String(b, off, end - off, "ISO8859-1");
        } catch (Exception e) {
            return "";
        }
    }

    /** Protocolo antigo: le ate encontrar um byte 0. */
    private String readCString() throws IOException {
        StringBuffer sb = new StringBuffer();
        int c;
        while ((c = in.read()) > 0 && sb.length() < 300) {
            sb.append((char) (c & 0xFF));
        }
        if (c < 0 && sb.length() == 0) return null;
        return sb.toString();
    }

    // ---------------------------------------------------------------- escrita

    /** Escreve bytes crus. O PrintWriter original corrompia tudo acima de 0x7F. */
    private void send(byte[] header, byte[] body) throws IOException {
        out.write(header);
        out.write(body);
        out.flush();
    }

    // ------------------------------------------------------------ autenticacao

    public void CheckUser(String user) {
        try {
            ResultSet rs = Main.sql.doquery(
                    "SELECT * FROM bout_users WHERE username='" + user + "' LIMIT 1");
            while (rs.next()) {
                this.LOGIN_ID = rs.getInt("id");
                this.LOGIN_USERNAME = rs.getString("username");
                this.LOGIN_PASSWORD_PLAIN = rs.getString("password");
                this.LOGIN_BANNED = rs.getInt("banned");
                this.LOGIN_ALLOG = rs.getInt("online");
                this.LOGIN_RESULT = 0;
            }

            if (this.LOGIN_ID == 0) {
                this.LOGIN_RESULT = 1;
            } else if (!senhaConfere()) {
                this.LOGIN_RESULT = 2;
            } else if (this.LOGIN_BANNED == 1) {
                this.LOGIN_RESULT = 3;
            } else if (this.LOGIN_ALLOG == 1) {
                this.LOGIN_RESULT = 4;
            }
        } catch (Exception e) {
            debug("Erro (CheckUser): " + e);
            this.LOGIN_RESULT = 1;
        }
    }

    /** Aceita senha em texto puro (Ohka) ou md5 hex da senha do banco (cliente 2009). */
    private boolean senhaConfere() {
        if (this.pass == null || this.LOGIN_PASSWORD_PLAIN == null) return false;
        if (this.pass.equals(this.LOGIN_PASSWORD_PLAIN)) return true;
        String h = md5hash(this.LOGIN_PASSWORD_PLAIN);
        return h != null && this.pass.equalsIgnoreCase(h);
    }

    protected void doLogin() {
        try {
            CheckUser(this.user);
            byte[] body;
            switch (this.LOGIN_RESULT) {
                case 0:
                    updateaccount(this.user);
                    body = LoginServer.LOGIN_SUCCESSBYTE;
                    this.LOGIN_RESULTSTR = "Success";
                    break;
                case 2:
                    body = LoginServer.LOGIN_INCPASSBYTE;
                    this.LOGIN_RESULTSTR = "Senha incorreta";
                    break;
                case 3:
                    body = LoginServer.LOGIN_BANUSERBYTE;
                    this.LOGIN_RESULTSTR = "Usuario banido";
                    break;
                case 4:
                    body = LoginServer.LOGIN_ALREADYLOGGEDIN;
                    this.LOGIN_RESULTSTR = "Ja esta logado";
                    break;
                case 1:
                default:
                    body = LoginServer.LOGIN_INCUSERBYTE;
                    this.LOGIN_RESULTSTR = "Usuario inexistente";
                    break;
            }
            send(LoginServer.LOGINHEADER, body);
            Dump.line("LOGIN '" + this.user + "' -> " + this.LOGIN_RESULTSTR);
            debug("[SERVER] Login enviado (" + this.LOGIN_RESULTSTR + ")");
        } catch (Exception e) {
            debug("Erro (doLogin): " + e);
        }
    }

    private void updateaccount(String user) {
        try {
            int logincount = 0;
            ResultSet rs = Main.sql.doquery(
                    "SELECT logincount FROM bout_users WHERE username='" + user + "' LIMIT 1");
            while (rs.next()) logincount = rs.getInt("logincount");
            logincount++;

            java.util.Date dt = new java.util.Date();
            java.text.SimpleDateFormat df = new java.text.SimpleDateFormat("yyyy-MM-dd HH:mm:ss");
            String ip = Main.getip(socket);

            Main.sql.doupdate("UPDATE bout_users SET current_ip='" + ip + "', logincount=" + logincount
                    + ", last_ip='" + ip + "', lastlogin='" + df.format(dt) + "' WHERE username='" + user + "'");
        } catch (Exception e) {
            debug("Erro (updateaccount): " + e);
        }
    }

    private String md5hash(String text) {
        try {
            MessageDigest md = MessageDigest.getInstance("MD5");
            byte[] d = md.digest(text.getBytes("ISO8859-1"));
            StringBuffer sb = new StringBuffer();
            for (int i = 0; i < d.length; i++) {
                String s = Integer.toHexString(d[i] & 0xFF);
                if (s.length() == 1) sb.append('0');
                sb.append(s);
            }
            return sb.toString();
        } catch (Exception e) {
            return null;
        }
    }

    /**
     * NAO feche o socket logo apos o flush: o close() imediato faz o Windows mandar RST,
     * e um RST descarta o que ainda estava no buffer de recepcao do cliente -- a resposta
     * de login se perde e o cliente fica travado em "LOGGING IN...".
     * Aqui a gente espera o cliente encerrar (ou estoura o timeout).
     */
    private void aguardaClienteFechar() {
        try {
            this.socket.setSoTimeout(60000);
            while (in.read() >= 0) { /* drena ate EOF */ }
        } catch (Exception e) {
            // timeout ou reset: tudo bem, o cliente ja foi
        }
    }

    // ------------------------------------------------------------------- run

    public void run() {
        try {
            this.in = new Dump.In(this.socket.getInputStream(), "tcp11000");
            this.out = new Dump.Out(this.socket.getOutputStream(), "tcp11000");
            Dump.line("=== TCP conexao de " + this.socket.getRemoteSocketAddress() + " ===");

            int first = in.read();
            if (first < 0) {
                this.finalize();
                return;
            }

            if (first == 'H') {
                // ---- protocolo 2009: "H<user>\0" e depois md5hex+"\0"
                Dump.line("protocolo detectado: 2009 (Acclaim)");
                String u = readCString();
                this.user = (u == null) ? "" : u;
                String line = readCString();
                while (line != null) {
                    if (line.length() == 32) {
                        this.pass = line;
                        break;
                    }
                    line = readCString();
                }
                if (this.pass != null) { doLogin(); aguardaClienteFechar(); }
            } else {
                // ---- protocolo Ohka: [id:2][len:2] + payload
                byte[] rest = readFully(3);
                if (rest == null) {
                    this.finalize();
                    return;
                }
                int cmd = (first & 0xFF) | ((rest[0] & 0xFF) << 8);
                int len = (rest[1] & 0xFF) | ((rest[2] & 0xFF) << 8);
                Dump.line("protocolo detectado: Ohka  cmd=0x" + Integer.toHexString(cmd) + " len=" + len);

                if (len < 0 || len > 4096) {
                    this.finalize();
                    return;
                }
                byte[] payload = readFully(len);
                if (payload == null) {
                    this.finalize();
                    return;
                }

                if (cmd == CMD_LOGIN) {
                    int uoff = (payload.length > 0 && payload[0] == 'H') ? 1 : 0;
                    this.user = cstring(payload, uoff, OFF_PASS - uoff);
                    this.pass = cstring(payload, OFF_PASS, 33);
                    Dump.line("usuario='" + this.user + "' senha='" + this.pass + "'");
                    doLogin();
                    aguardaClienteFechar();
                } else {
                    Dump.line("comando desconhecido 0x" + Integer.toHexString(cmd) + ", ignorado");
                }
            }
        } catch (Exception e) {
            debug("Erro (run): " + e);
            Dump.line("EXCECAO em run(): " + e);
        }
        this.finalize();
    }

    protected void finalize() {
        try {
            this.server.remove(this.getRemoteAddress());
            if (this.in != null) this.in.close();
            if (this.out != null) this.out.close();
            this.socket.close();
        } catch (Exception e) {
        }
    }
}
