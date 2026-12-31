"""Strict, recorded transformations of copied Java channel sources.

Native room numbers/requests are corroborated in REA evidence 121/122/127/129/130.
Snapshots reuse the supplied server's dynamic 282F record, not its captured replay.
"""
import json
import re
import struct
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]

def off_shop_drop_ids():
    catalogue = json.loads((ROOT/'web/assets/ui/items.json').read_text(encoding='utf-8'))
    shop_ids = {item_id for entry in catalogue['shop']['entries']
                for item_id in entry['headIds'] + entry['itemIds']}
    return sorted({item['id'] for item in catalogue['items']
                   if item['id'] not in shop_ids and item['name'].rstrip().lower().endswith('(drop)')})


def native_planet_durations(path=None):
    """map_planet.bin column 9 in file-row order (REA1642: FUN_0042ec70
    push_backs one 0x141c record per non-comment row and stores column 9 at
    +0x1410; FUN_004b14a0 returns begin + map*0x141c, so the map number
    indexes row position, not column 0; FUN_0057fe80 copies it to
    BattlePlay+0x184 in Sector mode). Same envelope/XOR-255/CP949 decoding as
    recover-maps.py. Column 0 ids skip 21/24/27/30, so positions >= 21 differ."""
    path=Path(path) if path else ROOT/'assets/game-data/script/map_planet.bin'
    data=path.read_bytes();code_type,length=struct.unpack_from('<II',data)
    if code_type!=1 or length+12!=len(data):raise ValueError('Unexpected map table envelope')
    body=bytes(value^255 for value in data[8:8+length]).decode('cp949')
    durations=[]
    for line in body.splitlines():
        if not line.strip() or line.lstrip().startswith(';'):continue
        columns=[part.strip() for part in line.strip().split('\t')]
        if len(columns)!=12 or not columns[0].isdigit() or not re.fullmatch(r'\d+',columns[9]):
            raise ValueError('Unparsed map_planet.bin row')
        durations.append(int(columns[9]))
    return durations

def native_gigas_prices(path=None):
    """Read the price and sale flag tested by 4e8330 at record bytes 37 and 50."""
    data = Path(path or ROOT/'assets/game-data/script/item.bin').read_bytes()
    count, = struct.unpack_from('<I', data)
    if len(data) != 4 + 5000 * 236 + 2 or count > 5000:
        raise ValueError('Unexpected item.bin layout')
    prices = {}
    for index in range(count):
        offset = 4 + index * 236
        item_id, = struct.unpack_from('<I', data, offset)
        price, = struct.unpack_from('<I', data, offset + 37)
        if data[offset + 36] != 1 or not data[offset + 50]:
            continue
        if prices.setdefault(item_id, price) != price:
            raise ValueError(f'Conflicting Gigas prices for item {item_id}')
    return prices

def native_coin_prices(path=None):
    """Read Coin prices tested by 4e8480 / 5363c0 at item.bin bytes 36, 41 and 50."""
    data = Path(path or ROOT/'assets/game-data/script/item.bin').read_bytes()
    count, = struct.unpack_from('<I', data)
    if len(data) != 4 + 5000 * 236 + 2 or count > 5000:
        raise ValueError('Unexpected item.bin layout')
    prices = {}
    for index in range(count):
        offset = 4 + index * 236
        item_id, = struct.unpack_from('<I', data, offset)
        price, = struct.unpack_from('<I', data, offset + 41)
        if data[offset + 36] != 2 or not data[offset + 50]:
            continue
        if prices.setdefault(item_id, price) != price:
            raise ValueError(f'Conflicting Coin prices for item {item_id}')
    return prices

def native_shop_item_ids(path=None):
    """Return sorted unique purchasable item IDs authored in shop.bin (web/assets/ui/items.json)."""
    catalogue = json.loads(Path(path or ROOT/'web/assets/ui/items.json').read_text(encoding='utf-8'))
    return sorted({int(item_id) for entry in catalogue['shop']['entries']
                   for item_id in entry.get('itemIds', ())})

def native_shop_gigas_prices(item_bin=None, items_json=None):
    """Native Gigas prices for shop-listed priceType=1 items (including SQL buyable=0 Ram arms)."""
    shop_ids = set(native_shop_item_ids(items_json))
    return {item_id: price for item_id, price in native_gigas_prices(item_bin).items()
            if item_id in shop_ids}

def native_shop_coin_prices(item_bin=None, items_json=None):
    """Native Coin prices for shop-listed priceType=2 items (excludes Stash 5010300, bought via 0x2b67)."""
    shop_ids = set(native_shop_item_ids(items_json))
    return {item_id: price for item_id, price in native_coin_prices(item_bin).items()
            if item_id in shop_ids and item_id != 5010300}

def native_combine_targets(path=None):
    """Return sorted 1xxxxxx item ids whose upgraded id + 1 exists in item.bin."""
    data = Path(path or ROOT/'assets/game-data/script/item.bin').read_bytes()
    count, = struct.unpack_from('<I', data)
    if len(data) != 4 + 5000 * 236 + 2 or count > 5000:
        raise ValueError('Unexpected item.bin layout')
    all_ids = set()
    for index in range(count):
        item_id, = struct.unpack_from('<I', data, 4 + index * 236)
        all_ids.add(item_id)
    return sorted(i for i in all_ids if 1000000 <= i < 2000000 and (i % 10) < 5 and (i + 1) in all_ids)

def native_item_durations(path=None):
    """Return sorted (item_id, flag, days) tuples for item.bin records with u55 in (1, 2, 3)."""
    data = Path(path or ROOT/'assets/game-data/script/item.bin').read_bytes()
    count, = struct.unpack_from('<I', data)
    if len(data) != 4 + 5000 * 236 + 2 or count > 5000:
        raise ValueError('Unexpected item.bin layout')
    entries = {}
    for index in range(count):
        offset = 4 + index * 236
        item_id, = struct.unpack_from('<I', data, offset)
        flag = data[offset + 55]
        days, = struct.unpack_from('<H', data, offset + 56)
        if flag in (1, 2, 3) and days > 0:
            entries[item_id] = (flag, days)
    return [(item_id, entries[item_id][0], entries[item_id][1]) for item_id in sorted(entries)]

def native_transform_parts(path=None):
    """Return sorted 1xxxxxx/2xxxxxx part item ids present in item.bin."""
    data = Path(path or ROOT/'assets/game-data/script/item.bin').read_bytes()
    count, = struct.unpack_from('<I', data)
    if len(data) != 4 + 5000 * 236 + 2 or count > 5000:
        raise ValueError('Unexpected item.bin layout')
    ids = set()
    for index in range(count):
        item_id, = struct.unpack_from('<I', data, 4 + index * 236)
        if 1000000 <= item_id < 3000000:
            ids.add(item_id)
    return sorted(ids)

def native_item_gift_flags(path=None):
    """Return (inv_giftable_ids, shop_giftable_ids) sorted from item.bin bytes +49 (u49) and +51 (u51)."""
    data = Path(path or ROOT/'assets/game-data/script/item.bin').read_bytes()
    count, = struct.unpack_from('<I', data)
    if len(data) != 4 + 5000 * 236 + 2 or count > 5000:
        raise ValueError('Unexpected item.bin layout')
    by_id = {}
    for index in range(count):
        offset = 4 + index * 236
        item_id, = struct.unpack_from('<I', data, offset)
        if item_id > 0:
            by_id[item_id] = (data[offset + 49] != 0, data[offset + 51] != 0)
    inv_ids = sorted(i for i, (inv, _shop) in by_id.items() if inv)
    shop_ids = sorted(i for i, (_inv, shop) in by_id.items() if shop)
    return inv_ids, shop_ids

def replace_once(text, old, new):
    if text.count(old)!=1:raise RuntimeError('Room compatibility staging anchor changed: '+old[:90])
    return text.replace(old,new,1)

def transform_sql(text):
    start=text.index('    public void start()')
    void='public void doupdate(String query)' in text
    update_type='void' if void else 'int'
    success='return;' if void else 'return 2;'
    failure='return;' if void else 'return 1;'
    commerce=''
    if 'package ChannelServer;' in text:
        commerce='''    Connection openNativeCommerceConnection() throws SQLException {
        return openFreshConnection();
    }

    void prepareNativeCommerceSchema() throws SQLException {
        synchronized (dbLock) {
            Connection db = ensureConnection();
            synchronized (db) {
                try (Statement ddl = db.createStatement()) {
                    ddl.executeUpdate("CREATE TABLE IF NOT EXISTS bout_packdays (name varchar(25) NOT NULL PRIMARY KEY, "
                            + "item int NOT NULL DEFAULT 0, days int NOT NULL DEFAULT 0) ENGINE=InnoDB DEFAULT CHARSET=latin1");
                    ddl.executeUpdate("CREATE TABLE IF NOT EXISTS bout_stash (name varchar(25) NOT NULL PRIMARY KEY, "
                            + "count int NOT NULL DEFAULT 1, items varchar(600) NOT NULL DEFAULT '') ENGINE=InnoDB DEFAULT CHARSET=latin1");
                }
                for (String table : new String[]{"bout_inventory", "bout_itemdur", "bout_stash", "bout_gifts", "bout_packdays",
                        "bout_guilds", "bout_guild_members", "bout_blocks"}) {
                    String engine = null;
                    try (PreparedStatement query = db.prepareStatement(
                            "SELECT ENGINE FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?")) {
                        query.setString(1, table);
                        try (ResultSet rows = query.executeQuery()) {
                            if (rows.next()) engine = rows.getString(1);
                        }
                    }
                    if (engine != null && !"InnoDB".equalsIgnoreCase(engine)) {
                        try (Statement ddl = db.createStatement()) {
                            ddl.executeUpdate("ALTER TABLE `" + table + "` ENGINE=InnoDB");
                        }
                    }
                }
                try (PreparedStatement stashCol = db.prepareStatement(
                        "SELECT DATA_TYPE, COLUMN_DEFAULT FROM information_schema.COLUMNS "
                        + "WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bout_stash' AND COLUMN_NAME='items'");
                     ResultSet cols = stashCol.executeQuery()) {
                    if (cols.next()) {
                        String dataType = cols.getString(1);
                        String colDefault = cols.getString(2);
                        if ("text".equalsIgnoreCase(dataType) || colDefault == null) {
                            try (Statement ddl = db.createStatement()) {
                                ddl.executeUpdate("ALTER TABLE bout_stash MODIFY COLUMN items varchar(600) NOT NULL DEFAULT ''");
                            }
                        }
                    }
                }
                try (PreparedStatement col = db.prepareStatement(
                        "SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bout_itemdur' AND COLUMN_NAME='expires_at'");
                     ResultSet cols = col.executeQuery()) {
                    if (cols.next() && cols.getInt(1) == 0) {
                        try (Statement ddl = db.createStatement()) {
                            ddl.executeUpdate("ALTER TABLE bout_itemdur ADD COLUMN expires_at BIGINT NOT NULL DEFAULT 0");
                        }
                    }
                }
                try (PreparedStatement pwCol = db.prepareStatement(
                        "SELECT CHARACTER_MAXIMUM_LENGTH FROM information_schema.COLUMNS "
                        + "WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bout_users' AND COLUMN_NAME='password'");
                     ResultSet cols = pwCol.executeQuery()) {
                    if (cols.next()) {
                        long maxLen = cols.getLong(1);
                        if (!cols.wasNull() && maxLen < 255L) {
                            try (Statement ddl = db.createStatement()) {
                                ddl.executeUpdate("ALTER TABLE bout_users MODIFY COLUMN password VARCHAR(255) NOT NULL");
                            }
                        }
                    }
                }
            }
        }
    }

'''
    return text[:start]+'''    private final Object dbLock = new Object();
    private java.util.concurrent.ScheduledExecutorService keepalive;

    private String jdbcUrl() {
        return "jdbc:mysql://" + ip + ":" + port + "/" + database + "?autoReconnect=true&tcpKeepAlive=true";
    }

    private Connection openFreshConnection() throws SQLException {
        return DriverManager.getConnection(jdbcUrl(), user, pass);
    }

    private boolean pingLocked() {
        if (con == null) return false;
        try {
            if (con.isClosed()) return false;
            synchronized (con) {
                try (Statement ping = con.createStatement(); ResultSet rs = ping.executeQuery("SELECT 1")) {
                    return rs.next();
                }
            }
        } catch (Exception ignored) {
            return false;
        }
    }

    private void reconnectLocked() throws SQLException {
        if (st != null) { try { st.close(); } catch (Exception ignored) {} st = null; }
        if (con != null) { try { con.close(); } catch (Exception ignored) {} con = null; }
        con = openFreshConnection();
        st = con.createStatement();
    }

    public Connection ensureConnection() throws SQLException {
        synchronized (dbLock) {
            if (!pingLocked()) {
                reconnectLocked();
                debug("SQL Connection reconnected");
            }
            return con;
        }
    }

    private void startKeepalive() {
        if (keepalive != null) return;
        keepalive = java.util.concurrent.Executors.newSingleThreadScheduledExecutor(r -> {
            Thread t = new Thread(r, "sql-keepalive-" + owner);
            t.setDaemon(true);
            return t;
        });
        keepalive.scheduleAtFixedRate(() -> {
            try {
                synchronized (dbLock) {
                    if (!pingLocked()) {
                        reconnectLocked();
                        debug("SQL Connection reconnected by keepalive");
                    }
                }
            } catch (Exception error) {
                debug("SQL keepalive failed: " + error.getMessage());
            }
        }, 5, 5, java.util.concurrent.TimeUnit.MINUTES);
    }

    public void start() {
        loadconfigs();
        try {
            Class.forName("com.mysql.jdbc.Driver");
            synchronized (dbLock) {
                reconnectLocked();
            }
            if (con != null) {
                debug("SQL Connection started successful");
                startKeepalive();
            }
        } catch (Exception ex) {
            debug("Error (start): " + ex.getMessage());
        }
    }

'''+commerce+'''    private static void bindParameters(PreparedStatement ps, Object... params) throws SQLException {
        if (params == null) return;
        for (int i = 0; i < params.length; i++) {
            Object param = params[i];
            if (param == null) {
                ps.setNull(i + 1, java.sql.Types.VARCHAR);
            } else if (param instanceof Integer) {
                ps.setInt(i + 1, ((Integer) param).intValue());
            } else if (param instanceof Long) {
                ps.setLong(i + 1, ((Long) param).longValue());
            } else if (param instanceof Boolean) {
                ps.setBoolean(i + 1, ((Boolean) param).booleanValue());
            } else {
                ps.setString(i + 1, String.valueOf(param));
            }
        }
    }

    public ResultSet doqueryPrepared(String query, Object... params) {
        if (con == null && (ip == null || ip.isEmpty())) return null;
        synchronized (dbLock) {
            for (int attempt = 0; attempt < 2; attempt++) {
                try {
                    if (con == null || con.isClosed()) reconnectLocked();
                    Connection db = con;
                    synchronized (db) {
                        try (PreparedStatement statement = db.prepareStatement(query)) {
                            bindParameters(statement, params);
                            try (ResultSet rows = statement.executeQuery()) {
                                javax.sql.rowset.CachedRowSet snapshot = javax.sql.rowset.RowSetProvider.newFactory().createCachedRowSet();
                                snapshot.populate(rows);
                                return snapshot;
                            }
                        }
                    }
                } catch (SQLException error) {
                    if (attempt == 0 && !pingLocked()) {
                        try { reconnectLocked(); continue; } catch (Exception ignored) {}
                    }
                    debug("Prepared query failed: " + error.getMessage());
                    return null;
                } catch (Exception error) {
                    debug("Prepared query failed: " + error.getMessage());
                    return null;
                }
            }
            return null;
        }
    }

    public int doupdatePreparedCount(String query, Object... params) {
        if (con == null && (ip == null || ip.isEmpty())) return -1;
        synchronized (dbLock) {
            for (int attempt = 0; attempt < 2; attempt++) {
                try {
                    if (con == null || con.isClosed()) reconnectLocked();
                    Connection db = con;
                    synchronized (db) {
                        try (PreparedStatement statement = db.prepareStatement(query)) {
                            bindParameters(statement, params);
                            return statement.executeUpdate();
                        }
                    }
                } catch (SQLException error) {
                    if (attempt == 0 && !pingLocked()) {
                        try { reconnectLocked(); continue; } catch (Exception ignored) {}
                    }
                    debug("Prepared update failed: " + error.getMessage());
                    return -1;
                } catch (Exception error) {
                    debug("Prepared update failed: " + error.getMessage());
                    return -1;
                }
            }
            return -1;
        }
    }

    public int doupdatePrepared(String query, Object... params) {
        return doupdatePreparedCount(query, params) >= 0 ? 2 : 1;
    }

    public ResultSet doquery(String query) {
        synchronized (dbLock) {
            for (int attempt = 0; attempt < 2; attempt++) {
                try {
                    if (con == null || con.isClosed()) reconnectLocked();
                    Connection db = con;
                    synchronized (db) {
                        try (java.sql.Statement statement = db.createStatement(); ResultSet rows = statement.executeQuery(query)) {
                            javax.sql.rowset.CachedRowSet snapshot = javax.sql.rowset.RowSetProvider.newFactory().createCachedRowSet();
                            snapshot.populate(rows);
                            return snapshot;
                        }
                    }
                } catch (SQLException error) {
                    if (attempt == 0 && !pingLocked()) {
                        try { reconnectLocked(); continue; } catch (Exception ignored) {}
                    }
                    debug("Query failed: " + error.getMessage());
                    return null;
                } catch (Exception error) {
                    debug("Query failed: " + error.getMessage());
                    return null;
                }
            }
            return null;
        }
    }
    public '''+update_type+''' doupdate(String query) {
        synchronized (dbLock) {
            for (int attempt = 0; attempt < 2; attempt++) {
                try {
                    if (con == null || con.isClosed()) reconnectLocked();
                    Connection db = con;
                    synchronized (db) {
                        try (java.sql.Statement statement = db.createStatement()) {
                            statement.executeUpdate(query);
                            '''+success+'''
                        }
                    }
                } catch (SQLException error) {
                    if (attempt == 0 && !pingLocked()) {
                        try { reconnectLocked(); continue; } catch (Exception ignored) {}
                    }
                    debug("Update failed: " + error.getMessage());
                    '''+failure+'''
                } catch (Exception error) {
                    debug("Update failed: " + error.getMessage());
                    '''+failure+'''
                }
            }
            '''+failure+'''
        }
    }
}
'''

def transform(name,text):
    if name=='LoginServerConnection.java' and 'public void CheckUser(' in text:
        default_cfg_path = json.dumps(str(ROOT/'runtime/state/server-config.properties'), ensure_ascii=False)
        text=replace_once(text, '    public void CheckUser(String user) {', '''    private static final String PASSWORD_HASH_PREFIX = "pbkdf2_sha256";
    private static final int PASSWORD_HASH_ITERATIONS = 100000;
    private static volatile boolean passwordColumnWidened = false;

    private static byte[] decodeHex(String hex) {
        if (hex == null || hex.length() == 0 || (hex.length() & 1) != 0) return null;
        byte[] out = new byte[hex.length() / 2];
        for (int i = 0; i < out.length; i++) {
            int hi = Character.digit(hex.charAt(i * 2), 16);
            int lo = Character.digit(hex.charAt(i * 2 + 1), 16);
            if (hi < 0 || lo < 0) return null;
            out[i] = (byte) ((hi << 4) | lo);
        }
        return out;
    }

    private static String encodeHex(byte[] bytes) {
        char[] chars = new char[bytes.length * 2];
        final char[] alphabet = "0123456789abcdef".toCharArray();
        for (int i = 0; i < bytes.length; i++) {
            int v = bytes[i] & 0xFF;
            chars[i * 2] = alphabet[v >>> 4];
            chars[i * 2 + 1] = alphabet[v & 0x0F];
        }
        return new String(chars);
    }

    private static String hashPasswordPbkdf2(String plain, byte[] salt, int iterations) throws Exception {
        javax.crypto.spec.PBEKeySpec spec = new javax.crypto.spec.PBEKeySpec(
                plain.toCharArray(), salt, iterations, 256);
        try {
            javax.crypto.SecretKeyFactory skf = javax.crypto.SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256");
            byte[] derived = skf.generateSecret(spec).getEncoded();
            return PASSWORD_HASH_PREFIX + "$" + iterations + "$" + encodeHex(salt) + "$" + encodeHex(derived);
        } finally {
            spec.clearPassword();
        }
    }

    private static boolean verifyPbkdf2Password(String plain, String stored) {
        try {
            String[] parts = stored.split("\\\\$");
            if (parts.length != 4 || !PASSWORD_HASH_PREFIX.equals(parts[0])) return false;
            int iterations = Integer.parseInt(parts[1]);
            if (iterations < 10000 || iterations > 1000000) return false;
            byte[] salt = decodeHex(parts[2]);
            byte[] expected = decodeHex(parts[3]);
            if (salt == null || expected == null || salt.length < 8 || expected.length < 16) return false;
            javax.crypto.spec.PBEKeySpec spec = new javax.crypto.spec.PBEKeySpec(
                    plain.toCharArray(), salt, iterations, expected.length * 8);
            try {
                javax.crypto.SecretKeyFactory skf = javax.crypto.SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256");
                byte[] computed = skf.generateSecret(spec).getEncoded();
                return MessageDigest.isEqual(computed, expected);
            } finally {
                spec.clearPassword();
            }
        } catch (Exception e) {
            return false;
        }
    }

    private static void ensurePasswordColumnWidened() {
        if (passwordColumnWidened) return;
        try {
            Main.sql.doupdate("ALTER TABLE bout_users MODIFY COLUMN password VARCHAR(255) NOT NULL");
            passwordColumnWidened = true;
        } catch (Exception ignored) {
        }
    }

    private static boolean isMaintenanceMode() {
        String file = System.getenv("BOTS_SERVER_CONFIG_FILE");
        if (file == null || file.isEmpty()) file = '''+default_cfg_path+''';
        java.util.Properties props = new java.util.Properties();
        try (java.io.InputStream in = java.nio.file.Files.newInputStream(java.nio.file.Paths.get(file))) {
            props.load(in);
            return Boolean.parseBoolean(props.getProperty("maintenanceMode", "false").trim());
        } catch (Exception ignored) {
            return false;
        }
    }

    public void CheckUser(String user) {''')
        text=replace_once(text, '''            ResultSet rs = Main.sql.doquery(
                    "SELECT * FROM bout_users WHERE username='" + user + "' LIMIT 1");''', '''            ResultSet rs = Main.sql.doqueryPrepared(
                    "SELECT * FROM bout_users WHERE username=? LIMIT 1", user);''')
        text=replace_once(text, '''            } else if (this.LOGIN_ALLOG == 1) {
                this.LOGIN_RESULT = 4;
            }''', '''            } else if (this.LOGIN_ALLOG == 1) {
                this.LOGIN_RESULT = 4;
            } else if (isMaintenanceMode()) {
                boolean isGm = false;
                try {
                    ResultSet gmRs = Main.sql.doqueryPrepared("SELECT COALESCE(is_gm, 0) FROM bout_users WHERE username=? LIMIT 1", user);
                    if (gmRs != null && gmRs.next()) isGm = gmRs.getInt(1) != 0;
                } catch (Exception ignored) {}
                if (!isGm) this.LOGIN_RESULT = 3;
            }''')
        text=replace_once(text, '''            ResultSet rs = Main.sql.doquery(
                    "SELECT logincount FROM bout_users WHERE username='" + user + "' LIMIT 1");''', '''            ResultSet rs = Main.sql.doqueryPrepared(
                    "SELECT logincount FROM bout_users WHERE username=? LIMIT 1", user);''')
        text=replace_once(text, '''            Main.sql.doupdate("UPDATE bout_users SET current_ip='" + ip + "', logincount=" + logincount
                    + ", last_ip='" + ip + "', lastlogin='" + df.format(dt) + "' WHERE username='" + user + "'");''', '''            Main.sql.doupdatePrepared("UPDATE bout_users SET current_ip=?, logincount=?, last_ip=?, lastlogin=? WHERE username=?",
                    ip, Integer.valueOf(logincount), ip, df.format(dt), user);''')
        text=replace_once(text, '''    private boolean senhaConfere() {
        if (this.pass == null || this.LOGIN_PASSWORD_PLAIN == null) return false;
        if (this.pass.equals(this.LOGIN_PASSWORD_PLAIN)) return true;
        String h = md5hash(this.LOGIN_PASSWORD_PLAIN);
        return h != null && this.pass.equalsIgnoreCase(h);
    }''', '''    private boolean senhaConfere() {
        if (this.pass == null || this.LOGIN_PASSWORD_PLAIN == null) return false;
        if (this.LOGIN_PASSWORD_PLAIN.startsWith(PASSWORD_HASH_PREFIX + "$")) {
            return verifyPbkdf2Password(this.pass, this.LOGIN_PASSWORD_PLAIN);
        }
        try {
            if (MessageDigest.isEqual(
                    this.pass.getBytes("UTF-8"),
                    this.LOGIN_PASSWORD_PLAIN.getBytes("UTF-8"))) {
                try {
                    ensurePasswordColumnWidened();
                    byte[] salt = new byte[16];
                    new SecureRandom().nextBytes(salt);
                    String upgraded = hashPasswordPbkdf2(this.pass, salt, PASSWORD_HASH_ITERATIONS);
                    Main.sql.doupdatePrepared(
                            "UPDATE bout_users SET password=? WHERE username=?",
                            upgraded, this.LOGIN_USERNAME);
                    this.LOGIN_PASSWORD_PLAIN = upgraded;
                } catch (Exception ignored) {
                }
                return true;
            }
            String h = md5hash(this.LOGIN_PASSWORD_PLAIN);
            if (h != null && MessageDigest.isEqual(
                    this.pass.toLowerCase().getBytes("ASCII"),
                    h.toLowerCase().getBytes("ASCII"))) {
                return true;
            }
        } catch (Exception ignored) {
        }
        return false;
    }''')
        return text
    if name=='RoomUDPServer.java' and 'UPDATE `rooms` SET `port`=' in text:
        return replace_once(text,
            'Main.sql.doupdate("UPDATE `rooms` SET `port`=" + port + " WHERE `ip`=\'" + ip + "\' AND `port`=0");',
            'Main.sql.doupdatePrepared("UPDATE `rooms` SET `port`=? WHERE `ip`=? AND `port`=0", Integer.valueOf(port), ip);')
    if name=='ChannelServer.java' and 'clientConnections' in text:
        default_cfg_path = json.dumps(str(ROOT/'runtime/state/server-config.properties'), ensure_ascii=False)
        text=replace_once(text,'    protected ServerSocket serverSocket;', '''    public static final class NativeServerConfig {
        public String welcomeLine1 = "Welcome to BOTS Acclaim!";
        public String welcomeLine2 = "";
        public String welcomeLine3 = "";
        public int startingLevel = 1;
        public int startingGigas = 500;
        public int startingBotStract = 0;
        public int startingHp = 1000;
        public int startingAttMin = 30;
        public int startingAttMax = 35;
        public int startingAttMinTrans = 90;
        public int startingAttMaxTrans = 105;
        public int startingStashTabs = 1;
        public int levelCap = 125;
        public int levelExpConstant = 100;
        public int levelExpSquaredCoefficient = 20;
        public int levelUpHpGain = 50;
        public int levelUpAttMinGain = 3;
        public int levelUpAttMaxGain = 4;
        public int levelUpAttMinTransGain = 5;
        public int levelUpAttMaxTransGain = 6;
        public boolean enforceEquipLevelGate = true;
        public boolean profanityFilterEnabled = true;
        public double shopGigasPriceMultiplier = 1.0;
        public double shopCoinPriceMultiplier = 1.0;
        public double shopSellPriceMultiplier = 1.0;
        public int stashMaxTabs = 5;
        public int stashExpandCoinPrice = -1;
        public boolean itemDurationDecayEnabled = true;
        public int guildCreateMinLevel = 30;
        public int guildCreateGigasCost = 30000;
        public int guildExpandBaseCost = 50000;
        public int guildStartMaxMembers = 10;
        public int guildMaxMembersCap = 100;
        public double guildPointsMultiplier = 1.0;
        public int sectorTimeLimitSeconds = -1;
        public int pvpTimeLimitSeconds = 300;
        public int baseTimeLimitSeconds = 450;
        public int pvpExpBase = 100;
        public int pvpExpPerKill = 25;
        public int pvpGigasBase = 100;
        public int pvpGigasPerKill = 25;
        public int pvpPointsBase = 10;
        public int pvpPointsPerKill = 5;
        public double eventExpMultiplier = 1.0;
        public double eventGigasMultiplier = 1.0;
        public double eventDropMultiplier = 1.0;
        public int sectorDropLevelWindow = 10;
        public double luckDropChancePerPoint = 0.0;

        private static int propInt(java.util.Properties p, String k, int def, int min, int max) {
            String v = p.getProperty(k);
            if (v == null || v.trim().isEmpty()) return def;
            try {
                int n = Integer.parseInt(v.trim());
                return n >= min && n <= max ? n : def;
            } catch (NumberFormatException e) { return def; }
        }
        private static double propDouble(java.util.Properties p, String k, double def, double min, double max) {
            String v = p.getProperty(k);
            if (v == null || v.trim().isEmpty()) return def;
            try {
                double n = Double.parseDouble(v.trim());
                return Double.isFinite(n) && n >= min && n <= max ? n : def;
            } catch (NumberFormatException e) { return def; }
        }
        private static boolean propBool(java.util.Properties p, String k, boolean def) {
            String v = p.getProperty(k);
            if (v == null) return def;
            String s = v.trim().toLowerCase();
            if ("true".equals(s)) return true;
            if ("false".equals(s)) return false;
            return def;
        }
        private static String propStr(java.util.Properties p, String k, String def, int maxLen) {
            String v = p.getProperty(k);
            if (v == null) return def;
            String s = v.trim();
            return s.length() <= maxLen ? s : s.substring(0, maxLen);
        }

        public static NativeServerConfig load() {
            String file = System.getenv("BOTS_SERVER_CONFIG_FILE");
            if (file == null || file.isEmpty()) file = '''+default_cfg_path+''';
            NativeServerConfig c = new NativeServerConfig();
            java.util.Properties p = new java.util.Properties();
            try (java.io.InputStream in = java.nio.file.Files.newInputStream(java.nio.file.Paths.get(file))) {
                p.load(new java.io.InputStreamReader(in, java.nio.charset.StandardCharsets.UTF_8));
                c.welcomeLine1 = propStr(p, "welcomeLine1", c.welcomeLine1, 120);
                c.welcomeLine2 = propStr(p, "welcomeLine2", c.welcomeLine2, 120);
                c.welcomeLine3 = propStr(p, "welcomeLine3", c.welcomeLine3, 120);
                c.levelCap = propInt(p, "levelCap", c.levelCap, 1, 125);
                c.startingLevel = Math.min(c.levelCap, propInt(p, "startingLevel", c.startingLevel, 1, 125));
                c.startingGigas = propInt(p, "startingGigas", c.startingGigas, 0, Integer.MAX_VALUE);
                c.startingBotStract = propInt(p, "startingBotStract", c.startingBotStract, 0, Integer.MAX_VALUE);
                c.startingHp = propInt(p, "startingHp", c.startingHp, 1, 32000);
                c.startingAttMin = propInt(p, "startingAttMin", c.startingAttMin, 1, 32000);
                c.startingAttMax = Math.max(c.startingAttMin, propInt(p, "startingAttMax", c.startingAttMax, 1, 32000));
                c.startingAttMinTrans = propInt(p, "startingAttMinTrans", c.startingAttMinTrans, 1, 32000);
                c.startingAttMaxTrans = Math.max(c.startingAttMinTrans, propInt(p, "startingAttMaxTrans", c.startingAttMaxTrans, 1, 32000));
                c.stashMaxTabs = propInt(p, "stashMaxTabs", c.stashMaxTabs, 1, 5);
                c.startingStashTabs = Math.min(c.stashMaxTabs, propInt(p, "startingStashTabs", c.startingStashTabs, 1, 5));
                c.levelExpConstant = propInt(p, "levelExpConstant", c.levelExpConstant, 1, 1000000);
                c.levelExpSquaredCoefficient = propInt(p, "levelExpSquaredCoefficient", c.levelExpSquaredCoefficient, 0, 100000);
                c.levelUpHpGain = propInt(p, "levelUpHpGain", c.levelUpHpGain, 0, 5000);
                c.levelUpAttMinGain = propInt(p, "levelUpAttMinGain", c.levelUpAttMinGain, 0, 1000);
                c.levelUpAttMaxGain = propInt(p, "levelUpAttMaxGain", c.levelUpAttMaxGain, 0, 1000);
                c.levelUpAttMinTransGain = propInt(p, "levelUpAttMinTransGain", c.levelUpAttMinTransGain, 0, 1000);
                c.levelUpAttMaxTransGain = propInt(p, "levelUpAttMaxTransGain", c.levelUpAttMaxTransGain, 0, 1000);
                c.enforceEquipLevelGate = propBool(p, "enforceEquipLevelGate", c.enforceEquipLevelGate);
                c.profanityFilterEnabled = propBool(p, "profanityFilterEnabled", c.profanityFilterEnabled);
                c.shopGigasPriceMultiplier = propDouble(p, "shopGigasPriceMultiplier", c.shopGigasPriceMultiplier, 0.0, 16.0);
                c.shopCoinPriceMultiplier = propDouble(p, "shopCoinPriceMultiplier", c.shopCoinPriceMultiplier, 0.0, 16.0);
                c.shopSellPriceMultiplier = propDouble(p, "shopSellPriceMultiplier", c.shopSellPriceMultiplier, 0.0, 16.0);
                c.stashExpandCoinPrice = propInt(p, "stashExpandCoinPrice", c.stashExpandCoinPrice, -1, 9999999);
                c.itemDurationDecayEnabled = propBool(p, "itemDurationDecayEnabled", c.itemDurationDecayEnabled);
                c.guildCreateMinLevel = propInt(p, "guildCreateMinLevel", c.guildCreateMinLevel, 1, 125);
                c.guildCreateGigasCost = propInt(p, "guildCreateGigasCost", c.guildCreateGigasCost, 0, Integer.MAX_VALUE);
                c.guildExpandBaseCost = propInt(p, "guildExpandBaseCost", c.guildExpandBaseCost, 0, Integer.MAX_VALUE);
                c.guildStartMaxMembers = propInt(p, "guildStartMaxMembers", c.guildStartMaxMembers, 5, 100);
                c.guildMaxMembersCap = Math.max(c.guildStartMaxMembers, propInt(p, "guildMaxMembersCap", c.guildMaxMembersCap, 10, 100));
                c.guildPointsMultiplier = propDouble(p, "guildPointsMultiplier", c.guildPointsMultiplier, 0.0, 16.0);
                c.sectorTimeLimitSeconds = propInt(p, "sectorTimeLimitSeconds", c.sectorTimeLimitSeconds, -1, 3600);
                c.pvpTimeLimitSeconds = propInt(p, "pvpTimeLimitSeconds", c.pvpTimeLimitSeconds, 0, 3600);
                c.baseTimeLimitSeconds = propInt(p, "baseTimeLimitSeconds", c.baseTimeLimitSeconds, 0, 3600);
                c.pvpExpBase = propInt(p, "pvpExpBase", c.pvpExpBase, 0, 65535);
                c.pvpExpPerKill = propInt(p, "pvpExpPerKill", c.pvpExpPerKill, 0, 65535);
                c.pvpGigasBase = propInt(p, "pvpGigasBase", c.pvpGigasBase, 0, 65535);
                c.pvpGigasPerKill = propInt(p, "pvpGigasPerKill", c.pvpGigasPerKill, 0, 65535);
                c.pvpPointsBase = propInt(p, "pvpPointsBase", c.pvpPointsBase, 0, 65535);
                c.pvpPointsPerKill = propInt(p, "pvpPointsPerKill", c.pvpPointsPerKill, 0, 65535);
                c.eventExpMultiplier = propDouble(p, "eventExpMultiplier", c.eventExpMultiplier, 0.0, 16.0);
                c.eventGigasMultiplier = propDouble(p, "eventGigasMultiplier", c.eventGigasMultiplier, 0.0, 16.0);
                c.eventDropMultiplier = propDouble(p, "eventDropMultiplier", c.eventDropMultiplier, 0.0, 16.0);
                c.sectorDropLevelWindow = propInt(p, "sectorDropLevelWindow", c.sectorDropLevelWindow, 0, 125);
                c.luckDropChancePerPoint = propDouble(p, "luckDropChancePerPoint", c.luckDropChancePerPoint, 0.0, 5.0);
            } catch (Exception ignored) {}
            return c;
        }
    }

    public static final class NativeShopOverrides {
        private final java.util.Properties props = new java.util.Properties();

        private Integer getInt(int id, String field, int min, int max) {
            String raw = props.getProperty("item." + id + "." + field);
            if (raw == null || raw.trim().isEmpty()) return null;
            try {
                int v = Integer.parseInt(raw.trim());
                return v >= min && v <= max ? Integer.valueOf(v) : null;
            } catch (NumberFormatException ignored) {
                return null;
            }
        }

        public Integer buyGigas(int id) { return getInt(id, "buyGigas", 0, Integer.MAX_VALUE); }
        public Integer buyCoins(int id) { return getInt(id, "buyCoins", 0, 99999999); }
        public Integer sellGigas(int id) { return getInt(id, "sellGigas", 0, Integer.MAX_VALUE); }
        public Integer reqLevel(int id) { return getInt(id, "level", 0, 125); }
        public Boolean buyable(int id) {
            String raw = props.getProperty("item." + id + ".buyable");
            if (raw == null || raw.trim().isEmpty()) return null;
            String s = raw.trim().toLowerCase();
            if ("1".equals(s) || "true".equals(s)) return Boolean.TRUE;
            if ("0".equals(s) || "false".equals(s)) return Boolean.FALSE;
            return null;
        }

        public String mergeItemScript(int id, String baseScript) {
            String prefix = "item." + id + ".stat.";
            java.util.Map<String, Integer> overrides = new java.util.LinkedHashMap<>();
            for (String key : props.stringPropertyNames()) {
                if (!key.startsWith(prefix)) continue;
                String statKey = key.substring(prefix.length());
                String raw = props.getProperty(key);
                if (raw == null || raw.trim().isEmpty()) continue;
                try {
                    int v = Integer.parseInt(raw.trim());
                    if (v >= -32000 && v <= 32000) overrides.put(statKey, Integer.valueOf(v));
                } catch (NumberFormatException ignored) {}
            }
            if (overrides.isEmpty()) return baseScript;
            java.util.Map<String, Integer> merged = new java.util.LinkedHashMap<>();
            if (baseScript != null && !baseScript.trim().isEmpty()) {
                for (String token : baseScript.split(";")) {
                    String t = token.trim();
                    int comma = t.indexOf(',');
                    if (comma <= 0) continue;
                    String sk = t.substring(0, comma).trim();
                    String sv = t.substring(comma + 1).trim();
                    try {
                        merged.put(sk, Integer.valueOf(Integer.parseInt(sv)));
                    } catch (NumberFormatException ignored) {}
                }
            }
            merged.putAll(overrides);
            StringBuilder out = new StringBuilder();
            for (java.util.Map.Entry<String, Integer> e : merged.entrySet()) {
                out.append(e.getKey()).append(',').append(e.getValue().intValue()).append("; ");
            }
            return out.toString();
        }

        public static NativeShopOverrides load() {
            NativeShopOverrides ov = new NativeShopOverrides();
            String file = System.getenv("BOTS_SHOP_OVERRIDES_FILE");
            if (file == null || file.isEmpty()) file = '''+json.dumps(str(ROOT/'runtime/state/shop-overrides.properties'),ensure_ascii=False)+''';
            try (java.io.InputStream in = java.nio.file.Files.newInputStream(java.nio.file.Paths.get(file))) {
                ov.props.load(new java.io.InputStreamReader(in, java.nio.charset.StandardCharsets.UTF_8));
            } catch (java.io.IOException ignored) {
                // No overrides file yet.
            }
            return ov;
        }
    }

    public static final class NativeClassOverrides {
        private final java.util.Properties props = new java.util.Properties();

        private static String classNameFor(int botType) {
            if (botType == 1) return "patch";
            if (botType == 2) return "surge";
            if (botType == 3) return "ram";
            return null;
        }

        public int getInt(int botType, String field, int fallback, int min, int max) {
            String cls = classNameFor(botType);
            if (cls == null) return fallback;
            String raw = props.getProperty("class." + cls + "." + field);
            if (raw == null || raw.trim().isEmpty()) return fallback;
            try {
                int v = Integer.parseInt(raw.trim());
                return v >= min && v <= max ? v : fallback;
            } catch (NumberFormatException ignored) {
                return fallback;
            }
        }

        public static NativeClassOverrides load() {
            NativeClassOverrides ov = new NativeClassOverrides();
            String file = System.getenv("BOTS_CLASS_OVERRIDES_FILE");
            if (file == null || file.isEmpty()) file = '''+json.dumps(str(ROOT/'runtime/state/class-overrides.properties'),ensure_ascii=False)+''';
            try (java.io.InputStream in = java.nio.file.Files.newInputStream(java.nio.file.Paths.get(file))) {
                ov.props.load(new java.io.InputStreamReader(in, java.nio.charset.StandardCharsets.UTF_8));
            } catch (java.io.IOException ignored) {
                // No overrides file yet.
            }
            return ov;
        }
    }

    protected ServerSocket serverSocket;
    private ServerSocket gatewaySocket;

    void evictAccountConnections(String account, ChannelServerConnection keep) {
        if (account == null || account.isEmpty()) return;
        java.util.List<ChannelServerConnection> stale = new java.util.ArrayList<>();
        synchronized (this.clientConnections) {
            for (int i = 0; i < this.clientConnections.size(); i++) {
                ChannelServerConnection conn = this.clientConnections.get(i);
                if (conn != null && conn != keep && conn.account != null && conn.account.equalsIgnoreCase(account)) {
                    stale.add(conn);
                }
            }
        }
        for (ChannelServerConnection conn : stale) {
            conn.evictForOverlappingLogin();
        }
    }

    private void acceptClients(ServerSocket listener, Lobby lobby, String gatewayKey) throws java.io.IOException {
        while (!listener.isClosed()) {
            Socket socket = listener.accept();
            if (Main.getip(socket).equals("5.73.69.243")) {
                socket.close();
                continue;
            }
            ChannelServerConnection connection = new ChannelServerConnection(socket, this, lobby, Main.sql);
            if (gatewayKey != null) connection.requireGatewayAuth(gatewayKey);
            clientConnections.add(connection);
            connection.start();
        }
    }

    private void startGatewayListener(Lobby lobby) throws java.io.IOException {
        String key = System.getenv("BOTS_GATEWAY_CHANNEL_KEY");
        if (key == null) return;
        if (!key.matches("[0-9a-fA-F]{64}")) throw new IllegalStateException("Invalid gateway channel key");
        gatewaySocket = new ServerSocket(GatewayChannelAuth.PORT, 50, InetAddress.getByName("127.0.0.1"));
        Thread acceptor = new Thread(() -> {
            try {
                acceptClients(gatewaySocket, lobby, key);
            } catch (java.io.IOException error) {
                if (!gatewaySocket.isClosed()) debug("Gateway listener failed: " + error.getMessage());
            }
        }, "GatewayChannelListener");
        acceptor.setDaemon(true);
        acceptor.start();
    }''')
        start = text.index('            while (this.listening) {')
        end = text.index('            };', start) + len('            };')
        text = text[:start] + '''            startGatewayListener(lobby);
            acceptClients(this.serverSocket, lobby, null);''' + text[end:]
        return replace_once(text,'            this.serverSocket.close();','            if (gatewaySocket != null) gatewaySocket.close();\n            this.serverSocket.close();')
    if name=='ChannelServer.java' and 'GET_CHANNEL_QUERY' in text:
        text=replace_once(text,'channel_name[channel_i] = rs.getString("name");','''String name = rs.getString("name");
                    // Label the shipped unrestricted local channel. Keep any site-defined channel names.
                    channel_name[channel_i] = channel_id[channel_i] == 1 && "Alpha Test".equals(name)
                        && rs.getInt("minlevel") == 1 && rs.getInt("maxlevel") == 255 ? "Open 1" : name;''')
        text=replace_once(text,'                    channel_namelength[channel_i] = channel_name[channel_i].length();','''                    byte[] nameBytes = channel_name[channel_i].getBytes("ISO8859-1");
                    channel_namelength[channel_i] = Math.min(nameBytes.length, 22);''')
        text=replace_once(text,'+ channel_name[channel_i];','+ new String(nameBytes, 0, channel_namelength[channel_i], "ISO8859-1");')
        text=replace_once(text,'    public static void main() throws Exception','''    static byte[] auxiliaryFooter(int index, boolean enabled)
    {
        return enabled && index == 0 ? new byte[]{1, 0, 127, 0, 0, 1} : CHANNEL_FOOTER;
    }

    public static void main() throws Exception''')
        start=text.index('        DatagramSocket serverSocket = new DatagramSocket(11010);')
        text=text[:start]+'''        boolean auxiliaryEnabled = System.getenv("BOTS_NATIVE_RELAY_MEMBERS_FILE") != null;
        try (DatagramSocket socket = new DatagramSocket(11010)) {
            while (!socket.isClosed()) receiveDiscovery(socket, auxiliaryEnabled);
        }
    }

    static void receiveDiscovery(DatagramSocket socket, boolean auxiliaryEnabled) throws Exception
    {
        byte[] request = new byte[29];
        DatagramPacket packet = new DatagramPacket(request, request.length);
        socket.receive(packet);
        Dump.hex("<< UDP/11010 de " + packet.getAddress(), request, 0, packet.getLength());
        byte[] reply;
        if (packet.getLength() == 28 && (request[0] & 255) == 0xFB && request[1] == 0x2A
                && request[2] == 23 && request[3] == 0) {
            // The native sender includes a trailing byte after the 23-byte account field.
            reply = new byte[]{(byte)0xEF, 0x2C, 1, 0, 1};
        } else if (packet.getLength() == 6 && (request[0] & 255) == 0xFA && request[1] == 0x2A
                && request[2] == 2 && request[3] == 0) {
            getChannels();
            StringBuilder channels = new StringBuilder(new String(CHANNEL_HEADERBYTE, "ISO8859-1"));
            for (int i = 0; i < 12; i++)
                channels.append(i < channel_i ? channel_detail[i] : new String(CHANNEL_EMPTY, "ISO8859-1"));
            for (int i = 0; i < 4; i++)
                channels.append(new String(auxiliaryFooter(i, auxiliaryEnabled), "ISO8859-1"));
            reply = channels.toString().getBytes("ISO8859-1");
        } else {
            return;
        }
        Dump.hex(">> UDP/11010 resposta", reply, 0, reply.length);
        socket.send(new DatagramPacket(reply, reply.length, packet.getSocketAddress()));
    }
}
'''
    elif name=='NativeRoomPeers.java':
        text=replace_once(text,'    private int nextNumber = 1;','''    private int nextNumber = 1;
    private long nextAdmission;
    private final java.nio.file.Path relayMembers;
''')
        text=replace_once(text,'        int slot;','        int slot;\n        long relayAdmission;')
        text=replace_once(text,'        super("room-udp");\n        this.socket = socket;','''        this(socket, System.getenv("BOTS_NATIVE_RELAY_MEMBERS_FILE"));
    }

    NativeRoomPeers(DatagramSocket socket, String relayMembersFile) {
        super("room-udp");
        this.socket = socket;
        this.relayMembers = relayMembersFile == null ? null : java.nio.file.Paths.get(relayMembersFile);
''')
        text=replace_once(text,'        client.slot = slot;','''        client.slot = slot;
        client.relayAdmission = ++nextAdmission;
        publishRelayMembers();
''')
        text=replace_once(text,'        client.room = null;','        client.room = null;\n        publishRelayMembers();')
        text=replace_once(text,'    synchronized void remove(int number) {','''    synchronized void leave(Room room, int slot) {
        for (Map.Entry<Integer, Client> entry : clients.entrySet()) {
            Client client = entry.getValue();
            if (client.room == room && client.slot == slot) {
                leave(entry.getKey());
                return;
            }
        }
    }

    private void publishRelayMembers() {
        if (relayMembers == null) return;
        java.util.Base64.Encoder base64 = java.util.Base64.getEncoder();
        StringBuilder snapshot = new StringBuilder();
        for (Client client : clients.values()) {
            String account = client.connection.account;
            if (client.room == null || client.bot == null || account == null || account.isEmpty()) continue;
            String character = client.bot.getName();
            if (character == null || character.isEmpty()) continue;
            snapshot.append(client.room.getNativeNumber()).append('\\t').append(client.slot).append('\\t')
                .append(client.relayAdmission).append('\\t')
                .append(base64.encodeToString(account.getBytes(java.nio.charset.StandardCharsets.ISO_8859_1))).append('\\t')
                .append(base64.encodeToString(character.getBytes(java.nio.charset.StandardCharsets.ISO_8859_1))).append('\\n');
        }
        java.nio.file.Path temporary = relayMembers.resolveSibling(relayMembers.getFileName() + ".next");
        try {
            java.nio.file.Files.write(temporary, snapshot.toString().getBytes(java.nio.charset.StandardCharsets.US_ASCII));
            java.nio.file.Files.move(temporary, relayMembers, java.nio.file.StandardCopyOption.ATOMIC_MOVE,
                                     java.nio.file.StandardCopyOption.REPLACE_EXISTING);
        } catch (IOException error) {
            try { java.nio.file.Files.deleteIfExists(relayMembers); } catch (IOException ignored) {}
            Main.debug("UDP", "Unable to publish auxiliary room membership: " + error.getMessage());
        }
    }

    synchronized void remove(int number) {''')
    elif name=='Room.java':
        planet=','.join(str(seconds) for seconds in native_planet_durations())
        ui=ROOT/'web/assets/ui'
        catalog=json.loads((ui/'sector-drop-catalog.json').read_text(encoding='utf-8'))
        sources=json.loads((ui/'sector-drop-sources.json').read_text(encoding='utf-8'))
        source_codes={name: str(index+1) for index,name in enumerate(catalog['sources'])}
        source_maps=','.join(json.dumps(''.join(source_codes.get(source,'0') for source in row)) for row in sources['maps'])
        final_objectives=','.join('{'+','.join(map(str,row))+'}' for row in sources['finalObjectives'])
        defeat_forms=','.join('{'+','.join('{'+','.join(map(str,[int(slot),*forms]))+'}'
                                        for slot,forms in row.items())+'}' for row in sources['defeatForms'])
        source_names=','.join(json.dumps(source) for source in ['',*catalog['sources']])
        model_types=','.join(str(v) for v in sorted(map(int,catalog['boxModels'])))
        tagged_drop_ids=','.join(map(str,off_shop_drop_ids()))
        planet_meta=json.loads((ui/'maps.json').read_text(encoding='utf-8'))['tables']['planet']['records']
        map_levels=','.join(str(rec['level'] if rec.get('level') is not None else 1) for rec in planet_meta)
        map_elite=','.join('true' if ('elite' in (rec.get('name') or '').lower() or (idx < len(sources['maps']) and 'elite' in sources['maps'][idx])) else 'false' for idx,rec in enumerate(planet_meta))
        text=replace_once(text,'    public void startRoom()','''    // map_planet.bin column 9 (record +0x1410, seconds) per Sector map id.
    private static final int[] NATIVE_SECTOR_PLANET_SECONDS={'''+planet+'''};
    private static final int[] NATIVE_SECTOR_MAP_LEVELS={'''+map_levels+'''};
    private static final boolean[] NATIVE_SECTOR_MAP_ELITE={'''+map_elite+'''};
    private static final String[] SECTOR_DROP_SOURCES={'''+source_names+'''};
    private static final String[] SECTOR_DROP_MAPS={'''+source_maps+'''};
    private static final int[][] SECTOR_FINAL_OBJECTIVES={'''+final_objectives+'''};
    private static final int[][][] SECTOR_DEFEAT_FORMS={'''+defeat_forms+'''};
    private static final int[] SECTOR_BOX_MODELS={'''+model_types+'''};
    private static final int[] SECTOR_TAGGED_DROP_IDS={'''+tagged_drop_ids+'''};
    private int nativeSectorActiveLimit;
    private int nativeSectorToken;
    private static final int NATIVE_SECTOR_OPENING_MS=3333;
    private static final int NATIVE_SECTOR_TIME_OVER=2;
    private static final int NATIVE_SECTOR_AMMO_TYPE=0x0a;
    private static final int NATIVE_SECTOR_BOX_TYPE=0x12;
    private static final int NATIVE_SECTOR_LIMIT_SECONDS=nativeSectorLimitSeconds();
    private int nativeSectorOutcome=-1;
    private int nativeBaseWinnerTeam=0;
    private int nativePvpWinnerSlot=-1;
    private long nativeSectorPlayAt;
    private long nativeSectorDeadline;
    private long nativeSectorDeathReadyAt;
    private boolean nativeSectorDeathChecked;
    private boolean nativeSectorResultSent;
    private long nativeDesktopResultAt;
    // Sector kill ledger (2b3a -> 2f25), per-slot status, and the 2f1f record.
    private final int[] nativeSectorDefeatedForms=new int[128];
    private final boolean[] nativeSectorDead=new boolean[8];
    private final boolean[] nativeSectorRevived=new boolean[8];
    private final int[] nativePrimaryHitScores=new int[8];
    private final int[] nativeSecondaryHitScores=new int[8];
    private final boolean[] nativeHitInfoSeen=new boolean[8];
    private final int[] nativeLastDeathKillerSlot={0xffff,0xffff,0xffff,0xffff,0xffff,0xffff,0xffff,0xffff};
    private final int[] nativeLastDeathReason=new int[8];
    private int nativeSectorKills;
    private final java.util.Map<Integer,Integer> nativeSectorBoxes=new java.util.HashMap<Integer,Integer>();
    private int nativeSectorNextHandle=1;
    private char[] nativeSectorResultRecord;
    private char[] nativeSectorResultDraft;
    private final NativeMatchReward[] nativeSectorRewardPlan=new NativeMatchReward[8];
    private final int[] nativeSectorResultBalances=new int[8];
    private final String[] nativeSectorResultPlayers=new String[8];
    private final boolean[] nativeSectorResultDelivered=new boolean[8];
    private java.util.concurrent.ScheduledFuture<?> nativeSectorTimeout;

    private static final class NativeMatchReward {
        final BotClass bot;
        final String player;
        final int exp, gigas, points;

        NativeMatchReward(BotClass bot, String player, int exp, int gigas, int points) {
            this.bot=bot;
            this.player=player;
            this.exp=exp;
            this.gigas=gigas;
            this.points=points;
        }
    }

    private static final class NativeSectorRates {
        int botStractAmount=0;
        String dropPool="own-bot";
        boolean customDrops=false;
        double expMultiplier=1, gigasMultiplier=1;
        double dropChanceMultiplier=1;
        java.util.Properties rules=new java.util.Properties();
        String rule(String source, int enemy, String item) {
            return rules.getProperty("dropRule.enemy-"+enemy+"."+item,rules.getProperty("dropRule."+source+"."+item));
        }
        double setting(String key, double fallback, double maximum) {
            String raw=rules.getProperty(key);
            if(raw==null)return fallback;
            try {
                double value=Double.parseDouble(raw);
                return value>=0 && value<=maximum ? value : fallback;
            } catch(NumberFormatException malformed) { return fallback; }
        }
        double coefficient(int map, String key, int fallback) {
            return setting("mapReward."+map+"."+key,setting(key,fallback,0xffff),0xffff);
        }
        double award(int map, String baseKey, String killKey, int base, int perKill, int kills) {
            return coefficient(map,baseKey,base)+coefficient(map,killKey,perKill)*kills;
        }
        double dropChance(double chance) {
            ChannelServer.NativeServerConfig cfg=ChannelServer.NativeServerConfig.load();
            return Math.min(100,chance*dropChanceMultiplier*cfg.eventDropMultiplier);
        }
        double phDouble(String key, double fallback, double min, double max) {
            String raw=rules.getProperty(key);
            if(raw==null || raw.trim().isEmpty())return fallback;
            try {
                double value=Double.parseDouble(raw.trim());
                return value>=min && value<=max ? value : fallback;
            } catch(NumberFormatException malformed) { return fallback; }
        }
        int phInt(String key, int fallback, int min, int max) {
            String raw=rules.getProperty(key);
            if(raw==null || raw.trim().isEmpty())return fallback;
            try {
                int value=Integer.parseInt(raw.trim());
                return value>=min && value<=max ? value : fallback;
            } catch(NumberFormatException malformed) { return fallback; }
        }
        double dropChanceForBot(double chance, BotClass killer) {
            ChannelServer.NativeServerConfig cfg=ChannelServer.NativeServerConfig.load();
            double evDrop=phDouble("ph.eventDropMultiplier",1.0,0.0,16.0);
            double activeEvDrop=phDouble("ph.activeEvent.dropMultiplier",1.0,0.0,16.0);
            double luckScale=phDouble("ph.luckDropMultiplier",1.0,0.0,16.0);
            double luckBonus=1.0;
            if(killer!=null && cfg.luckDropChancePerPoint>0) {
                int luck=Math.max(0,killer.getTotalLuck());
                luckBonus=1.0+(luck*cfg.luckDropChancePerPoint*luckScale/100.0);
            }
            return Math.min(100,chance*dropChanceMultiplier*cfg.eventDropMultiplier*evDrop*activeEvDrop*luckBonus);
        }
        int pickWeightedDrop(int map, boolean elite, String source, int enemyDef, BotClass killer) {
            int count=phInt("ph.dropFilterCount",0,0,100);
            if(count<=0)return 0;
            String diff=elite ? "elite" : "normal";
            String botKey=null;
            int playerLevel=1;
            String fgKey="no";
            if(killer!=null) {
                int bt=killer.getBot();
                botKey=(bt==1) ? "patch" : (bt==2) ? "surge" : (bt==3) ? "ram" : "";
                playerLevel=killer.getLevel();
                fgKey=killer.getEquip(2,4)>0 ? "yes" : "no";
            }
            int[] ids=new int[count];
            double[] weights=new double[count];
            int found=0;
            double total=0.0;
            for(int i=0;i<count;i++) {
                String line=rules.getProperty("ph.dropFilter."+i);
                if(line==null || line.isEmpty())continue;
                String[] cols=line.split(",",-1);
                if(cols.length<10)continue;
                try {
                    if(cols[0].isEmpty())continue;
                    int itemId=Integer.parseInt(cols[0]);
                    if(itemId<=0)continue;
                    double w=cols[1].isEmpty() ? 1.0 : Double.parseDouble(cols[1]);
                    if(!(w>0))continue;
                    if(!cols[2].isEmpty() && botKey!=null && !cols[2].equals(botKey))continue;
                    if(!cols[3].isEmpty() && playerLevel<Integer.parseInt(cols[3]))continue;
                    if(!cols[4].isEmpty() && playerLevel>Integer.parseInt(cols[4]))continue;
                    if(!cols[5].isEmpty() && map!=Integer.parseInt(cols[5]))continue;
                    if(!cols[6].isEmpty() && !cols[6].equals(diff))continue;
                    if(!cols[7].isEmpty() && !cols[7].equals(source))continue;
                    if(!cols[8].isEmpty() && enemyDef!=Integer.parseInt(cols[8]))continue;
                    if(!cols[9].isEmpty() && !cols[9].equals(fgKey))continue;
                    if(cols.length>10 && !cols[10].isEmpty() && !"clear".equals(cols[10]))continue;
                    ids[found]=itemId;
                    weights[found]=w;
                    total+=w;
                    found++;
                } catch(NumberFormatException ignored) {}
            }
            if(found==0 || !(total>0))return 0;
            double roll=java.util.concurrent.ThreadLocalRandom.current().nextDouble(total);
            for(int i=0;i<found;i++) {
                if(roll<weights[i])return ids[i];
                roll-=weights[i];
            }
            return ids[found-1];
        }
        static NativeSectorRates load() {
            String file=System.getenv("BOTS_SECTOR_RATES_FILE");
            if(file==null || file.isEmpty())file='''+json.dumps(str(ROOT/'runtime/state/sector-rates.properties'),ensure_ascii=False)+''';
            java.util.Properties data=new java.util.Properties();
            try(java.io.InputStream input=java.nio.file.Files.newInputStream(java.nio.file.Paths.get(file))) {
                data.load(input);
                String pool=data.getProperty("dropPool");
                double exp=Double.parseDouble(data.getProperty("expMultiplier"));
                double gigas=Double.parseDouble(data.getProperty("gigasMultiplier"));
                int stract=Integer.parseInt(data.getProperty("botStractAmount","0"));
                if(stract<0 ||
                    !("own-bot".equals(pool) || "all-items".equals(pool) || "off-shop-drops".equals(pool)) ||
                    !(exp>=0 && exp<=16 && gigas>=0 && gigas<=16)) return new NativeSectorRates();
                NativeSectorRates rates=new NativeSectorRates();
                rates.dropPool=pool; rates.expMultiplier=exp; rates.gigasMultiplier=gigas;
                rates.botStractAmount=stract; rates.rules=data;
                rates.dropChanceMultiplier=rates.setting("dropChanceMultiplier",1,16);
                rates.customDrops=data.stringPropertyNames().stream().anyMatch(key -> key.startsWith("dropRule."));
                return rates;
            } catch(java.io.IOException | RuntimeException error) { return new NativeSectorRates(); }
        }
    }

    private static int nativeSectorLimitSeconds() {
        String configured=System.getenv("BOTS_SECTOR_TIME_LIMIT_SECONDS");
        if(configured==null || configured.trim().isEmpty())return -1;
        int seconds=Integer.parseInt(configured.trim());
        if(seconds<0)throw new IllegalArgumentException("BOTS_SECTOR_TIME_LIMIT_SECONDS must be nonnegative");
        return seconds;
    }
    // Unset variable: the native map record duration. Set: that value (0 disables).
    private static int nativeSectorLimitFor(int rule, int map) {
        if(NATIVE_SECTOR_LIMIT_SECONDS>=0)return NATIVE_SECTOR_LIMIT_SECONDS;
        ChannelServer.NativeServerConfig cfg=ChannelServer.NativeServerConfig.load();
        if(rule==0 || rule==1)return cfg.pvpTimeLimitSeconds;
        if(rule==3)return cfg.baseTimeLimitSeconds;
        if(cfg.sectorTimeLimitSeconds>=0)return cfg.sectorTimeLimitSeconds;
        if(map<0 || map>=NATIVE_SECTOR_PLANET_SECONDS.length)throw new IllegalArgumentException("Sector map outside map_planet.bin");
        return NATIVE_SECTOR_PLANET_SECONDS[map];
    }
    private static int nativeSectorLimitFor(int map) {
        return nativeSectorLimitFor(2, map);
    }
    private static long nativeSectorMillis(long milliseconds) {
        return java.util.concurrent.TimeUnit.MILLISECONDS.toNanos(milliseconds);
    }

    // Native start contract: Sector (2) allows 1..8 ready players; Individual (0) requires >=2; Team (1) & Base (3) require equal non-zero opposing teams.
    public synchronized Packet startNativeSector(String player, int number, int map, int seed) {
        Packet response=new Packet(); response.addHeader((byte)0xF3,(byte)0x2E);
        int count=playerCount();
        int error=0;
        boolean validMap = (roomtyp==2 && map>=0 && map<NATIVE_SECTOR_PLANET_SECONDS.length && roommap==map)
            || ((roomtyp==0 || roomtyp==1) && map>=0 && map<=9 && (roommap==0 || roommap==map))
            || (roomtyp==3 && map>=0 && map<=8 && (roommap==0 || roommap==map));
        if(!roomowner.equals(player))error=0x6E;
        else if(number!=getNativeNumber())error=0x6D;
        else if(!validMap || roomstatus==3)error=0x3B;
        else if(count<1 || count>8)error=0x71;
        else {
            for(int i=0;i<8;i++) {
                if(roomsocks[i]!=null && !roomowner.equals(roomplayer[i]) && !roomready[i]) { error=0x6C; break; }
            }
            if(error==0 && roomtyp==0 && count<2) {
                error=0x71;
            } else if(error==0 && (roomtyp==1 || roomtyp==3)) {
                int red=0, blue=0;
                for(int i=0;i<8;i++) {
                    if(roomsocks[i]!=null) {
                        if((roomposi[i]&1)==0)red++;
                        else blue++;
                    }
                }
                if(count<2)error=0x71;
                else if(red==0 || blue==0)error=0x6F;
                else if(red!=blue)error=0x75;
            }
        }
        if(error!=0) { response.addByte2((byte)0,(byte)error); return response; }
        roomstatus=3;
        java.util.Arrays.fill(roomreadytoplay,false);
        java.util.Arrays.fill(nativeSectorDead,false);
        java.util.Arrays.fill(nativeSectorRevived,false);
        ++matchId;
        cancelNativeSectorTimeout();
        nativeSectorToken=java.util.concurrent.ThreadLocalRandom.current().nextInt(1,Integer.MAX_VALUE);
        nativeSectorOutcome=-1;
        nativeBaseWinnerTeam=0;
        nativePvpWinnerSlot=-1;
        nativeSectorDeathChecked=false;
        nativeSectorDeathReadyAt=0;
        nativeSectorResultSent=false;
        nativeDesktopResultAt=0;
        java.util.Arrays.fill(nativeSectorResultPlayers,null);
        java.util.Arrays.fill(nativeSectorResultDelivered,false);
        java.util.Arrays.fill(nativeSectorDefeatedForms,0);
        resetNativeHitInfo();
        nativeSectorKills=0;
        nativeSectorBoxes.clear();
        nativeSectorResultRecord=null;
        nativeSectorResultDraft=null;
        java.util.Arrays.fill(nativeSectorRewardPlan,null);
        response.addPacketHead((byte)1,(byte)0);
        response.addInt(getNativeNumber(),2,false); response.addInt(map,2,false);
        response.addInt(seed,2,false);
        response.addInt(nativeSectorToken,4,false); response.addByte2((byte)0,(byte)0);
        writeRoomAllExcept(getSlot(player),response);
        return response;
    }
    private boolean nativeSectorOwner(String player) {
        boolean validMap = (roomtyp==2 && roommap>=0 && roommap<NATIVE_SECTOR_PLANET_SECONDS.length)
            || ((roomtyp==0 || roomtyp==1) && roommap>=0 && roommap<=9)
            || (roomtyp==3 && roommap>=0 && roommap<=8);
        return validMap && playerCount()>=1 && playerCount()<=8 && getSlot(player)>=0;
    }
    private boolean allNativeSectorReadyToPlay() {
        int active=0;
        for(int i=0;i<8;i++) {
            if(roomsocks[i]!=null) { active++; if(!roomreadytoplay[i])return false; }
        }
        return active>0;
    }
    private boolean allNativeSectorDead() {
        int active=0;
        for(int i=0;i<8;i++) {
            if(roomsocks[i]!=null) { active++; if(!nativeSectorDead[i])return false; }
        }
        return active>0;
    }
    private void startNativeSectorPlayClock() {
        nativeSectorPlayAt=System.nanoTime()+nativeSectorMillis(NATIVE_SECTOR_OPENING_MS);
        nativeSectorActiveLimit=nativeSectorLimitFor(roomtyp, roommap);
        if(nativeSectorActiveLimit>0) {
            long limit=1000L*nativeSectorActiveLimit;
            nativeSectorDeadline=nativeSectorPlayAt+nativeSectorMillis(limit);
            int run=matchId;
            nativeSectorTimeout=FIM_SCHED.schedule(()->{
                Packet timeout=pushNativeSectorTimeout(run);
                if(timeout==null)return;
                byte[] raw=(timeout.getHeader()+timeout.getPacket()).getBytes(java.nio.charset.StandardCharsets.ISO_8859_1);
                for(int i=0;i<8;i++) {
                    PrintWriter writer=roomsocks[i];
                    Object lock=writer!=null ? ChannelServerConnection.WRITE_LOCKS.get(writer) : null;
                    if(lock==null)continue;
                    synchronized(lock) {
                        if(roomsocks[i]==writer && matchId==run) sendRawLocked(writer,raw);
                    }
                }
            },NATIVE_SECTOR_OPENING_MS+limit,java.util.concurrent.TimeUnit.MILLISECONDS);
        }
    }
    public synchronized void loadNativeSector(String player) {
        if(roomstatus!=3 || nativeSectorOutcome>=0 || !nativeSectorOwner(player))return;
        roomreadytoplay[getSlot(player)]=true;
        openNativeSectorIfReady();
    }
    private boolean nativeSectorInPlay(String player) {
        return nativeSectorOwner(player) && roomstatus==3 && allNativeSectorReadyToPlay() &&
            System.nanoTime()-nativeSectorPlayAt>=0;
    }
    private void cancelNativeSectorTimeout() {
        if(nativeSectorTimeout!=null)nativeSectorTimeout.cancel(false);
        nativeSectorTimeout=null;
        nativeSectorPlayAt=0;
    }
    private synchronized void abandonNativeSector(String player) {
        if(!nativeSectorOwner(player) || roomstatus!=3)return;
        int slot=getSlot(player);
        if(nativeSectorOutcome>=0)settleNativeSectorResult(slot);
        int remaining=0;
        for(int i=0;i<8;i++)if(i!=slot && roomsocks[i]!=null)remaining++;
        if(remaining<=0) {
            ++matchId;
            cancelNativeSectorTimeout();
        }
    }
    private void openNativeSectorIfReady() {
        if(roomtyp<0 || roomtyp>3 || roomstatus!=3 || nativeSectorOutcome>=0 ||
                nativeSectorPlayAt!=0 || !allNativeSectorReadyToPlay())return;
        startNativeSectorPlayClock();
        Packet ready=new Packet(); ready.addHeader((byte)0x24,(byte)0x2F); ready.addByte((byte)0xCC);
        writeRoomAll(ready);
    }
    private synchronized void armNativeSectorTeamDefeat() {
        if(roomstatus==3 && nativeSectorOutcome<0 && nativeSectorPlayAt>0 &&
                !nativeSectorDeathChecked && allNativeSectorDead()) {
            nativeSectorDeathChecked=true;
            nativeSectorDeathReadyAt=System.nanoTime()+nativeSectorMillis(6000);
        }
    }
    private synchronized Packet pushNativeSectorTimeout(int run) {
        if(matchId!=run || nativeSectorOutcome>=0)return null;
        return expireNativeSector();
    }
    private Packet expireNativeSector() {
        if(nativeSectorOutcome<0 && nativeSectorActiveLimit>0 && System.nanoTime()-nativeSectorDeadline>=0) {
            nativeSectorOutcome=NATIVE_SECTOR_TIME_OVER;
            cancelNativeSectorTimeout();
        }
        if(nativeSectorOutcome!=NATIVE_SECTOR_TIME_OVER)return null;
        Packet response=new Packet(); response.addHeader((byte)0x2D,(byte)0x27);
        return response;
    }
    public synchronized Packet checkNativeSectorDeath(String player) {
        if(!nativeSectorInPlay(player))return null;
        Packet timeout=expireNativeSector();
        if(timeout!=null)return timeout;
        if(nativeSectorOutcome>=0)return null;
        int slot=getSlot(player);
        nativeSectorDead[slot]=true;
        armNativeSectorTeamDefeat();
        Packet response=new Packet();
        response.addHeader((byte)0x54,(byte)0x2F);
        response.addByte4((byte)1,(byte)0,(byte)slot,(byte)0);
        writeRoomAllExcept(slot,response);
        return response;
    }
    public synchronized int useBrowserSectorHpPack(String player, BotClass bot, int run, int packId) {
        int slot=getSlot(player);
        if(roomtyp!=2 || nativeSectorToken==0 || nativeSectorToken!=run || slot<0 || roomsocks[slot]==null || !nativeSectorInPlay(player) ||
            nativeSectorOutcome>=0 || (nativeSectorActiveLimit>0 && System.nanoTime()-nativeSectorDeadline>=0) ||
            nativeSectorDead[slot] || bot.getEquip(3, 13)!=packId || !bot.useNativeSectorHpPack()) return -1;
        return bot.getNativeHpPackRemaining();
    }
    public synchronized void reviveNativeSector(String player, BotClass bot) {
        // 49a2c0: equipped HP/Revival packs are Sector-only. Base G/B sends NPC commands.
        if(roomtyp!=2)return;
        int slot=getSlot(player);
        if(slot<0 || roomsocks[slot]==null) return;
        if(nativeSectorInPlay(player) && nativeSectorOutcome<0 &&
            (nativeSectorActiveLimit<=0 || System.nanoTime()-nativeSectorDeadline<0) &&
            !nativeSectorDead[slot] && bot != null && BotClass.isNativeSectorHpPackId(bot.getEquip(3, 13))) {
            bot.useNativeSectorHpPack();
            return;
        }
        boolean accepted=nativeSectorInPlay(player) && nativeSectorOutcome<0 &&
            (nativeSectorActiveLimit<=0 || System.nanoTime()-nativeSectorDeadline<0) &&
            nativeSectorDead[slot] &&
            (!nativeSectorDeathChecked || System.nanoTime()-nativeSectorDeathReadyAt<0) &&
            bot.useNativeRevivalPack();
        if(accepted) {
            recoverNativeSectorTeam();
        }
        Packet event=new Packet();
        event.addHeader((byte)0x3a,(byte)0x27);
        event.addInt(slot,2,false);
        event.addInt(accepted ? 1 : 0,2,false);
        byte[] raw=(event.getHeader()+event.getPacket()).getBytes(java.nio.charset.StandardCharsets.ISO_8859_1);
        for(int peer=0;peer<8;peer++) {
            PrintWriter writer=roomsocks[peer];
            if(writer!=null && (accepted || peer==slot))
                sendRawLocked(writer,raw);
        }
    }
    private void recoverNativeSectorTeam() {
        java.util.Arrays.fill(nativeSectorDead,false);
        nativeSectorDeathChecked=false;
        nativeSectorDeathReadyAt=0;
    }
    private boolean isNativePvpWinnerSlot(int slot) {
        if(nativeSectorOutcome!=1 || slot<0 || slot>=8)return false;
        if(roomtyp==0)return slot==nativePvpWinnerSlot;
        if(roomtyp==1 || roomtyp==3)return ((roomposi[slot]&1)+1)==nativeBaseWinnerTeam;
        return false;
    }
    private Packet dispatchNativeOutcomePerSlot(int callerSlot) {
        Packet callerPkt=null;
        for(int i=0;i<8;i++) {
            if(roomsocks[i]==null)continue;
            Packet p=new Packet();
            p.addHeader((byte)0x2A,(byte)0x27);
            p.addInt(isNativePvpWinnerSlot(i)?1:0,2,false);
            if(i==callerSlot)callerPkt=p;
            else writeRoomPlayer(i,p);
        }
        return callerPkt;
    }
    private Packet finishNativePvpMatch(String player, int outcome, int token) {
        int callerSlot=getSlot(player);
        if(callerSlot<0)return null;
        Packet timeout=expireNativeSector();
        if(timeout!=null)return timeout;
        if(nativeSectorOutcome!=-1) {
            if(nativeSectorOutcome==NATIVE_SECTOR_TIME_OVER)return expireNativeSector();
            Packet ack=new Packet();
            ack.addHeader((byte)0x2A,(byte)0x27);
            ack.addInt(isNativePvpWinnerSlot(callerSlot)?1:0,2,false);
            return ack;
        }
        if(outcome==1) {
            if(token!=nativeSectorToken)return null;
            nativeSectorOutcome=1;
            if(roomtyp==0)nativePvpWinnerSlot=callerSlot;
            else nativeBaseWinnerTeam=(roomposi[callerSlot]&1)+1;
            cancelNativeSectorTimeout();
            return dispatchNativeOutcomePerSlot(callerSlot);
        }
        if(outcome!=0)return null;
        if(token==0xFFFF) {
            for(int i=0;i<8;i++) {
                if(roomsocks[i]!=null)nativeSectorDead[i]=true;
            }
            nativeSectorOutcome=0;
            nativePvpWinnerSlot=-1;
            nativeBaseWinnerTeam=0;
            cancelNativeSectorTimeout();
            return dispatchNativeOutcomePerSlot(callerSlot);
        }
        nativeSectorDead[callerSlot]=true;
        if(roomtyp==0) {
            int living=0, survivor=-1;
            for(int i=0;i<8;i++) {
                if(roomsocks[i]!=null && !nativeSectorDead[i]) { living++; survivor=i; }
            }
            if(living>1)return null;
            nativeSectorOutcome=living==1 ? 1 : 0;
            nativePvpWinnerSlot=living==1 ? survivor : -1;
        } else {
            int redTotal=0, blueTotal=0, redAlive=0, blueAlive=0;
            for(int i=0;i<8;i++) {
                if(roomsocks[i]==null)continue;
                boolean isRed=(roomposi[i]&1)==0;
                if(isRed) { redTotal++; if(!nativeSectorDead[i])redAlive++; }
                else { blueTotal++; if(!nativeSectorDead[i])blueAlive++; }
            }
            if(redTotal>0 && blueTotal>0 && redAlive>0 && blueAlive>0)return null;
            if((redAlive>0)!=(blueAlive>0)) {
                nativeSectorOutcome=1;
                nativeBaseWinnerTeam=redAlive>0 ? 1 : 2;
            } else {
                nativeSectorOutcome=0;
                nativeBaseWinnerTeam=0;
            }
        }
        cancelNativeSectorTimeout();
        return dispatchNativeOutcomePerSlot(callerSlot);
    }
    public synchronized Packet finishNativeSector(String player, int outcome, int token) {
        if(!nativeSectorInPlay(player))return null;
        if(roomtyp==0 || roomtyp==1)return finishNativePvpMatch(player,outcome,token);
        if(outcome==1 && token!=nativeSectorToken)return null;
        Packet timeout=expireNativeSector();
        if(timeout!=null)return timeout;
        if(outcome==0 && (!allNativeSectorDead() || !nativeSectorDeathChecked || System.nanoTime()-nativeSectorDeathReadyAt<0))return null;
        if(nativeSectorOutcome!=-1 && nativeSectorOutcome!=outcome)return null;
        if(outcome==1) {
            for(int slot:SECTOR_FINAL_OBJECTIVES[roommap]) {
                int[] forms=nativeSectorForms(slot);
                if(nativeSectorDefeatedForms[slot]<(forms==null?1:forms.length-1))return null;
            }
        }
        nativeSectorOutcome=outcome;
        cancelNativeSectorTimeout();
        scheduleDesktopSectorResult();
        Packet response=new Packet();
        response.addHeader((byte)0x2A,(byte)0x27);
        response.addInt(outcome,2,false);
        writeRoomAllExcept(getSlot(player),response);
        return response;
    }
    public synchronized Packet finishNativeBaseMatch(String player, int winnerTeam, int token) {
        if(!nativeSectorInPlay(player) || roomtyp!=3)return null;
        if((winnerTeam!=1 && winnerTeam!=2) || token!=nativeSectorToken)return null;
        int callerSlot=getSlot(player);
        if(nativeSectorOutcome!=-1) {
            if(nativeSectorOutcome==1 && nativeBaseWinnerTeam==winnerTeam && callerSlot>=0) {
                int callerTeam=(roomposi[callerSlot]&1)+1;
                Packet ack=new Packet();
                ack.addHeader((byte)0x2A,(byte)0x27);
                ack.addInt(callerTeam==winnerTeam?1:0,2,false);
                return ack;
            }
            return null;
        }
        Packet timeout=expireNativeSector();
        if(timeout!=null)return timeout;
        nativeSectorOutcome=1;
        nativeBaseWinnerTeam=winnerTeam;
        cancelNativeSectorTimeout();
        Packet callerPkt=null;
        for(int i=0;i<8;i++) {
            if(roomsocks[i]==null)continue;
            int team=(roomposi[i]&1)+1;
            Packet p=new Packet();
            p.addHeader((byte)0x2A,(byte)0x27);
            p.addInt(team==winnerTeam?1:0,2,false);
            if(i==callerSlot)callerPkt=p;
            else writeRoomPlayer(i,p);
        }
        return callerPkt;
    }
    // Sector 5e7300 sends an 8-byte report with the attacker slot at +4.
    // The inherited six-byte report uses the same first three words.
    // 2F25 carries the form index in the byte skipped by the stock receiver.
    private int[] nativeSectorForms(int slot) {
        for(int[] forms:SECTOR_DEFEAT_FORMS[roommap])if(forms[0]==slot)return forms;
        return null;
    }
    public synchronized Packet nativeSectorMonsterDead(String player, int num, int typ, int who) {
        if(!nativeSectorInPlay(player) || nativeSectorResultSent)return null;
        if(nativeSectorOutcome<0 && nativeSectorActiveLimit>0 && System.nanoTime()-nativeSectorDeadline>=0)return null;
        if(num<0 || num>=128 || who!=getSlot(player))return null;
        int category=SECTOR_DROP_MAPS[roommap].charAt(num)-'0';
        if(category==0)return null;
        String source=SECTOR_DROP_SOURCES[category];
        boolean object="breakable".equals(source);
        if(nativeSectorOutcome>=0 && !(object && nativeSectorOutcome==1))return null;
        int form=nativeSectorDefeatedForms[num];
        int[] forms=nativeSectorForms(num);
        if(forms==null ? form!=0 : form+1>=forms.length || forms[form+1]!=typ)return null;
        nativeSectorDefeatedForms[num]++;
        java.util.List<Integer> entries=new java.util.ArrayList<Integer>();
        if(form==0) {
            if(!object)nativeSectorKills++;
            if(bot[who]!=null)rollNativeSectorKillDrops(entries,source,typ,who,object);
        }
        Packet response=new Packet(); response.addHeader((byte)0x25,(byte)0x2F);
        response.addPacketHead((byte)1,(byte)form);
        response.addInt(num,2,false); response.addInt(0,2,false);
        response.addInt(entries.size(),2,false);
        for(int entry:entries)response.addByte2((byte)(entry>>8),(byte)entry);
        writeRoomAllExcept(who,response);
        return response;
    }
    private void rollNativeSectorKillDrops(java.util.List<Integer> entries,String source,int typ,int who,boolean object) {
        NativeSectorRates rates=NativeSectorRates.load();
        String box=rates.rule(source,typ,"box");
        if(box!=null)rollSectorDrop(entries,bot[who],rates,box,NATIVE_SECTOR_BOX_TYPE,1,true,false,source,typ);
        String stract=rates.rule(source,typ,"botStract");
        if(stract!=null && rates.botStractAmount>0)rollSectorDrop(entries,bot[who],rates,stract,NATIVE_SECTOR_BOX_TYPE,1,false,true,source,typ);
        for(int type=1;type<=NATIVE_SECTOR_AMMO_TYPE;type++) {
            String rule=rates.rule(source,typ,Integer.toString(type));
            if(rule!=null)rollSectorDrop(entries,bot[who],rates,rule,type,1,false,false,source,typ);
            else if(!rates.customDrops && type==NATIVE_SECTOR_AMMO_TYPE && !object && entries.isEmpty() && nativeSectorBoxes.size()<100 &&
                bot[who].getEquip(2,4)>0 && ((nativeSectorKills+1)*7919)%100<rates.dropChance(CHANCE_DROP_PCT)) {
                entries.add(addNativeSectorDrop(NATIVE_SECTOR_AMMO_TYPE,0));
            }
        }
    }
    private static boolean sectorDropRoll(double rate) {
        return java.util.concurrent.ThreadLocalRandom.current().nextDouble(100)<rate;
    }
    private void rollSectorDrop(java.util.List<Integer> entries,BotClass bot,NativeSectorRates rates,
                                String rule,int type,int count,boolean equipment,boolean stract,String source,int enemyDef) {
        String[] fields=rule.split(",",-1);
        if(fields.length!=3)return;
        int countOverride,modelOverride;
        try {
            double chance=Double.parseDouble(fields[0]);
            if(!(chance>=0 && chance<=100) || !sectorDropRoll(rates.dropChanceForBot(chance,bot)))return;
            countOverride=Integer.parseInt(fields[1]); modelOverride=Integer.parseInt(fields[2]);
        } catch(NumberFormatException malformed) { return; }
        if(countOverride<0 || countOverride>100)return;
        if(modelOverride!=0) {
            if(!(equipment||stract) || java.util.Arrays.binarySearch(SECTOR_BOX_MODELS,modelOverride)<0)return;
            type=modelOverride;
        }
        addSectorDrops(entries,bot,rates,type,countOverride==0?count:countOverride,equipment,stract,source,enemyDef);
    }
    private void addSectorDrops(java.util.List<Integer> entries,BotClass bot,NativeSectorRates rates,
                                int type,int count,boolean equipment,boolean stract,String source,int enemyDef) {
        boolean isElite=roommap>=0 && roommap<NATIVE_SECTOR_MAP_ELITE.length && NATIVE_SECTOR_MAP_ELITE[roommap];
        for(int i=0;i<count && nativeSectorBoxes.size()<100;i++) {
            int item=stract?-rates.botStractAmount:0;
            if(equipment) {
                int weighted=rates.pickWeightedDrop(roommap,isElite,source,enemyDef,bot);
                if(weighted>0) {
                    item=weighted;
                } else if("off-shop-drops".equals(rates.dropPool)) {
                    if(SECTOR_TAGGED_DROP_IDS.length==0)break;
                    item=SECTOR_TAGGED_DROP_IDS[java.util.concurrent.ThreadLocalRandom.current().nextInt(SECTOR_TAGGED_DROP_IDS.length)];
                } else {
                    item=bot.sorteiaDrop("all-items".equals(rates.dropPool));
                }
                if(item<=0)break;
            }
            entries.add(addNativeSectorDrop(type,item));
        }
    }
    private int addNativeSectorDrop(int type,int item) {
        while(true) {
            int handle=nativeSectorNextHandle++;
            if(nativeSectorNextHandle>0xFE)nativeSectorNextHandle=1;
            boolean occupied=false;
            for(int active:nativeSectorBoxes.keySet())if((active>>8)==handle){occupied=true;break;}
            if(occupied)continue;
            int entry=(handle<<8)|type;
            nativeSectorBoxes.put(entry,item);
            return entry;
        }
    }
    // 3C2B [client u16][kind u8][type u8] -> 232F [slot u16][kind][type]
    // (Room.useItem). The staged channel acknowledges only a box it announced
    // in this run, then stores positive equip drops in the first free slot.
    public synchronized Packet nativeSectorPickup(String player, int kind, int type) {
        if(!nativeSectorInPlay(player) || (nativeSectorResultDraft!=null && !(roomtyp==2 && nativeSectorOutcome==1)) || nativeSectorOutcome==0 || nativeSectorOutcome==NATIVE_SECTOR_TIME_OVER)return null;
        if(nativeSectorOutcome<0 && nativeSectorActiveLimit>0 && System.nanoTime()-nativeSectorDeadline>=0)return null;
        int slot=getSlot(player);
        if(nativeSectorDead[slot])return null;
        int entry = ((kind&255)<<8)|(type&255);
        Integer item = nativeSectorBoxes.get(entry);
        if(item==null)return null;
        int stract=bot[slot].getBotStract();
        byte[] grant = null;
        if (item.intValue() > 0) {
            BotClass collector = bot[slot];
            int cell = collector.grantNativeSectorItem(item.intValue());
            if (cell < -1) return null;
            byte[] body = new byte[12];
            if (cell >= 0) {
                int flag = collector.getNativeInvDurFlag(cell);
                body[0] = 1;
                for (int i = 0; i < 4; i++) body[2+i] = (byte) (item.intValue() >>> (8*i));
                body[6] = (byte) flag;
                body[10] = (byte) cell;
                byte[] inventory = {1, 0, 1, (byte) cell, body[2], body[3], body[4], body[5], 0, 0, 0, 0, (byte) flag};
                int duration = collector.getNativeInvDurVal(cell);
                for (int i = 0; i < 4; i++) inventory[8+i] = (byte) (duration >>> (8*i));
                byte[] inventoryFrame = BotClass.nativePacketBytes(0x2e40, inventory);
                byte[] grantFrame = BotClass.nativePacketBytes(0x2f2c, body);
                grant = java.util.Arrays.copyOf(inventoryFrame, inventoryFrame.length + grantFrame.length);
                System.arraycopy(grantFrame, 0, grant, inventoryFrame.length, grantFrame.length);
            } else if (cell == -1) {
                body[1] = 0x44;
                grant = BotClass.nativePacketBytes(0x2f2c, body);
            }
        }
        else if(item.intValue()<0)bot[slot].grantNativeSectorBotStract(-item.intValue());
        nativeSectorBoxes.remove(entry);
        if(type==6 && roomtyp!=0 && roomtyp!=1)recoverNativeSectorTeam();
        Packet response=new Packet(); response.addHeader((byte)0x23,(byte)0x2F);
        response.addInt(slot,2,false); response.addByte((byte)kind); response.addByte((byte)type);
        String reply=response.getHeader()+response.getPacket();
        if (grant != null) reply = new String(grant, java.nio.charset.StandardCharsets.ISO_8859_1) + reply;
        if(stract!=bot[slot].getBotStract()) {
            Packet sheet=new Packet();
            sheet.addHeader((byte)0xE1,(byte)0x2E);
            sheet.addString(bot[slot].getpacketcinfo());
            reply=sheet.getHeader()+sheet.getPacket()+reply;
        }
        sendRawLocked(roomsocks[slot],reply.getBytes(java.nio.charset.StandardCharsets.ISO_8859_1));
        writeRoomAllExcept(slot,response);
        return response;
    }
    public synchronized boolean nativeSectorActive(String player) {
        return nativeSectorOwner(player) && roomstatus==3;
    }
    private void resetNativeHitInfo() {
        java.util.Arrays.fill(nativePrimaryHitScores,0);
        java.util.Arrays.fill(nativeSecondaryHitScores,0);
        java.util.Arrays.fill(nativeHitInfoSeen,false);
        java.util.Arrays.fill(nativeLastDeathKillerSlot,0xffff);
        java.util.Arrays.fill(nativeLastDeathReason,0);
    }
    private void clearNativeSlotHitInfo(int slot) {
        if(slot<0 || slot>=8)return;
        nativePrimaryHitScores[slot]=0;
        nativeSecondaryHitScores[slot]=0;
        nativeHitInfoSeen[slot]=false;
        nativeLastDeathKillerSlot[slot]=0xffff;
        nativeLastDeathReason[slot]=0;
    }
    private boolean hasNativeHitInfo(int callerSlot) {
        for(int peer=0;peer<8;peer++) {
            if(peer!=callerSlot && (roomsocks[peer]==null || bot[peer]==null))continue;
            if(nativeHitInfoSeen[peer])return true;
        }
        return false;
    }
    public synchronized boolean recordNativeHitInfo(String player, int primaryHitScore, int secondaryHitScore) {
        if(!nativeSectorOwner(player) || roomstatus!=3 || nativeSectorResultSent || nativeSectorResultDraft!=null)return false;
        int slot=getSlot(player);
        if(slot<0 || slot>=8 || roomsocks[slot]==null)return false;
        nativePrimaryHitScores[slot]=primaryHitScore & 0xffff;
        nativeSecondaryHitScores[slot]=secondaryHitScore & 0xffff;
        nativeHitInfoSeen[slot]=true;
        return true;
    }
    public synchronized void recordNativeDeathInfo(String player, int hitScore, int killerSlot, int deathReason) {
        if(!nativeSectorOwner(player) || roomstatus!=3 || nativeSectorResultSent || nativeSectorResultDraft!=null)return;
        int slot=getSlot(player);
        if(slot<0 || slot>=8 || roomsocks[slot]==null)return;
        nativeLastDeathKillerSlot[slot]=killerSlot & 0xffff;
        nativeLastDeathReason[slot]=deathReason & 0xffff;
        if(!nativeHitInfoSeen[slot])nativePrimaryHitScores[slot]=hitScore & 0xffff;
    }
    private static void nativeSectorPut(char[] record, int offset, int value, int bytes) {
        for(int i=0;i<bytes;i++)record[offset+i]=(char)((value>>>(8*i))&255);
    }
    private char[] planNativePvpBaseResult(int slot, int[] pvpKills, NativeSectorRates rates) {
        ChannelServer.NativeServerConfig cfg=ChannelServer.NativeServerConfig.load();
        double baseOutcomeRate=nativeSectorOutcome==1 ? 1 :
            rates.setting(nativeSectorOutcome==NATIVE_SECTOR_TIME_OVER ? "timeoutMultiplier" : "defeatMultiplier",0,16);
        double defeatRate=rates.setting("defeatMultiplier",0,16);
        boolean boost=Boolean.parseBoolean(rates.rules.getProperty("pointsBoost"));
        char[] record=new char[0xfa];
        record[0]=1;
        double[] outcomeRates=new double[8];
        int[] rewardPoints=new int[8];
        int[] displayedScores=new int[8];
        int[] secondaryScores=new int[8];
        int[] rankedSlots=new int[8];
        int rankedCount=0;
        int mvpSlot=-1, mvpPoints=Short.MIN_VALUE;
        boolean hasHitInfo=hasNativeHitInfo(slot);
        for(int peer=0;peer<8;peer++) {
            if(peer!=slot && (roomsocks[peer]==null || bot[peer]==null))continue;
            double outcomeRate=baseOutcomeRate;
            if(nativeSectorOutcome==1 && (roomtyp==0 && nativePvpWinnerSlot>=0 || (roomtyp==1 || roomtyp==3) && nativeBaseWinnerTeam>0)) {
                outcomeRate=isNativePvpWinnerSlot(peer) ? 1.0 : defeatRate;
            }
            outcomeRates[peer]=outcomeRate;
            int peerKills=pvpKills!=null ? pvpKills[peer] : 0;
            rewardPoints[peer]=outcomeRate>0 ? (int)Math.min(boost ? Short.MAX_VALUE : 0xffff,
                Math.round((cfg.pvpPointsBase+(double)peerKills*cfg.pvpPointsPerKill)*outcomeRate)) : 0;
            // 5b62b0 sorts signed words after the 1.5 points boost. The first
            // sorted row receives Game MVP (+d6); +a6/+d8 are a different award.
            int displayedPoints=(short)(boost ? (int)(rewardPoints[peer]*1.5) : rewardPoints[peer]);
            displayedScores[peer]=displayedPoints;
            secondaryScores[peer]=roomtyp==3 ? (hasHitInfo ? nativeSecondaryHitScores[peer] : peerKills) : 0;
            rankedSlots[rankedCount++]=peer;
            if(mvpSlot<0 || displayedPoints>mvpPoints) { mvpSlot=peer; mvpPoints=displayedPoints; }
        }
        // Selection sort matching 0x5b62b0 strict `<` on signed 16-bit points (+0x3c2).
        for(int i=0;i<rankedCount-1;i++) {
            for(int j=i+1;j<rankedCount;j++) {
                if(displayedScores[rankedSlots[i]]<displayedScores[rankedSlots[j]]) {
                    int swap=rankedSlots[i]; rankedSlots[i]=rankedSlots[j]; rankedSlots[j]=swap;
                }
            }
        }
        int secondarySlot=-1;
        if(roomtyp==0 || roomtyp==1) {
            secondarySlot=rankedCount>1 ? rankedSlots[1] : -1;
        } else if(rankedCount>0) {
            secondarySlot=rankedSlots[0];
            for(int i=1;i<rankedCount;i++) {
                int cand=rankedSlots[i];
                if((short)secondaryScores[cand]>(short)secondaryScores[secondarySlot]) secondarySlot=cand;
            }
        }
        // Explicit staging policy: no guessed original-server bonus formula.
        int requestedMvpBonus=(int)Math.round(rates.setting("pvpMvpGigasBonus",0,Short.MAX_VALUE));
        int requestedSecondaryBonus=(int)Math.round(rates.setting("pvpSecondaryGigasBonus",0,Short.MAX_VALUE));
        for(int peer=0;peer<8;peer++) {
            if(peer!=slot && (roomsocks[peer]==null || bot[peer]==null))continue;
            int peerKills=pvpKills!=null ? pvpKills[peer] : 0;
            double outcomeRate=outcomeRates[peer];
            int exp=0,partyExp=0,coinExp=0,points=rewardPoints[peer],gigas=0;
            if(outcomeRate>0) {
                double rawExp=cfg.pvpExpBase + (double)peerKills*cfg.pvpExpPerKill;
                double rawGigas=cfg.pvpGigasBase + (double)peerKills*cfg.pvpGigasPerKill;
                exp=(int)Math.min(0xffff,Math.round(rawExp*rates.expMultiplier*cfg.eventExpMultiplier*outcomeRate));
                partyExp=(int)Math.min(0xffff-exp,Math.round(exp*rates.setting("partyExpPercent",0,100)/100));
                coinExp=(int)Math.min(0xffff-exp-partyExp,Math.round(exp*rates.setting("coinExpPercent",0,100)/100));
                long peerGigasLimit=Math.min(0xffff,Math.max(0L,(long)Integer.MAX_VALUE-bot[peer].getGigas()));
                gigas=(int)Math.min(peerGigasLimit,Math.round(rawGigas*rates.gigasMultiplier*cfg.eventGigasMultiplier*outcomeRate));
                int mvpBonus=peer==mvpSlot ? (int)Math.min(requestedMvpBonus,peerGigasLimit-gigas) : 0;
                if(peer==mvpSlot)nativeSectorPut(record,0xd6,mvpBonus,2);
                gigas+=mvpBonus;
                int secondaryBonus=(peer==secondarySlot && requestedSecondaryBonus>0) ? (int)Math.min(requestedSecondaryBonus,peerGigasLimit-gigas) : 0;
                if(peer==secondarySlot && secondaryBonus>0)nativeSectorPut(record,0xd8,secondaryBonus,2);
                gigas+=secondaryBonus;
            }
            nativeSectorRewardPlan[peer]=new NativeMatchReward(bot[peer],roomplayer[peer],exp+partyExp+coinExp,gigas,points);
            record[0x5e+peer]=(char)(boost && points>0 ? 1 : 0);
            nativeSectorPut(record,0x76+peer*2,outcomeRate>0?exp:0,2);
            nativeSectorPut(record,0x96+peer*2,outcomeRate>0?points:0,2);
            if(roomtyp==3)nativeSectorPut(record,0xa6+peer*2,secondaryScores[peer],2);
            nativeSectorPut(record,0xb6+peer*2,peerKills,2);
            nativeSectorPut(record,0xda+peer*2,outcomeRate>0?partyExp:0,2);
            nativeSectorPut(record,0xea+peer*2,outcomeRate>0?coinExp:0,2);
        }
        return record;
    }
    private void settleNativeSectorResult(int slot) {
        settleNativeSectorResult(slot, null);
    }
    private void settleNativeSectorResult(int slot, int[] pvpKills) {
        if(nativeSectorResultRecord!=null)return;
        if(nativeSectorResultDraft==null) {
            // Freeze the result before writing any award. Retrying can then use the same inputs.
            NativeSectorRates rates=NativeSectorRates.load();
            nativeSectorResultDraft=roomtyp==2 ? planNativeSectorRewards(slot,rates) : planNativePvpBaseResult(slot,pvpKills,rates);
        }
        boolean pending=false;
        for(int peer=0;peer<nativeSectorRewardPlan.length;peer++) {
            NativeMatchReward award=nativeSectorRewardPlan[peer];
            if(award==null || nativeSectorResultPlayers[peer]!=null)continue;
            int levels=award.exp>0||award.gigas>0 ? award.bot.grantNativeSectorReward(award.exp,award.gigas) : 0;
            if(levels<0) {
                pending=true;
                continue;
            }
            nativeSectorResultDraft[0x66+peer]=(char)(levels>0?1:0);
            nativeSectorResultDraft[0x6e+peer]=(char)award.bot.getLevel();
            nativeSectorResultBalances[peer]=award.bot.getGigas();
            nativeSectorResultPlayers[peer]=award.player;
            if(award.points>0)award.bot.grantNativeGuildPoints(award.points);
            award.bot.decrementNativeGameDurations();
        }
        if(!pending)nativeSectorResultRecord=nativeSectorResultDraft;
    }
    private char[] planNativeSectorRewards(int slot, NativeSectorRates rates) {
        ChannelServer.NativeServerConfig cfg=ChannelServer.NativeServerConfig.load();
        double outcomeRate=nativeSectorOutcome==1 ? rates.phDouble("ph.clearMultiplier",1.0,0.0,16.0) :
            rates.setting(nativeSectorOutcome==NATIVE_SECTOR_TIME_OVER ? "timeoutMultiplier" : "defeatMultiplier",0,16);
        boolean boost=Boolean.parseBoolean(rates.rules.getProperty("pointsBoost"));
        boolean isElite=roommap>=0 && roommap<NATIVE_SECTOR_MAP_ELITE.length && NATIVE_SECTOR_MAP_ELITE[roommap];
        String diff=isElite ? "elite" : "normal";
        int mapReqLevel=(roommap>=0 && roommap<NATIVE_SECTOR_MAP_LEVELS.length) ? NATIVE_SECTOR_MAP_LEVELS[roommap] : 1;
        int activeParty=0;
        for(int peer=0;peer<8;peer++) {
            if(peer==slot || (roomsocks[peer]!=null && bot[peer]!=null))activeParty++;
        }
        String pPrefix="ph.byParty."+activeParty+".";
        String dPrefix="ph.byDiff."+diff+".";
        String mPrefix="ph.byMap."+roommap+".";
        String ePrefix="ph.activeEvent.";
        double mapExpMult=rates.phDouble(mPrefix+"expMultiplier",1.0,0.0,16.0);
        double mapGigasMult=rates.phDouble(mPrefix+"gigasMultiplier",1.0,0.0,16.0);
        double mapPtsMult=rates.phDouble(mPrefix+"pointsMultiplier",1.0,0.0,16.0);
        double diffExpMult=rates.phDouble(dPrefix+"expMultiplier",1.0,0.0,16.0);
        double diffGigasMult=rates.phDouble(dPrefix+"gigasMultiplier",1.0,0.0,16.0);
        double diffPtsMult=rates.phDouble(dPrefix+"pointsMultiplier",1.0,0.0,16.0);
        double partyExpMult=rates.phDouble(pPrefix+"expMultiplier",1.0,0.0,16.0);
        double partyGigasMult=rates.phDouble(pPrefix+"gigasMultiplier",1.0,0.0,16.0);
        double partyPtsMult=rates.phDouble(pPrefix+"pointsMultiplier",1.0,0.0,16.0);
        double evExpMult=rates.phDouble(ePrefix+"expMultiplier",1.0,0.0,16.0);
        double evGigasMult=rates.phDouble(ePrefix+"gigasMultiplier",1.0,0.0,16.0);
        double evPtsMult=rates.phDouble(ePrefix+"pointsMultiplier",1.0,0.0,16.0);
        double globalPtsMult=rates.phDouble("ph.pointsMultiplier",1.0,0.0,16.0);
        double aliveBonusMult=rates.phDouble("ph.aliveMultiplier",1.0,0.0,16.0);
        double reqLvCoeff=rates.phDouble("ph.requiredLevelCoefficient",0.0,-65535.0,65535.0);
        double charLvCoeff=rates.phDouble("ph.characterLevelCoefficient",0.0,-65535.0,65535.0);
        double elapsedCoeff=rates.phDouble("ph.elapsedSecondsCoefficient",0.0,-65535.0,65535.0);
        double elapsedSec=nativeSectorPlayAt>0 ? Math.max(0.0,(System.nanoTime()-nativeSectorPlayAt)/1.0e9) : 0.0;
        double partyExpPct=rates.phDouble(pPrefix+"partyExpPercent",rates.setting("partyExpPercent",0,100),0.0,100.0);
        double expBaseEff=rates.setting("mapReward."+roommap+".expBase",
            rates.phDouble(pPrefix+"expBase",rates.phDouble(dPrefix+"expBase",rates.phDouble(ePrefix+"expBase",rates.setting("expBase",EXP_BASE_FASE,0xffff),0,0xffff),0,0xffff),0,0xffff),0xffff);
        double expKillEff=rates.setting("mapReward."+roommap+".expPerKill",
            rates.phDouble(pPrefix+"expPerKill",rates.phDouble(dPrefix+"expPerKill",rates.phDouble(ePrefix+"expPerKill",rates.setting("expPerKill",EXP_POR_KILL,0xffff),0,0xffff),0,0xffff),0,0xffff),0xffff);
        double gigasBaseEff=rates.setting("mapReward."+roommap+".gigasBase",
            rates.phDouble(pPrefix+"gigasBase",rates.phDouble(dPrefix+"gigasBase",rates.phDouble(ePrefix+"gigasBase",rates.setting("gigasBase",GIGAS_BASE_FASE,0xffff),0,0xffff),0,0xffff),0,0xffff),0xffff);
        double gigasKillEff=rates.setting("mapReward."+roommap+".gigasPerKill",
            rates.phDouble(pPrefix+"gigasPerKill",rates.phDouble(dPrefix+"gigasPerKill",rates.phDouble(ePrefix+"gigasPerKill",rates.setting("gigasPerKill",GIGAS_POR_KILL,0xffff),0,0xffff),0,0xffff),0,0xffff),0xffff);
        double ptsBaseEff=rates.setting("mapReward."+roommap+".pointsBase",
            rates.phDouble(pPrefix+"pointsBase",rates.phDouble(dPrefix+"pointsBase",rates.phDouble(ePrefix+"pointsBase",rates.setting("pointsBase",EXP_BASE_FASE,0xffff),0,0xffff),0,0xffff),0,0xffff),0xffff);
        double ptsKillEff=rates.setting("mapReward."+roommap+".pointsPerKill",
            rates.phDouble(pPrefix+"pointsPerKill",rates.phDouble(dPrefix+"pointsPerKill",rates.phDouble(ePrefix+"pointsPerKill",rates.setting("pointsPerKill",EXP_POR_KILL,0xffff),0,0xffff),0,0xffff),0,0xffff),0xffff);
        double hostLvAdd=bot[slot]!=null ? bot[slot].getLevel()*charLvCoeff : 0.0;
        double additive=reqLvCoeff*mapReqLevel + hostLvAdd + elapsedCoeff*elapsedSec;
        int exp=0,partyExp=0,coinExp=0,points=0;
        double rawGigas=0;
        if(outcomeRate>0) {
            double rawExp=Math.max(0.0,expBaseEff+expKillEff*nativeSectorKills+additive);
            rawGigas=Math.max(0.0,gigasBaseEff+gigasKillEff*nativeSectorKills+additive);
            double rawPoints=Math.max(0.0,ptsBaseEff+ptsKillEff*nativeSectorKills);
            exp=(int)Math.min(0xffff,Math.round(rawExp*rates.expMultiplier*cfg.eventExpMultiplier*mapExpMult*diffExpMult*partyExpMult*evExpMult*outcomeRate));
            partyExp=(int)Math.min(0xffff-exp,Math.round(exp*partyExpPct/100));
            coinExp=(int)Math.min(0xffff-exp-partyExp,Math.round(exp*rates.setting("coinExpPercent",0,100)/100));
            points=(int)Math.min(boost ? Short.MAX_VALUE : 0xffff,Math.round(rawPoints*globalPtsMult*mapPtsMult*diffPtsMult*partyPtsMult*evPtsMult*outcomeRate));
        }
        int requestedMvpBonus=(int)Math.round(rates.setting("pvpMvpGigasBonus",0,Short.MAX_VALUE));
        int requestedBossBonus=(int)Math.round(rates.setting("sectorBossKillerGigasBonus",0,Short.MAX_VALUE));
        boolean hasHitInfo=hasNativeHitInfo(slot);
        int[] peerPoints=new int[8];
        int[] secondaryScores=new int[8];
        int[] rankedSlots=new int[8];
        short[] rankedDisplayedPoints=new short[8];
        int rankedCount=0;
        for(int peer=0;peer<8;peer++) {
            if(peer!=slot && (roomsocks[peer]==null || bot[peer]==null))continue;
            if(hasHitInfo) {
                secondaryScores[peer]=nativeSecondaryHitScores[peer];
                peerPoints[peer]=outcomeRate>0 ? Math.min(boost ? Short.MAX_VALUE : 0xffff, nativePrimaryHitScores[peer]) : 0;
            } else {
                secondaryScores[peer]=peer==slot ? nativeSectorKills : 0;
                peerPoints[peer]=points;
            }
            rankedSlots[rankedCount]=peer;
            rankedDisplayedPoints[rankedCount]=(short)(boost ? (peerPoints[peer]*3)/2 : peerPoints[peer]);
            rankedCount++;
        }
        // Match native 0x5b62b0 strict descending sort by signed displayed points (slot order on ties).
        for(int i=0;i<rankedCount-1;i++) {
            for(int j=i+1;j<rankedCount;j++) {
                if(rankedDisplayedPoints[i]<rankedDisplayedPoints[j]) {
                    short tmpP=rankedDisplayedPoints[i];rankedDisplayedPoints[i]=rankedDisplayedPoints[j];rankedDisplayedPoints[j]=tmpP;
                    int tmpS=rankedSlots[i];rankedSlots[i]=rankedSlots[j];rankedSlots[j]=tmpS;
                }
            }
        }
        int mvpSlot=rankedCount>0 ? rankedSlots[0] : slot;
        int bossKillerSlot=slot;
        if(hasHitInfo) {
            bossKillerSlot=-1;
            for(int i=0;i<rankedCount;i++) {
                int peer=rankedSlots[i];
                if(bossKillerSlot<0 || (short)secondaryScores[peer]>(short)secondaryScores[bossKillerSlot]) {
                    bossKillerSlot=peer;
                }
            }
            if(bossKillerSlot<0)bossKillerSlot=slot;
        }
        char[] record=new char[0xfa];
        record[0]=1;
        for(int peer=0;peer<8;peer++) {
            if(peer!=slot && (roomsocks[peer]==null || bot[peer]==null))continue;
            long peerGigasLimit=Math.min(0xffff,Math.max(0L,(long)Integer.MAX_VALUE-bot[peer].getGigas()));
            double peerAlive=(!nativeSectorDead[peer] && outcomeRate>0) ? aliveBonusMult : 1.0;
            int peerExp=(int)Math.min(0xffff,Math.round(exp*peerAlive));
            int peerPartyExp=(int)Math.min(0xffff-peerExp,Math.round(partyExp*peerAlive));
            int peerCoinExp=(int)Math.min(0xffff-peerExp-peerPartyExp,Math.round(coinExp*peerAlive));
            int peerGigas=(int)Math.min(peerGigasLimit,Math.round(rawGigas*rates.gigasMultiplier*cfg.eventGigasMultiplier*mapGigasMult*diffGigasMult*partyGigasMult*evGigasMult*outcomeRate*peerAlive));
            int mvpBonus=(outcomeRate>0 && peer==mvpSlot && requestedMvpBonus>0) ? (int)Math.min(requestedMvpBonus,peerGigasLimit-peerGigas) : 0;
            if(mvpBonus>0)nativeSectorPut(record,0xd6,mvpBonus,2);
            peerGigas+=mvpBonus;
            int bossBonus=(outcomeRate>0 && peer==bossKillerSlot && requestedBossBonus>0) ? (int)Math.min(requestedBossBonus,peerGigasLimit-peerGigas) : 0;
            if(bossBonus>0)nativeSectorPut(record,0xd8,bossBonus,2);
            peerGigas+=bossBonus;
            nativeSectorRewardPlan[peer]=new NativeMatchReward(bot[peer],roomplayer[peer],peerExp+peerPartyExp+peerCoinExp,peerGigas,peerPoints[peer]);
            record[0x5e+peer]=(char)(boost && peerPoints[peer]>0 ? 1 : 0);
            nativeSectorPut(record,0x76+peer*2,peerExp,2);
            nativeSectorPut(record,0x96+peer*2,peerPoints[peer],2);
            nativeSectorPut(record,0xa6+peer*2,secondaryScores[peer],2);
            nativeSectorPut(record,0xc6+peer*2,nativeSectorKills,2);
            nativeSectorPut(record,0xda+peer*2,peerPartyExp,2);
            nativeSectorPut(record,0xea+peer*2,peerCoinExp,2);
        }
        return record;
    }
    public synchronized Packet nativeSectorResult(String player, String report) {
        if(!nativeSectorOwner(player) || roomstatus!=3 || nativeSectorOutcome<0)return null;
        int slot=getSlot(player);
        int alive=report.charAt(17+slot);
        if(alive>1)return null;
        int[] pvpKills=null;
        if(roomtyp!=2 && report.length()>=41) {
            pvpKills=new int[8];
            for(int i=0;i<8;i++) {
                pvpKills[i]=(report.charAt(25+i*2)&255)|((report.charAt(26+i*2)&255)<<8);
            }
        }
        settleNativeSectorResult(slot, pvpKills);
        if(nativeSectorResultRecord==null)return null;
        if(!player.equals(nativeSectorResultPlayers[slot]))return null;
        Packet response=sendNativeSectorResult(slot);
        scheduleNativeSectorExit();
        return response;
    }
    private void scheduleDesktopSectorResult() {
        if(roomtyp!=2 || nativeDesktopResultAt!=0)return;
        for(int slot=0;slot<8;slot++) {
            if(roomsocks[slot]==null || bot[slot]==null || bot[slot].nativeVirtualAddress==null)continue;
            nativeDesktopResultAt=System.nanoTime()+nativeSectorMillis(DELAY_1F2F);
            final int run=matchId;
            agenda(()->pushDesktopSectorResult(run),DELAY_1F2F);
            return;
        }
    }
    private synchronized void pushDesktopSectorResult(int run) {
        if(run!=matchId || roomstatus!=3 || nativeDesktopResultAt==0 ||
                System.nanoTime()-nativeDesktopResultAt<0)return;
        for(int slot=0;slot<8;slot++) {
            if(roomsocks[slot]==null || bot[slot]==null || bot[slot].nativeVirtualAddress==null ||
                    nativeSectorResultDelivered[slot])continue;
            settleNativeSectorResult(slot);
            if(nativeSectorResultRecord==null)return;
            if(!roomplayer[slot].equals(nativeSectorResultPlayers[slot]))continue;
            sendNativeSectorResult(slot);
            scheduleNativeSectorExit();
        }
    }
    private void scheduleNativeSectorExit() {
        if(!nativeSectorResultSent) {
            nativeSectorResultSent=true;
            final int run=matchId;
            agenda(()->pushNativeSectorExit(run),DELAY_2A2F);
        }
    }
    private Packet sendNativeSectorResult(int slot) {
        char[] perPlayer=nativeSectorResultRecord.clone();
        nativeSectorPut(perPlayer,4,nativeSectorResultBalances[slot],4);
        Packet response=new Packet();
        response.addHeader((byte)0x1F,(byte)0x2F);
        response.addString(new String(perPlayer));
        sendNativeSectorPacket(slot,response);
        nativeSectorResultDelivered[slot]=true;
        return response;
    }
    private void sendNativeSectorPacket(int slot, Packet response) {
        PrintWriter writer=roomsocks[slot];
        if(writer!=null)sendRawLocked(writer,(response.getHeader()+response.getPacket()).getBytes(java.nio.charset.StandardCharsets.ISO_8859_1));
    }
    private volatile Runnable nativeRoomListHook;
    public void setNativeRoomListHook(Runnable hook) { this.nativeRoomListHook = hook; }
    private synchronized Packet pushNativeSectorExit(int run) {
        if(matchId!=run || !nativeSectorResultSent || roomstatus!=3)return null;
        roomstatus=1;
        java.util.Arrays.fill(roomreadytoplay,false);
        for(int i=0;i<8;i++) {
            boolean isHost=roomsocks[i]!=null && roomowner.equals(roomplayer[i]);
            if(!isHost && roomsocks[i]!=null && roomready[i]) {
                Packet resetReady=new Packet();
                resetReady.addHeader((byte)0x20,(byte)0x2F);
                resetReady.addInt(i,2,false);
                resetReady.addByte4((byte)0x00,(byte)0x00,(byte)0x01,(byte)0x00);
                resetReady.addByte4((byte)0x00,(byte)0x00,(byte)0x00,(byte)0x00);
                writeRoomAll(resetReady);
            }
            roomready[i]=isHost;
        }
        Packet response=nativeSectorExitPacket();
        for(int slot=0;slot<8;slot++){
            if(roomsocks[slot]==null||!roomplayer[slot].equals(nativeSectorResultPlayers[slot]))continue;
            if(!nativeSectorResultDelivered[slot])sendNativeSectorResult(slot);
            sendNativeSectorPacket(slot,response);
        }
        resetNativeHitInfo();
        if (nativeRoomListHook != null) nativeRoomListHook.run();
        return response;
    }
    private Packet nativeSectorExitPacket() {
        Packet response=new Packet();
        response.addHeader((byte)0x2A,(byte)0x2F);
        return response;
    }
    public synchronized Packet returnNativeSector(String player) {
        if(!nativeSectorOwner(player))return null;
        int slot=getSlot(player);
        if(roomstatus==3 && bot[slot]!=null && bot[slot].nativeVirtualAddress!=null) {
            pushDesktopSectorResult(matchId);
            return null;
        }
        if(!nativeSectorResultSent)return null;
        if(!player.equals(nativeSectorResultPlayers[slot])||!nativeSectorResultDelivered[slot])return null;
        if(roomstatus==3)return pushNativeSectorExit(matchId);
        Packet response=nativeSectorExitPacket();
        sendNativeSectorPacket(slot,response);
        return response;
    }
    private void evictNativeNetSysSlot(int targetSlot) {
        if(targetSlot<0 || targetSlot>=8 || this.roomsocks[targetSlot]==null)return;
        if(ChannelServerConnection.roomPeers!=null)ChannelServerConnection.roomPeers.leave(this,targetSlot);
        String evictedName=this.roomplayer[targetSlot];
        BotClass evictedBot=this.bot[targetSlot];
        if(evictedName!=null && !evictedName.isEmpty())abandonNativeSector(evictedName);
        this.roomplayer[targetSlot]="";
        this.roomsocks[targetSlot]=null;
        this.roomready[targetSlot]=false;
        this.roomposi[targetSlot]=0;
        this.bot[targetSlot]=null;
        this.roomport[targetSlot]=-1;
        this.roomid[targetSlot]=-1;
        this.roomreadytoplay[targetSlot]=false;
        this.nativeSectorDead[targetSlot]=false;
        clearNativeSlotHitInfo(targetSlot);
        for(int i2=0;i2<4;++i2)this.roomips[targetSlot][i2]=0;
        if(evictedBot!=null)evictedBot.setRoom(new int[]{-1,-1});
        if(evictedName!=null && evictedName.equals(this.roomowner)) {
            String nextOwner="";
            for(int i=0;i<8;i++) {
                if(this.roomsocks[i]!=null && this.roomplayer[i]!=null && !this.roomplayer[i].isEmpty()) {
                    nextOwner=this.roomplayer[i];
                    this.roomposi[i]=0x70 | (this.roomposi[i] & 1);
                    break;
                }
            }
            this.roomowner=nextOwner;
            if(nextOwner.isEmpty())this.roomstatus=1;
        }
        armNativeSectorTeamDefeat();
    }
    public synchronized Packet nativeSectorNetSysState(String player, int reason, Lobby lobby) {
        int slot=getSlot(player);
        if(slot<0 || this.roomsocks[slot]==null)return null;
        for(int peer=0;peer<8;peer++) {
            if(peer==slot || this.roomsocks[peer]==null)continue;
            String peerName=this.roomplayer[peer];
            boolean peerOnline=peerName!=null && !peerName.isEmpty() && (lobby==null || lobby.isCharOnline(peerName));
            if(!peerOnline) {
                evictNativeNetSysSlot(peer);
                Packet response=new Packet();
                response.addHeader((byte)0x2E,(byte)0x2F);
                response.addInt(peer,2,false);
                writeRoomAll(response);
                openNativeSectorIfReady();
                return response;
            }
        }
        if(reason==3) {
            Packet response=new Packet();
            response.addHeader((byte)0x2E,(byte)0x2F);
            response.addInt(slot,2,false);
            writeRoomAll(response);
            evictNativeNetSysSlot(slot);
            if(lobby!=null && lobby.isCharOnline(player))lobby.setStatus(player,1);
            openNativeSectorIfReady();
            return response;
        }
        return null;
    }
    public synchronized Packet setRoomPassword(String caller, String newPass) {
        String cleaned = newPass == null ? "" : (newPass.length() > 10 ? newPass.substring(0, 10) : newPass);
        Packet response = new Packet();
        response.addHeader((byte)0x38, (byte)0x2F);
        if (!roomowner.equals(caller) || this.roomstatus == 3) {
            response.addByte2((byte)0, (byte)0);
            int callerSlot = getSlot(caller);
            if (callerSlot >= 0) writeRoomPlayer(callerSlot, response);
            return response;
        }
        this.roompass = cleaned;
        response.addByte2((byte)1, (byte)0);
        byte[] pwBytes = new byte[11];
        byte[] raw = cleaned.getBytes(java.nio.charset.StandardCharsets.ISO_8859_1);
        System.arraycopy(raw, 0, pwBytes, 0, Math.min(10, raw.length));
        for (byte b : pwBytes) response.addByte(b);
        writeRoomAll(response);
        return response;
    }
    public void startRoom()''')
        text=replace_once(text,'private Packet getRoomPacket()','public Packet getRoomPacket()')
        text=replace_once(text,'            sql.doupdate("INSERT INTO `rooms` (`ip`) VALUES (\'" + this.roomip + "\')");\n','')
        text=replace_once(text,'                sql.doupdate("INSERT INTO `rooms` (`ip`) VALUES (\'" + rip + "\')");\n','')
        # Send the room reply from the channel handler after the session is attached.
        old_start=text.index('            Packet pack = new Packet();',text.index('    public Room('))
        old_end=text.index('        } catch (Exception e)',old_start)
        text=text[:old_start]+'            this.roommap = 0;\n'+text[old_end:]
        old_start=text.index('        if (num == 0)\n        //packet.addByte2')
        old_end=text.index('        for (int i = 0; i < 5; i++)',old_start)
        text=text[:old_start]+'''        packet.addInt(this.bot[num].nativeRoomPort, 2, true);
        byte[] virtualAddress = this.bot[num].nativeVirtualAddress;
        if (virtualAddress == null) virtualAddress = this.roomips[num];
        for (byte octet : virtualAddress) packet.addByte(octet);

'''+text[old_end:]
        # Room.monsterKilled: the same 0x56 visual has no 462b00 row; use the pdi_30 box.
        text=replace_once(text,'int hHi = 0x56;','int hHi = NATIVE_SECTOR_BOX_TYPE;')
        text=replace_once(text,'    public boolean removePlayer(String player)\n    {','    public synchronized boolean removePlayer(String player)\n    {\n        abandonNativeSector(player);')
        text=replace_once(text,'        if (a >= 7)\n        {\n            return true;\n        }','        if (a >= 7)\n        {\n            this.kickedUntilMs.clear();\n            return true;\n        }')
        text=replace_once(text,'                    this.roomowner = this.roomplayer[i];','                    this.roomowner = this.roomplayer[i];\n                    this.kickedUntilMs.clear();')
        text=replace_once(text,'        if (this.roomstatus == 3) //already starten\n        {\n            Packet packet = new Packet();\n            packet.addHeader((byte) 0x28, (byte) 0x2F);\n            packet.addByte2((byte) 0x00, (byte) 0x3B);\n            return packet;\n        }','''        if (this.roomstatus == 3) //already starten
        {
            Packet packet = new Packet();
            packet.addHeader((byte) 0x28, (byte) 0x2F);
            packet.addByte2((byte) 0x00, (byte) 0x3B);
            return packet;
        }
        if (isKickBanned(player))
        {
            Packet packet = new Packet();
            packet.addHeader((byte) 0x28, (byte) 0x2F);
            packet.addByte2((byte) 0x00, (byte) 0x76);
            return packet;
        }
        if (this.minLevel > 0 && botc != null && botc.getLevel() < this.minLevel)
        {
            Packet packet = new Packet();
            packet.addHeader((byte) 0x28, (byte) 0x2F);
            packet.addByte2((byte) 0x00, (byte) 149);
            return packet;
        }
        if (this.maxLevel > 0 && botc != null && botc.getLevel() > this.maxLevel)
        {
            Packet packet = new Packet();
            packet.addHeader((byte) 0x28, (byte) 0x2F);
            packet.addByte2((byte) 0x00, (byte) 155);
            return packet;
        }''')
        text=replace_once(text,'                    this.roomposi[i] = 0x70;',
                               '                    this.roomposi[i] = 0x70 | (this.roomposi[i] & 1);')
        text=replace_once(text,'                writeRoomAll(getQuitPacket(slot));\n                return false;','                if(slot>=0)this.nativeSectorDead[slot]=false;\n                clearNativeSlotHitInfo(slot);\n                armNativeSectorTeamDefeat();\n                writeRoomAll(getQuitPacket(slot));\n                openNativeSectorIfReady();\n                return false;')
        text=replace_once(text,'                    writeRoomAll(getQuitPacket(slot));\n                    return false;','                    if(slot>=0)this.nativeSectorDead[slot]=false;\n                    clearNativeSlotHitInfo(slot);\n                    armNativeSectorTeamDefeat();\n                    writeRoomAll(getQuitPacket(slot));\n                    openNativeSectorIfReady();\n                    return false;')
        text=replace_once(text,'            if (this.roomsocks != null)\n            {\n                writeRoomPlayer(i, packet);\n            }','            if (this.roomsocks[i] != null)\n            {\n                writeRoomPlayer(i, packet);\n            }')
        text=replace_once(text,'''        for (int i = 0; i < 21; i++)
        {
            packet.addByte((byte) 0x00);
        }''','''        String guildName = this.bot[num] != null ? this.bot[num].getGuildName() : "";
        byte[] guildBytes = new byte[21];
        if (guildName != null && !guildName.isEmpty()) {
            try {
                byte[] src = guildName.getBytes("ISO8859-1");
                int n = Math.min(20, src.length);
                if (n > 0) System.arraycopy(src, 0, guildBytes, 0, n);
            } catch (Exception ignored) {}
        }
        for (int i = 0; i < 21; i++)
        {
            packet.addByte(guildBytes[i]);
        }''')
        text=replace_once(text,'    private boolean[] roomready = new boolean[8];','    private boolean[] roomready = new boolean[8];\n    private final boolean[] slotClosed = new boolean[8];\n    private int roomCapacity = 8;\n    private int minLevel = 0;\n    private int maxLevel = 0;\n    public static final long ROOM_KICK_BAN_MS = 60_000L;\n    private final java.util.Map<String, Long> kickedUntilMs = new java.util.HashMap<>();')
        text=replace_once(text,'            if (this.roomsocks[i] == null)\n            {\n                this.roomplayer[i] = player;','            if (i < roomCapacity && this.roomsocks[i] == null && !this.slotClosed[i])\n            {\n                this.roomplayer[i] = player;')
        text=replace_once(text,'''                for (int z = 0; z < 52; z++)
                {
                    packet.addByte4((byte) 0x00, (byte) 0x00, (byte) 0x00, (byte) 0x00);
                }''','''                for (int z = 0; z < 52; z++)
                {
                    packet.addByte4((z == 28 && (i >= roomCapacity || this.slotClosed[i])) ? (byte) 0x10 : (byte) 0x00, (byte) 0x00, (byte) 0x00, (byte) 0x00);
                }''')
        text=replace_once(text,'''            else
            {
                pack.addByte((byte) 0x00);
            }''','''            else
            {
                pack.addByte(i >= roomCapacity || this.slotClosed[i] ? (byte) 0x10 : (byte) 0x00);
            }''')
        text=replace_once(text,'    public void changeStatus(int slot)','''    public synchronized boolean toggleSlotClosed(String requester, int targetSlot) {
        if (this.roomstatus == 3 || requester == null || !requester.equals(this.roomowner)) return false;
        if (targetSlot < 0 || targetSlot >= roomCapacity || this.roomsocks[targetSlot] != null) return false;
        this.slotClosed[targetSlot] = !this.slotClosed[targetSlot];
        Packet packet = new Packet();
        packet.addHeader((byte) 0x20, (byte) 0x2F);
        packet.addInt(targetSlot, 2, false);
        packet.addByte4((byte) 0x00, (byte) 0x00, (byte) 0x00, (byte) 0x00);
        if (this.slotClosed[targetSlot]) {
            packet.addByte4((byte) 0x01, (byte) 0x00, (byte) 0x00, (byte) 0x00);
        } else {
            packet.addByte4((byte) 0x00, (byte) 0x00, (byte) 0x00, (byte) 0x00);
        }
        writeRoomAll(packet);
        return true;
    }

    public synchronized boolean toggleTeam(int slot) {
        if (this.roomstatus == 3 || (this.roomtyp != 1 && this.roomtyp != 3)) return false;
        if (slot < 0 || slot >= 8 || this.roomsocks[slot] == null) return false;
        int team = (this.roomposi[slot] & 1) != 0 ? 0 : 1;
        this.roomposi[slot] = (this.roomowner.equals(this.roomplayer[slot]) ? 0x70 : 0x50) | team;
        Packet packet = new Packet();
        packet.addHeader((byte) 0x20, (byte) 0x2F);
        packet.addInt(slot, 2, false);
        packet.addByte2((byte) 0x00, (byte) 0x00);
        packet.addByte2((byte) 0x02, (byte) 0x00);
        packet.addInt(team, 4, false);
        writeRoomAll(packet);
        return true;
    }

    public synchronized String kickSlot(String requester, int targetSlot) {
        if (this.roomstatus == 3 || requester == null || !requester.equals(this.roomowner)) return null;
        if (targetSlot < 0 || targetSlot >= 8 || this.roomsocks[targetSlot] == null) return null;
        String kickedName = this.roomplayer[targetSlot];
        if (kickedName == null || kickedName.isEmpty() || requester.equals(kickedName)) return null;
        if (ChannelServerConnection.roomPeers != null) ChannelServerConnection.roomPeers.leave(this, targetSlot);
        abandonNativeSector(kickedName);
        BotClass kickedBot = this.bot[targetSlot];
        Packet packet = new Packet();
        packet.addHeader((byte) 0x21, (byte) 0x2F);
        packet.addByte2((byte) 0x01, (byte) 0x00);
        packet.addInt(targetSlot, 2, false);
        writeRoomAll(packet);
        this.roomplayer[targetSlot] = "";
        this.roomsocks[targetSlot] = null;
        this.roomready[targetSlot] = false;
        this.roomposi[targetSlot] = 0;
        this.bot[targetSlot] = null;
        this.roomport[targetSlot] = -1;
        this.roomid[targetSlot] = -1;
        this.roomreadytoplay[targetSlot] = false;
        this.nativeSectorDead[targetSlot] = false;
        clearNativeSlotHitInfo(targetSlot);
        armNativeSectorTeamDefeat();
        openNativeSectorIfReady();
        for (int i2 = 0; i2 < 4; ++i2) this.roomips[targetSlot][i2] = 0;
        if (kickedBot != null) kickedBot.setRoom(new int[]{-1, -1});
        this.kickedUntilMs.put(kickedName.toLowerCase(java.util.Locale.ROOT), System.currentTimeMillis() + ROOM_KICK_BAN_MS);
        return kickedName;
    }

    public synchronized void sendJoinedRoom(String player, Packet snapshot) {
        int slot = getSlot(player);
        if (slot < 0 || roomsocks[slot] == null) return;
        StringBuilder frames = new StringBuilder(snapshot.getHeader()).append(snapshot.getPacket());
        for (int i = 0; i < 8; i++) {
            if (roomsocks[i] == null || !roomready[i] || roomowner.equals(roomplayer[i])) continue;
            Packet ready = new Packet();
            ready.addHeader((byte)0x20, (byte)0x2F);
            ready.addInt(i, 2, false);
            ready.addInt(0, 2, false);
            ready.addInt(1, 2, false);
            ready.addInt(1, 4, false);
            frames.append(ready.getHeader()).append(ready.getPacket());
        }
        ChannelServerConnection.writeFrame(roomsocks[slot], frames.toString());
    }

    public synchronized void changeStatus(int slot)''')
        text=replace_once(text,'''    public synchronized void changeStatus(int slot)
    {
        if (!this.roomready[slot])''','''    public synchronized void changeStatus(int slot)
    {
        if (this.roomstatus == 3) return;
        if (!this.roomready[slot])''')
        text=replace_once(text,'public boolean isEmpty()', '''public int getType() { return roomtyp & 255; }
    public void setGameRule(int rule) { roomtyp=(byte)rule; }
    public int playerCount() { int count=0; for(PrintWriter writer:roomsocks) if(writer!=null)count++; return count; }
    public int getCapacity() { return roomCapacity; }
    public void setCapacity(int capacity) { roomCapacity = capacity; }
    public synchronized void setLevelLimits(int minLv, int maxLv) {
        this.minLevel = Math.max(0, Math.min(125, minLv));
        this.maxLevel = Math.max(0, Math.min(125, maxLv));
    }
    public synchronized int getMinLevel() { return this.minLevel; }
    public synchronized int getMaxLevel() { return this.maxLevel; }
    public synchronized boolean levelAllowed(int playerLevel) {
        return (this.minLevel <= 0 || playerLevel >= this.minLevel)
                && (this.maxLevel <= 0 || playerLevel <= this.maxLevel);
    }
    public synchronized boolean isKickBanned(String playerName) {
        if (playerName == null || playerName.isEmpty() || this.kickedUntilMs.isEmpty()) return false;
        long now = System.currentTimeMillis();
        this.kickedUntilMs.entrySet().removeIf(entry -> entry.getValue() == null || now >= entry.getValue().longValue());
        Long until = this.kickedUntilMs.get(playerName.toLowerCase(java.util.Locale.ROOT));
        return until != null && now < until.longValue();
    }
    public synchronized boolean hasOpenSlot() {
        for (int i = 0; i < roomCapacity; i++) {
            if (roomsocks[i] == null && !slotClosed[i]) return true;
        }
        return false;
    }
    public boolean isEmpty()''')
        text=replace_once(text,'packet.addByte2((byte) (this.roomnum[1] + 89), this.roomtyp);','packet.addInt(getNativeNumber(), 2, false);')
        text=replace_once(text,'packet.addByte2((byte) this.roomtyp, (byte) 0x08);','packet.addByte2(this.roomtyp, (byte) roomCapacity);')
        text=replace_once(text,'packet.addByte((byte) 0x00); //key\n        packet.addByte2((byte) 0x00, (byte) 0x00);','packet.addInt(this.roommap, 2, false); // native RoomInfo map at +46\n        packet.addByte((byte) 0x00);')
        text=text.replace('this.roomplayer[i].equals(user)','user.equals(this.roomplayer[i])')
        text=replace_once(text,'''            String s = new String(raw, "ISO8859-1");
            for (int i=0;i<8;i++) if (this.roomsocks[i]!=null) { this.roomsocks[i].write(s); this.roomsocks[i].flush(); }''', '''            for (PrintWriter writer : this.roomsocks)
                if (writer != null) sendRawLocked(writer, raw);''')
        text=replace_once(text,'''            Object lock = ChannelServerConnection.WRITE_LOCKS.get(w);
            if (lock == null) lock = w;
            synchronized (lock) { w.write(s); w.flush(); }''','''            ChannelServerConnection.writeFrame(w, s);''')
        text,count=re.subn(r'this\.roomsocks\[(i|num)\]\.write\((packet\.getHeader\(\) \+ packet\.getPacket\(\))\);\n[ ]+this\.roomsocks\[\1\]\.flush\(\);',
                           r'ChannelServerConnection.writeFrame(this.roomsocks[\1], \2);',text)
        if count!=3:raise RuntimeError('Room packet writers changed')
    elif name=='Lobby.java':
        start=text.index('    public void whisper(')
        end=text.index('    public int addroom(',start)
        text=text[:start]+'''    public void whisper(String packet, String sender) {
        // Native 2b44: NUL-inclusive text length followed by the fixed target.
        if (packet.length() < 23) return;
        int length = (packet.charAt(4) & 255) | ((packet.charAt(5) & 255) << 8);
        if (length != packet.length() - 21 || packet.charAt(packet.length()-1) != 0) return;
        String message = packet.substring(21, packet.length()-1);
        if (message.indexOf(0) >= 0 || !message.startsWith("[" + sender + "]")) return;
        String name = packet.substring(6,21);
        int nul = name.indexOf(0);
        if (nul >= 0) name = name.substring(0,nul);
        PrintWriter source = whisperWriter(sender), target = whisperWriter(name);
        if (source == null) return;

        Packet reply = new Packet();
        reply.addHeader((byte)0x2B,(byte)0x2F);
        if (target == null) {
            reply.addByte4((byte)0,(byte)0x6B,(byte)0,(byte)0);
        } else {
            reply.addByte2((byte)1,(byte)0);
            reply.addInt(length,2,false);
            reply.addString(message);
            reply.addByte((byte)0);
            if (target != source) {
                ChannelServerConnection targetConn = getNativeConn(name);
                boolean blocked = targetConn != null && targetConn.getNativeBot() != null && targetConn.getNativeBot().hasNativeBlock(sender);
                if (!blocked) writeWhisper(target,reply);
            }
        }
        writeWhisper(source,reply);
    }

    private PrintWriter whisperWriter(String name) {
        if (name == null || name.isEmpty()) return null;
        for (int i = 0; i < users; i++)
            if (usersocks[i] != null && name.equalsIgnoreCase(charnames[i])) return usersocks[i];
        return null;
    }

    private void writeWhisper(PrintWriter writer, Packet packet) {
        ChannelServerConnection.writeFrame(writer, packet.getHeader() + packet.getPacket());
    }

'''+text[end:]
        text=replace_once(text,'String user = this.charnames[i];','String user = this.charnames[i] == null ? "" : this.charnames[i];')
        text=replace_once(text,'    public void startRoom(int[] room, int map)', '''    public Packet startNativeSector(int[] room, String player, int number, int map, int seed) {
        Packet res = rooms[room[0]][room[1]].startNativeSector(player,number,map,seed);
        if (res != null) broadcastNativeRoomList(room[0]);
        return res;
    }
    public Packet finishNativeSector(int[] room, String player, int outcome, int token) {
        return rooms[room[0]][room[1]].finishNativeSector(player,outcome,token);
    }
    public Packet finishNativeBaseMatch(int[] room, String player, int winnerTeam, int token) {
        return rooms[room[0]][room[1]].finishNativeBaseMatch(player,winnerTeam,token);
    }
    public Packet checkNativeSectorDeath(int[] room, String player) {
        return rooms[room[0]][room[1]].checkNativeSectorDeath(player);
    }
    public void loadNativeSector(int[] room, String player) {
        Room target=rooms[room[0]][room[1]];
        if(target!=null)target.loadNativeSector(player);
    }
    public Packet nativeSectorMonsterDead(int[] room, String player, int num, int typ, int who) {
        return rooms[room[0]][room[1]].nativeSectorMonsterDead(player,num,typ,who);
    }
    public boolean nativeSectorActive(int[] room, String player) {
        return validRoom(room) && rooms[room[0]][room[1]].nativeSectorActive(player);
    }
    public Packet nativeSectorPickup(int[] room, String player, int kind, int type) {
        return rooms[room[0]][room[1]].nativeSectorPickup(player,kind,type);
    }
    public Packet nativeSectorResult(int[] room, String player, String report) {
        return rooms[room[0]][room[1]].nativeSectorResult(player,report);
    }
    public int useBrowserSectorHpPack(int[] room, String player, BotClass bot, int run, int packId) {
        return validRoom(room) ? rooms[room[0]][room[1]].useBrowserSectorHpPack(player,bot,run,packId) : -1;
    }
    public void reviveNativeSector(int[] room, String player, BotClass bot) {
        rooms[room[0]][room[1]].reviveNativeSector(player,bot);
    }
    public Packet returnNativeSector(int[] room, String player) {
        Packet res = rooms[room[0]][room[1]].returnNativeSector(player);
        broadcastNativeRoomList(room[0]);
        return res;
    }
    public Packet nativeSectorNetSysState(int[] room, String player, int reason) {
        if (!validRoom(room)) return null;
        Packet res = rooms[room[0]][room[1]].nativeSectorNetSysState(player, reason, this);
        if (res != null) broadcastNativeRoomList(room[0]);
        return res;
    }
    public boolean recordNativeHitInfo(int[] room, String player, int primaryHitScore, int secondaryHitScore) {
        return validRoom(room) && rooms[room[0]][room[1]].recordNativeHitInfo(player, primaryHitScore, secondaryHitScore);
    }
    public void recordNativeDeathInfo(int[] room, String player, int hitScore, int killerSlot, int deathReason) {
        if (validRoom(room)) rooms[room[0]][room[1]].recordNativeDeathInfo(player, hitScore, killerSlot, deathReason);
    }
    public void startRoom(int[] room, int map)''')
        text=replace_once(text,'private final int MAXROOMS = 300;', 'static final int MAXROOMS = 600; // 100 native room pages of six rows')
        text=replace_once(text,'for (int i = 0; i <= MAXROOMS; i++)','for (int i = 0; i < MAXROOMS; i++)')
        for signature in ('int addroom(', 'Packet addRoomPlayer(', 'void removeRoomPlayer('):
            text=replace_once(text,'public '+signature,'public synchronized '+signature)
        text=replace_once(text,'        debug("done");','        startNativeNoticePoller();\n        debug("done");')
        notice_path = json.dumps(str(ROOT/'runtime/state/server-notice.txt'), ensure_ascii=False)
        text=replace_once(text,'public synchronized Packet addRoomPlayer(int[] room,', '''private long nativeLastNoticeStamp = 0L;
private void startNativeNoticePoller() {
    final String noticePath = System.getenv("BOTS_SERVER_NOTICE_FILE") != null && !System.getenv("BOTS_SERVER_NOTICE_FILE").isEmpty()
        ? System.getenv("BOTS_SERVER_NOTICE_FILE") : '''+notice_path+''';
    try {
        java.nio.file.Path p = java.nio.file.Paths.get(noticePath);
        if (java.nio.file.Files.isRegularFile(p)) {
            String raw = new String(java.nio.file.Files.readAllBytes(p), java.nio.charset.StandardCharsets.UTF_8).trim();
            int tab = raw.indexOf('\\t');
            if (tab > 0) nativeLastNoticeStamp = Long.parseLong(raw.substring(0, tab));
        }
    } catch (Exception ignored) {}
    java.util.concurrent.ScheduledExecutorService sched = java.util.concurrent.Executors.newSingleThreadScheduledExecutor(r -> {
        Thread t = new Thread(r, "native-notice-poller");
        t.setDaemon(true);
        return t;
    });
    sched.scheduleAtFixedRate(() -> {
        try {
            java.nio.file.Path p = java.nio.file.Paths.get(noticePath);
            if (!java.nio.file.Files.isRegularFile(p)) return;
            String raw = new String(java.nio.file.Files.readAllBytes(p), java.nio.charset.StandardCharsets.UTF_8).trim();
            int tab = raw.indexOf('\\t');
            if (tab <= 0) return;
            long stamp = Long.parseLong(raw.substring(0, tab));
            if (stamp > nativeLastNoticeStamp) {
                nativeLastNoticeStamp = stamp;
                String msg = raw.substring(tab + 1).trim();
                if (!msg.isEmpty()) broadcastNotice(msg);
            }
        } catch (Exception ignored) {}
    }, 2, 2, java.util.concurrent.TimeUnit.SECONDS);
}
public boolean validRoom(int[] room) {
        return room!=null && room.length==2 && room[0]>=0 && room[0]<3 && room[1]>=0 && room[1]<MAXROOMS && rooms[room[0]][room[1]]!=null;
    }
    public Packet roomSnapshot(int[] room) { return rooms[room[0]][room[1]].getRoomPacket(); }
    public Room peerRoom(int[] room) { return validRoom(room) ? rooms[room[0]][room[1]] : null; }
    public void roomMessage(int[] room, String message) { roomMessage(room, message, null, false); }
    public void roomMessage(int[] room, String message, String charna, boolean isgm) {
        Packet packet=new Packet(); packet.addHeader((byte)0x1A,(byte)0x27);
        packet.addString(formatGmChatPacket(message, charna, isgm));
        rooms[room[0]][room[1]].writeRoomAll(packet);
    }
    public String formatGmChatPacket(String msg, String charna, boolean isgm) {
        if (!isgm || msg == null) return msg;
        try {
            byte[] stringbyte = msg.getBytes("ISO8859-1");
            if (stringbyte.length > 5) {
                stringbyte[4] = 0x01;
                stringbyte[5] = 0x00;
            }
            String formatted = new String(stringbyte, "ISO8859-1");
            if (charna != null && !charna.isEmpty() && formatted.length() >= 6) {
                String plainPrefix = "[" + charna + "]";
                String gmPrefix = "[*" + charna + "*]";
                int idx = formatted.indexOf(plainPrefix, 6);
                if (idx == 6) {
                    formatted = formatted.substring(0, 6) + gmPrefix + formatted.substring(6 + plainPrefix.length());
                }
            }
            return formatted;
        } catch (Exception e) {
            return msg;
        }
    }
    public void broadcastNotice(String text) {
        if (text == null) return;
        String cleaned = text.trim();
        if (cleaned.isEmpty()) return;
        byte[] pkt = BotClass.nativeChatPacketBytes(2, "[Notice] " + cleaned);
        for (ChannelServerConnection conn : nativeConns.values()) {
            if (conn != null && conn.getNativeBot() != null) relayRaw(conn, pkt);
        }
    }
    public int[] findQuickJoinRoom(int targetRule) {
        return findQuickJoinRoom(targetRule, null);
    }
    public int[] findQuickJoinRoom(int targetRule, BotClass joiner) {
        int cmode = targetRule==2 ? 0 : targetRule==3 ? 2 : 1;
        for (int i = 0; i < MAXROOMS; i++) {
            Room r = rooms[cmode][i];
            if (r == null || r.isEmpty()) continue;
            if (r.getType() != targetRule) continue;
            if (r.getStatus() != 1) continue;
            String pass = r.getPass();
            if (pass != null && !pass.trim().isEmpty()) continue;
            if (!r.hasOpenSlot()) continue;
            if (joiner != null && (r.isKickBanned(joiner.getName()) || !r.levelAllowed(joiner.getLevel()))) continue;
            return new int[]{cmode, i};
        }
        return null;
    }
    public synchronized Packet addRoomPlayer(int[] room,''')
        text=replace_once(text,'packet.addByte((byte) ((i + (6 * page)) + firstnr));\n                packet.addByte((byte) mode);','packet.addInt(this.rooms[cmode][i + (6 * page)].getNativeNumber(), 2, false);')
        text=replace_once(text,'packet.addByte((byte) this.rooms[cmode][i + (6 * page)].getLevel());\n                packet.addByte4((byte) 0x00, (byte) 0x00, (byte) 0x00, (byte) 0x00);','packet.addByte((byte) this.rooms[cmode][i + (6 * page)].getLevel());\n                packet.addByte4((byte) this.rooms[cmode][i + (6 * page)].getMinLevel(), (byte) this.rooms[cmode][i + (6 * page)].getMaxLevel(), (byte) 0x00, (byte) 0x00);')
        text=replace_once(text,'packet.addByte((byte) 0x02);\n                packet.addByte((byte) 0x08);','packet.addByte((byte) this.rooms[cmode][i + (6 * page)].getType());\n                packet.addByte((byte) this.rooms[cmode][i + (6 * page)].getCapacity());')
        text=replace_once(text,'if (this.rooms[room[0]][room[1]].removePlayer(player))','if (!validRoom(room)) return;\n        if (this.rooms[room[0]][room[1]].removePlayer(player))')
        start=text.index('public void writeMessage(');end=text.index('public String[] getaddpacket(',start)
        section=text[start:end]
        section=replace_once(section,'if (usersocks[i] == null)','if (usersocks[i] == null || status[i] != 1)')
        section=replace_once(section,'''            if (isgm)
            {
                byte[] stringbyte = msg.getBytes("ISO8859-1");
                stringbyte[4] = 0x01;
                packet.addString(new String(stringbyte));
            }''','''            if (isgm)
            {
                packet.addString(formatGmChatPacket(msg, charna, true));
            }''')
        text=text[:start]+section+text[end:]
        text=replace_once(text,'    SQLDatabase sql;','''    SQLDatabase sql;
    private final java.util.concurrent.ConcurrentHashMap<String, ChannelServerConnection> nativeConns = new java.util.concurrent.ConcurrentHashMap<>();
    private final java.util.concurrent.ConcurrentHashMap<String, NativeTradeSession> activeTrades = new java.util.concurrent.ConcurrentHashMap<>();
    private final java.util.concurrent.ConcurrentHashMap<String, String> pendingTradeInvites = new java.util.concurrent.ConcurrentHashMap<>();
    private final java.util.concurrent.ConcurrentHashMap<String, String> pendingGuildInvites = new java.util.concurrent.ConcurrentHashMap<>();
    private final java.util.concurrent.ExecutorService nativeRelayExec = java.util.concurrent.Executors.newSingleThreadExecutor(new java.util.concurrent.ThreadFactory() {
        public Thread newThread(Runnable r) { Thread t = new Thread(r, "native-social-relay"); t.setDaemon(true); return t; }
    });
    public void relayRaw(final ChannelServerConnection target, final byte[] raw) {
        if (target == null || raw == null) return;
        nativeRelayExec.execute(new Runnable() {
            public void run() { target.sendRawBytes(raw); }
        });
    }

    public static final class NativeTradeSession {
        public final String p1;
        public final String p2;
        public boolean closed;
        public boolean p1Complete;
        public boolean p1Accept;
        public final int[] p1Slots = {-1, -1, -1};
        public final int[] p1Ids = {0, 0, 0};
        public final int[] p1Durs = {0, 0, 0};
        public final int[] p1Flags = {0, 0, 0};
        public int p1Gigas;
        public int p1Botstract;
        public boolean p2Complete;
        public boolean p2Accept;
        public final int[] p2Slots = {-1, -1, -1};
        public final int[] p2Ids = {0, 0, 0};
        public final int[] p2Durs = {0, 0, 0};
        public final int[] p2Flags = {0, 0, 0};
        public int p2Gigas;
        public int p2Botstract;
        public NativeTradeSession(String a, String b) { this.p1 = a; this.p2 = b; }
        public boolean isP1(String who) { return who.equalsIgnoreCase(p1); }
        public String partnerOf(String who) { return isP1(who) ? p2 : p1; }
    }

    public void registerNativeConn(String name, ChannelServerConnection conn) {
        if (name == null || name.isEmpty() || conn == null) return;
        nativeConns.put(name.toLowerCase(), conn);
    }
    public ChannelServerConnection getNativeConn(String name) {
        return (name == null || name.isEmpty()) ? null : nativeConns.get(name.toLowerCase());
    }
    public boolean isOnlineInLobby(String name) {
        int idx = name == null ? -1 : getNum(name);
        return idx >= 0 && idx < status.length && status[idx] == 1 && usersocks[idx] != null;
    }
    public boolean isCharOnline(String name) {
        if (name == null || name.isEmpty()) return false;
        for (int i = 0; i < users; i++) {
            if (charnames[i] != null && charnames[i].equalsIgnoreCase(name)) return true;
        }
        return false;
    }
    public void onNativeDisconnect(String name) {
        if (name == null || name.isEmpty()) return;
        String key = name.toLowerCase();
        nativeConns.remove(key);
        pendingTradeInvites.remove(key);
        pendingGuildInvites.remove(key);
        NativeTradeSession tr = activeTrades.get(key);
        if (tr != null && closeNativeTrade(tr)) {
            String partner = tr.partnerOf(name);
            ChannelServerConnection pc = getNativeConn(partner);
            if (pc != null) {
                byte[] cancelPkt = BotClass.nativePacketBytes(0x2734, new byte[17]);
                relayRaw(pc, cancelPkt);
            }
        }
        notifyNativeFriendsStatus(name);
    }
    public void notifyNativeFriendsStatus(String who) {
        if (who == null || who.isEmpty()) return;
        for (ChannelServerConnection conn : nativeConns.values()) {
            if (conn != null && conn.getNativeBot() != null && !who.equalsIgnoreCase(conn.getNativeBot().getName())) {
                if (conn.getNativeBot().hasNativeFriend(who)) {
                    relayRaw(conn, conn.getNativeBot().nativeFriendListPacket(0x2F0E, this));
                }
            }
        }
    }
    public java.util.List<ChannelServerConnection> collectNativeFriends(String who) {
        java.util.List<ChannelServerConnection> peers = new java.util.ArrayList<>();
        if (who == null || who.isEmpty()) return peers;
        for (ChannelServerConnection conn : nativeConns.values()) {
            if (conn != null && conn.getNativeBot() != null && !who.equalsIgnoreCase(conn.getNativeBot().getName())) {
                if (conn.getNativeBot().hasNativeFriend(who)) peers.add(conn);
            }
        }
        return peers;
    }
    public void refreshCollectedFriends(java.util.List<ChannelServerConnection> peers) {
        if (peers == null) return;
        for (ChannelServerConnection conn : peers) {
            if (conn != null && conn.getNativeBot() != null) {
                relayRaw(conn, conn.getNativeBot().nativeFriendListPacket(0x2F0E, this));
            }
        }
    }
    public void guildMessage(int guildId, String msg) {
        if (guildId <= 0) return;
        byte[] raw = BotClass.nativePacketBytes(0x271A, msg);
        for (ChannelServerConnection conn : nativeConns.values()) {
            if (conn != null && conn.getNativeBot() != null && conn.getNativeBot().getGuildId() == guildId) {
                relayRaw(conn, raw);
            }
        }
    }
    public NativeTradeSession getNativeTrade(String name) {
        return name == null ? null : activeTrades.get(name.toLowerCase());
    }
    public boolean isInNativeTrade(String name) {
        return getNativeTrade(name) != null || (name != null && pendingTradeInvites.containsKey(name.toLowerCase()));
    }
    public void setPendingTradeInvite(String target, String sender) {
        pendingTradeInvites.put(target.toLowerCase(), sender);
    }
    public String consumePendingTradeInvite(String target) {
        return pendingTradeInvites.remove(target.toLowerCase());
    }
    public NativeTradeSession startNativeTrade(String p1, String p2) {
        NativeTradeSession s = new NativeTradeSession(p1, p2);
        activeTrades.put(p1.toLowerCase(), s);
        activeTrades.put(p2.toLowerCase(), s);
        return s;
    }
    public boolean closeNativeTrade(NativeTradeSession s) {
        synchronized (s) {
            if (s.closed) return false;
            s.closed = true;
            activeTrades.remove(s.p1.toLowerCase(), s);
            activeTrades.remove(s.p2.toLowerCase(), s);
            return true;
        }
    }
    public void setPendingGuildInvite(String target, String inviter) {
        pendingGuildInvites.put(target.toLowerCase(), inviter);
    }
    public String consumePendingGuildInvite(String target) {
        return pendingGuildInvites.remove(target.toLowerCase());
    }
    public void broadcastNativeRoomList(int cmode) {
        int targetLobbyMode = cmode == 0 ? 1 : cmode == 1 ? 0 : 2;
        for (ChannelServerConnection conn : nativeConns.values()) {
            if (conn != null && conn.getNativeBot() != null && !validRoom(conn.getNativeBot().getRoom())) {
                if (conn.getLobbyMode() == targetLobbyMode) {
                    Packet p = getroompacket(conn.getLobbyMode(), conn.getLobbyPage());
                    try {
                        relayRaw(conn, (p.getHeader() + p.getPacket()).getBytes("ISO8859-1"));
                    } catch (Exception ignored) {}
                }
            }
        }
    }
    public void broadcastNativeGuildRoster(int guildId, BotClass sourceBot) {
        if (guildId <= 0 || sourceBot == null) return;
        byte[] membersPkt = sourceBot.nativeGuildMembersPacket(guildId);
        byte[] infoPkt = sourceBot.nativeGuildInfoPacket(guildId);
        for (ChannelServerConnection conn : nativeConns.values()) {
            if (conn != null && conn.getNativeBot() != null && conn.getNativeBot().getGuildId() == guildId) {
                relayRaw(conn, membersPkt);
                relayRaw(conn, infoPkt);
            }
        }
    }
    public void broadcastNativeGuildNotice(int guildId, String notice) {
        if (guildId <= 0 || notice == null) return;
        String cleaned = notice.trim();
        if (cleaned.isEmpty()) return;
        byte[] pkt = BotClass.nativeChatPacketBytes(8, "[Guild Notice] " + cleaned);
        for (ChannelServerConnection conn : nativeConns.values()) {
            if (conn != null && conn.getNativeBot() != null && conn.getNativeBot().getGuildId() == guildId) {
                relayRaw(conn, pkt);
            }
        }
    }
    public void toggleRoomSlotClosed(int[] room, String requester, int targetSlot) {
        if (!validRoom(room)) return;
        if (this.rooms[room[0]][room[1]].toggleSlotClosed(requester, targetSlot)) {
            broadcastNativeRoomList(room[0]);
        }
    }
    public Packet updateRoomPassword(int[] room, String caller, String newPass) {
        if (!validRoom(room)) return null;
        Packet res = this.rooms[room[0]][room[1]].setRoomPassword(caller, newPass);
        broadcastNativeRoomList(room[0]);
        return res;
    }
    public void toggleRoomTeam(int[] room, int slot) {
        if (!validRoom(room)) return;
        this.rooms[room[0]][room[1]].toggleTeam(slot);
    }
    public void kickRoomSlot(int[] room, String requester, int targetSlot) {
        if (!validRoom(room)) return;
        String kicked = this.rooms[room[0]][room[1]].kickSlot(requester, targetSlot);
        if (kicked != null && !kicked.isEmpty()) {
            if (isCharOnline(kicked)) setStatus(kicked, 1);
            broadcastNativeRoomList(room[0]);
        }
    }''')
        text=replace_once(text,'int addroom(int mode, String cname,','int addroom(int mode, int rule, int capacity, int minLevel, int maxLevel, String cname,')
        text=replace_once(text,'                //writelobbyall(owner, getaddpacketroom(room));\n                return i;','''                this.rooms[mode][i].setGameRule(rule);
                this.rooms[mode][i].setCapacity(capacity);
                this.rooms[mode][i].setLevelLimits(minLevel, maxLevel);
                final int hookMode = mode;
                this.rooms[mode][i].setNativeRoomListHook(new Runnable() { public void run() { broadcastNativeRoomList(hookMode); } });
                broadcastNativeRoomList(mode);
                return i;''')
        text=replace_once(text,'        return this.rooms[room[0]][room[1]].addPlayer(bot.getName(), pass, ip, socks, bot);','''        Packet joined = this.rooms[room[0]][room[1]].addPlayer(bot.getName(), pass, ip, socks, bot);
        if (joined != null && joined.getLen() == 1715) broadcastNativeRoomList(room[0]);
        return joined;''')
        text=replace_once(text,'        //writelobbyall("", getdelpacketroom(room));\n        }\n\n    }','''        //writelobbyall("", getdelpacketroom(room));
        }
        broadcastNativeRoomList(room[0]);
    }''')
        text=replace_once(text,'        this.rooms[room[0]][room[1]].setMap(map);','''        this.rooms[room[0]][room[1]].setMap(map);
        broadcastNativeRoomList(room[0]);''')
        text,count=re.subn(r'usersocks\[(i|num)\]\.write\(([^\n]+)\);\n[ ]+usersocks\[\1\]\.flush\(\);',
                           r'ChannelServerConnection.writeFrame(usersocks[\1], \2);',text)
        if count!=4:raise RuntimeError('Lobby packet writers changed')
    elif name=='BotClass.java':
        text=replace_once(text,'''    public int sorteiaDrop()
    {
        try {''','''    public int sorteiaDrop()
    {
        return sorteiaDrop(false);
    }

    public int sorteiaDrop(boolean allItems)
    {
        try {''')
        text=replace_once(text,'''    public int sorteiaDrop(boolean allItems)
    {
        try {
            ResultSet rs = sql.doquery(
                "SELECT id FROM bout_items WHERE buyable=1 AND part IN (1,2,3) AND buy>0"
                + " AND reqlevel <= " + (this.level + 10)
                + " AND (bot = " + this.bottype + " OR bot = 0)"''','''    public int sorteiaDrop(boolean allItems)
    {
        try {
            int dropWin = ChannelServer.NativeServerConfig.load().sectorDropLevelWindow;
            ResultSet rs = sql.doquery(
                "SELECT id FROM bout_items WHERE buyable=1 AND buy>0"
                + " AND reqlevel <= " + (this.level + dropWin)
                + (allItems ? "" : " AND part IN (1,2,3) AND (bot = " + this.bottype + " OR bot = 0)")''')
        text=replace_once(text,'''            ResultSet rs = sql.doquery("SELECT * FROM bout_characters WHERE username='"+ this.account +"' LIMIT 1");''','''            ResultSet rs = sql.doqueryPrepared("SELECT * FROM bout_characters WHERE username=? LIMIT 1", this.account);''')
        text=replace_once(text,'''            rs = sql.doquery("SELECT * FROM bout_inventory WHERE name='"+ this.botname +"' LIMIT 1");''','''            rs = sql.doqueryPrepared("SELECT * FROM bout_inventory WHERE name=? LIMIT 1", this.botname);''')
        text=replace_once(text,'''            rs = sql.doquery("SELECT coins FROM bout_users WHERE username='"+ this.account +"' LIMIT 1");''','''            rs = sql.doqueryPrepared("SELECT coins FROM bout_users WHERE username=? LIMIT 1", this.account);''')
        text=replace_once(text,'''    protected int createbot(String username, String name, int bottype)
    {
        int anwser = sql.doupdate("INSERT INTO `bout_characters` (`username`, `name`, `bot`)"
        +"VALUES ('"+username+"', '"+name+"', "+bottype+")");
        sql.doupdate("INSERT INTO `bout_inventory` (`name`) VALUES ('"+name+"')");
        return anwser;
    }''','''    protected int createbot(String username, String name, int bottype)
    {
        ChannelServer.NativeServerConfig cfg = ChannelServer.NativeServerConfig.load();
        ChannelServer.NativeClassOverrides clsOv = ChannelServer.NativeClassOverrides.load();
        int anwser = sql.doupdatePrepared(
            "INSERT INTO `bout_characters` (`username`, `name`, `bot`, `level`, `hp`, `gigas`, `attmin`, `attmax`, `attmintrans`, `attmaxtrans`, `botstract`) "
            + "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            username, name, Integer.valueOf(bottype), Integer.valueOf(cfg.startingLevel),
            Integer.valueOf(clsOv.getInt(bottype, "startingHp", cfg.startingHp, 1, 32000)),
            Integer.valueOf(cfg.startingGigas),
            Integer.valueOf(clsOv.getInt(bottype, "startingAttMin", cfg.startingAttMin, 1, 32000)),
            Integer.valueOf(clsOv.getInt(bottype, "startingAttMax", cfg.startingAttMax, 1, 32000)),
            Integer.valueOf(clsOv.getInt(bottype, "startingAttMinTrans", cfg.startingAttMinTrans, 1, 32000)),
            Integer.valueOf(clsOv.getInt(bottype, "startingAttMaxTrans", cfg.startingAttMaxTrans, 1, 32000)),
            Integer.valueOf(cfg.startingBotStract));
        sql.doupdatePrepared("INSERT INTO `bout_inventory` (`name`) VALUES (?)", name);
        if (cfg.startingStashTabs > 1) {
            sql.doupdate("CREATE TABLE IF NOT EXISTS bout_stash (name varchar(25) NOT NULL PRIMARY KEY, count int NOT NULL DEFAULT 1, items varchar(600) NOT NULL DEFAULT '') ENGINE=InnoDB DEFAULT CHARSET=latin1");
            StringBuilder zeros = new StringBuilder();
            for (int zi = 0; zi < 50; zi++) { if (zi > 0) zeros.append(','); zeros.append('0'); }
            sql.doupdatePrepared("INSERT IGNORE INTO bout_stash (name, count, items) VALUES (?, ?, ?)",
                name, Integer.valueOf(cfg.startingStashTabs), zeros.toString());
        }
        return anwser;
    }''')
        text=replace_once(text,'''    public int deleteBot(String charname, String username){
        int anwser = sql.doupdate("DELETE FROM `bout_characters` WHERE `username` = '"+username+"' and `name` = '"+charname+"'");
        return anwser;
    }''','''    public int deleteBot(String charname, String username){
        return sql.doupdatePrepared("DELETE FROM `bout_characters` WHERE `username` = ? AND `name` = ?", username, charname);
    }''')
        text=replace_once(text,'''        ResultSet rs = sql.doquery("SELECT * FROM bout_characters WHERE username='"+ this.account +"' LIMIT 1");''','''        ResultSet rs = sql.doqueryPrepared("SELECT * FROM bout_characters WHERE username=? LIMIT 1", this.account);''')
        text=replace_once(text,'''        sql.doupdate("UPDATE `bout_characters` SET " +
                "`bot` = "+this.bottype+"," +
                "`exp` = "+this.exp+"," +
                "`level` = "+this.level+"," +
                "`hp` = "+this.hp+"," +
                "`gigas` = "+this.gigas+"," +
                "`attmin` = "+this.attmin+"," +
                "`attmax` = "+this.attmax+"," +
                "`attmintrans` = "+this.attmintrans+"," +
                "`attmaxtrans` = "+this.attmaxtrans+"," +
                "`specialtrans` = "+this.spectrans+"," +
                "`rangeatt` = "+this.rangeatt+"," +
                "`botstract` = "+this.botstract+
                " WHERE name = '"+this.botname+"'");''','''        sql.doupdatePrepared("UPDATE `bout_characters` SET " +
                "`bot` = ?, `exp` = ?, `level` = ?, `hp` = ?, `gigas` = ?, " +
                "`attmin` = ?, `attmax` = ?, `attmintrans` = ?, `attmaxtrans` = ?, " +
                "`specialtrans` = ?, `rangeatt` = ?, `botstract` = ? WHERE name = ?",
                Integer.valueOf(this.bottype), Integer.valueOf(this.exp), Integer.valueOf(this.level),
                Integer.valueOf(this.hp), Integer.valueOf(this.gigas), Integer.valueOf(this.attmin),
                Integer.valueOf(this.attmax), Integer.valueOf(this.attmintrans), Integer.valueOf(this.attmaxtrans),
                Integer.valueOf(this.spectrans), Integer.valueOf(this.rangeatt), Integer.valueOf(this.botstract),
                this.botname);''')
        text=replace_once(text,'''        sql.doupdate("UPDATE `bout_inventory` SET " +
                "`item1` = "+this.inventitems[0]+"," +
                "`item2` = "+this.inventitems[1]+"," +
                "`item3` = "+this.inventitems[2]+"," +
                "`item4` = "+this.inventitems[3]+"," +
                "`item5` = "+this.inventitems[4]+"," +
                "`item6` = "+this.inventitems[5]+"," +
                "`item7` = "+this.inventitems[6]+"," +
                "`item8` = "+this.inventitems[7]+"," +
                "`item9` = "+this.inventitems[8]+"," +
                "`item10` = "+this.inventitems[9]+
                " WHERE name = '"+this.botname+"'");''','''        sql.doupdatePrepared("UPDATE `bout_inventory` SET " +
                "`item1` = ?, `item2` = ?, `item3` = ?, `item4` = ?, `item5` = ?, " +
                "`item6` = ?, `item7` = ?, `item8` = ?, `item9` = ?, `item10` = ? WHERE name = ?",
                Integer.valueOf(this.inventitems[0]), Integer.valueOf(this.inventitems[1]),
                Integer.valueOf(this.inventitems[2]), Integer.valueOf(this.inventitems[3]),
                Integer.valueOf(this.inventitems[4]), Integer.valueOf(this.inventitems[5]),
                Integer.valueOf(this.inventitems[6]), Integer.valueOf(this.inventitems[7]),
                Integer.valueOf(this.inventitems[8]), Integer.valueOf(this.inventitems[9]),
                this.botname);''')
        text=replace_once(text,'''        sql.doupdate("UPDATE `bout_users` SET `coins` = "+this.coins+" WHERE username='"+ this.account +"'");''','''        sql.doupdatePrepared("UPDATE `bout_users` SET `coins` = ? WHERE username = ?", Integer.valueOf(this.coins), this.account);''')
        text=replace_once(text,'''        sql.doupdate("UPDATE `bout_characters` SET " +
                "`equiphead` = "+this.equipitemspart[0]+"," +
                "`equipbody` = "+this.equipitemspart[1]+"," +
                "`equiparm` = "+this.equipitemspart[2]+"," +
                "`equipminibot` = "+this.equipitemsgear[0]+"," +
                "`equipgun` = "+this.equipitemsgear[1]+"," +
                "`equipefield` = "+this.equipitemsgear[2]+"," +
                "`equipwing` = "+this.equipitemsgear[3]+"," +
                "`equipshield` = "+this.equipitemsgear[4]+"," +
                "`equiparmpart` = "+this.equipitemsgear[5]+"," +
                "`equipflag1` = "+this.equipitemsgear[6]+"," +
                "`equipflag2` = "+this.equipitemsgear[7]+"," +
                "`equippassivskill` = "+this.equipitemspack[0]+"," +
                "`equipaktivskill` = "+this.equipitemspack[1]+"," +
                "`equippack` = "+this.equipitemspack[2]+"," +
                "`equiptransbot` = "+this.equipitemspack[3]+"," +
                "`equipmerc` = "+this.equipitemspack[4]+"," +
                "`equipmerc2` = "+this.equipitemspack[5]+"," +
                "`equipheadcoin` = "+this.equipitemscoin[0]+"," +
                "`equipminibotcoin` = "+this.equipitemscoin[1]+
                " WHERE name = '"+this.botname+"'");''','''        sql.doupdatePrepared("UPDATE `bout_characters` SET " +
                "`equiphead` = ?, `equipbody` = ?, `equiparm` = ?, " +
                "`equipminibot` = ?, `equipgun` = ?, `equipefield` = ?, `equipwing` = ?, " +
                "`equipshield` = ?, `equiparmpart` = ?, `equipflag1` = ?, `equipflag2` = ?, " +
                "`equippassivskill` = ?, `equipaktivskill` = ?, `equippack` = ?, `equiptransbot` = ?, " +
                "`equipmerc` = ?, `equipmerc2` = ?, `equipheadcoin` = ?, `equipminibotcoin` = ? WHERE name = ?",
                Integer.valueOf(this.equipitemspart[0]), Integer.valueOf(this.equipitemspart[1]),
                Integer.valueOf(this.equipitemspart[2]), Integer.valueOf(this.equipitemsgear[0]),
                Integer.valueOf(this.equipitemsgear[1]), Integer.valueOf(this.equipitemsgear[2]),
                Integer.valueOf(this.equipitemsgear[3]), Integer.valueOf(this.equipitemsgear[4]),
                Integer.valueOf(this.equipitemsgear[5]), Integer.valueOf(this.equipitemsgear[6]),
                Integer.valueOf(this.equipitemsgear[7]), Integer.valueOf(this.equipitemspack[0]),
                Integer.valueOf(this.equipitemspack[1]), Integer.valueOf(this.equipitemspack[2]),
                Integer.valueOf(this.equipitemspack[3]), Integer.valueOf(this.equipitemspack[4]),
                Integer.valueOf(this.equipitemspack[5]), Integer.valueOf(this.equipitemscoin[0]),
                Integer.valueOf(this.equipitemscoin[1]), this.botname);''')
        text=replace_once(text,'''            ResultSet rs = sql.doquery(
                // Escala com o level, mas sem usar reqlevel como trava dura (a tabela do
                // banco nao bate com a do cliente): o drop acompanha a progressao usando
                // uma folga generosa, para nao cair item inutil nem inalcancavel.
                "SELECT id FROM bout_items WHERE buyable=1 AND part IN (1,2,3) AND buy>0"
                + " AND reqlevel <= " + (this.level + 10)
                + " AND (bot = " + this.bottype + " OR bot = 0)"
                + " ORDER BY RAND() LIMIT 1");''','''            ResultSet rs = sql.doqueryPrepared(
                "SELECT id FROM bout_items WHERE buyable=1 AND part IN (1,2,3) AND buy>0"
                + " AND reqlevel <= ? AND (bot = ? OR bot = 0) ORDER BY RAND() LIMIT 1",
                Integer.valueOf(this.level + 10), Integer.valueOf(this.bottype));''')
        text=replace_once(text,'''        try (PreparedStatement query = sql.con.prepareStatement("SELECT * FROM bout_characters WHERE name=? LIMIT 1"))
        {
            query.setString(1, target);
            try (ResultSet rs = query.executeQuery())
            {
                if (!rs.next()) return null;''','''        try
        {
            try (ResultSet rs = sql.doqueryPrepared("SELECT * FROM bout_characters WHERE name=? LIMIT 1", target))
            {
                if (rs == null || !rs.next()) return null;''')
        text=replace_once(text,'''    public static int expToNext(int lvl)
    {
        if (lvl < 1) lvl = 1;
        return 100 + (lvl * lvl * 20);
    }''','''    public static int expToNext(int lvl)
    {
        if (lvl < 1) lvl = 1;
        ChannelServer.NativeServerConfig cfg = ChannelServer.NativeServerConfig.load();
        long req = (long) cfg.levelExpConstant + ((long) lvl * (long) lvl * (long) cfg.levelExpSquaredCoefficient);
        return (int) Math.max(1L, Math.min(Integer.MAX_VALUE, req));
    }''')
        text=replace_once(text,'''            int reqlvl = rs.getInt("reqlevel");
            if (reqlvl > this.level)
                debug("equip: item " + aid + " pede level " + reqlvl + " no banco e o char tem "
                      + this.level + " -- permitido (o cliente exibe outro valor)");''','''            int reqlvl = rs.getInt("reqlevel");
            Integer ovLvl = ChannelServer.NativeShopOverrides.load().reqLevel(aid);
            if (ovLvl != null) reqlvl = ovLvl.intValue();
            if (ChannelServer.NativeServerConfig.load().enforceEquipLevelGate && reqlvl > this.level)
            {
                packet.addPacketHead((byte)0x00, (byte)0x60);
                return packet;
            }''')
        start=text.index('    public int addExp(int amount)')
        end=text.index('    public static final int MAX_LEVEL = 125;',start)
        text=text[:start]+'''    private static final class NativeProgression {
        int exp, level, hp, attmin, attmax, attmintrans, attmaxtrans, botType;

        NativeProgression(int exp, int level, int hp, int attmin, int attmax, int attmintrans, int attmaxtrans) {
            this(exp, level, hp, attmin, attmax, attmintrans, attmaxtrans, 0);
        }

        NativeProgression(int exp, int level, int hp, int attmin, int attmax, int attmintrans, int attmaxtrans, int botType) {
            this.exp=exp;
            this.level=level;
            this.hp=hp;
            this.attmin=attmin;
            this.attmax=attmax;
            this.attmintrans=attmintrans;
            this.attmaxtrans=attmaxtrans;
            this.botType=botType;
        }

        int addExp(int amount) {
            if (amount <= 0) return 0;
            ChannelServer.NativeServerConfig cfg = ChannelServer.NativeServerConfig.load();
            ChannelServer.NativeClassOverrides clsOv = ChannelServer.NativeClassOverrides.load();
            int cap = Math.max(1, Math.min(MAX_LEVEL, cfg.levelCap));
            long remaining=(long) exp+amount;
            int originalLevel=level;
            while (level < cap && remaining >= expToNext(level)) {
                remaining -= expToNext(level);
                level++;
                hp=Math.min(32000,hp+clsOv.getInt(botType, "levelUpHpGain", cfg.levelUpHpGain, 0, 5000));
                attmin=Math.min(32000,attmin+clsOv.getInt(botType, "levelUpAttMinGain", cfg.levelUpAttMinGain, 0, 1000));
                attmax=Math.min(32000,attmax+clsOv.getInt(botType, "levelUpAttMaxGain", cfg.levelUpAttMaxGain, 0, 1000));
                attmintrans=Math.min(32000,attmintrans+clsOv.getInt(botType, "levelUpAttMinTransGain", cfg.levelUpAttMinTransGain, 0, 1000));
                attmaxtrans=Math.min(32000,attmaxtrans+clsOv.getInt(botType, "levelUpAttMaxTransGain", cfg.levelUpAttMaxTransGain, 0, 1000));
            }
            exp=level >= cap ? 0 : (int)remaining;
            return level-originalLevel;
        }
    }

    private void applyNativeProgression(NativeProgression progression) {
        exp=progression.exp;
        level=progression.level;
        hp=progression.hp;
        attmin=progression.attmin;
        attmax=progression.attmax;
        attmintrans=progression.attmintrans;
        attmaxtrans=progression.attmaxtrans;
    }

    public synchronized int addExp(int amount) {
        if (amount <= 0) return 0;
        NativeProgression progression=new NativeProgression(exp,level,hp,attmin,attmax,attmintrans,attmaxtrans,this.bottype);
        int levels=progression.addExp(amount);
        applyNativeProgression(progression);
        updateBot();
        return levels;
    }

'''+text[end:]
        text=replace_once(text,'    public static final int MAX_LEVEL = 125;','''    /** Returns the number of levels gained, or -1 if the result could not be saved. */
    public synchronized int grantNativeSectorReward(int exp, int gigas)
    {
        if (exp <= 0 && gigas <= 0) return 0;
        if (sql == null || botname == null) return -1;
        int levels=0, balance=0;
        NativeProgression progression=null;
        boolean committed=false;
        try (Connection db=sql.openNativeCommerceConnection()) {
            db.setAutoCommit(false);
            try {
                try (PreparedStatement query=db.prepareStatement(
                        "SELECT exp,level,hp,attmin,attmax,attmintrans,attmaxtrans,gigas FROM bout_characters WHERE name=? FOR UPDATE")) {
                    query.setString(1,botname);
                    try (ResultSet row=query.executeQuery()) {
                        if (!row.next()) throw new SQLException("Character missing");
                        progression=new NativeProgression(row.getInt(1),row.getInt(2),row.getInt(3),row.getInt(4),
                                row.getInt(5),row.getInt(6),row.getInt(7));
                        balance=(int)Math.min(Integer.MAX_VALUE,(long)row.getInt(8)+Math.max(0,gigas));
                    }
                }
                levels=progression.addExp(exp);
                try (PreparedStatement update=db.prepareStatement(
                        "UPDATE bout_characters SET exp=?,level=?,hp=?,attmin=?,attmax=?,attmintrans=?,attmaxtrans=?,gigas=? WHERE name=?")) {
                    update.setInt(1,progression.exp);
                    update.setInt(2,progression.level);
                    update.setInt(3,progression.hp);
                    update.setInt(4,progression.attmin);
                    update.setInt(5,progression.attmax);
                    update.setInt(6,progression.attmintrans);
                    update.setInt(7,progression.attmaxtrans);
                    update.setInt(8,balance);
                    update.setString(9,botname);
                    if (update.executeUpdate()!=1) throw new SQLException("Character reward update failed");
                }
                db.commit();
                committed=true;
            } catch (SQLException error) {
                db.rollback();
                throw error;
            }
        } catch (SQLException error) {
            debug("Match reward persistence failed: "+error.getMessage());
            if (!committed) return -1;
        }
        this.gigas=balance;
        applyNativeProgression(progression);
        return levels;
    }

    public synchronized void grantNativeGuildPoints(int pts)
    {
        if (pts <= 0 || this.sql == null) return;
        double mult = ChannelServer.NativeServerConfig.load().guildPointsMultiplier;
        int scaled = (int) Math.min(Integer.MAX_VALUE, Math.round(pts * mult));
        if (scaled <= 0) return;
        ensureSocialTables();
        sql.doupdatePrepared(
                "UPDATE bout_guild_members AS member JOIN bout_guilds AS guild ON guild.id=member.guild_id "
                + "SET member.points=LEAST(2147483647, member.points+?), "
                + "guild.points=LEAST(2147483647, guild.points+?) WHERE LOWER(member.name)=LOWER(?)",
                Integer.valueOf(scaled), Integer.valueOf(scaled), this.botname);
    }

    public static final int MAX_LEVEL = 125;''')
        text=replace_once(text,'    private int botstract = 0;','''    private int botstract = 0;
    public synchronized int getTotalLuck() { return Math.max(0, this.luk + this.lukb); }
    public synchronized int getBotStract() { return this.botstract; }
    public synchronized void grantNativeSectorBotStract(int amount) {
        this.botstract=(int)Math.min(Integer.MAX_VALUE,(long)this.botstract+amount);
        updateBot();
    }''')
    elif name=='MiscFunctions.java':
        text=replace_once(text,'if (stringbyte[4] != 0x00 || stringbyte[6] != 0x5B && !isgm)','if ((stringbyte[4] != 0x00 && stringbyte[4] != 0x05 && !(isgm && stringbyte[4] == 0x01)) || (stringbyte[6] != 0x5B && !isgm))')
        text=replace_once(text,'String chname = chatpack.substring(chstart, chende);','String chname = chatpack.substring(chstart, chende);\n            if (isgm && chname.length() >= 3 && chname.startsWith("*") && chname.endsWith("*")) chname = chname.substring(1, chname.length() - 1);')
    elif name=='ItemClass.java':
        text=replace_once(text, '    public int getBuy(int id)', '''    static int nativeEquipmentPart(int id, int catalogPart) {
        // CInventory routes 9-series sub-family 1 through wear-parts.
        // The seed leaves 941xxxx drop heads unclassified. Use the coin-head overlay.
        return catalogPart == 0 && id / 10000 == 941 ? 18 : catalogPart;
    }

    public int getBuy(int id)''')
        # 4e8330 / 4e8480 validate the item.bin prices and shop.bin catalog that
        # the web shop displays. The supplied install.sql repriced items and left
        # buyable=0 on 155 shop items (127 wings, 11 Ram arms, 17 coin heads).
        gigas_entries = '\n'.join(f'            case {item_id}: return {price};' for item_id,price in native_gigas_prices().items())
        shop_gigas_entries = '\n'.join(f'            case {item_id}: return {price};' for item_id,price in native_shop_gigas_prices().items())
        coin_entries = '\n'.join(f'            case {item_id}: return {price};' for item_id,price in native_coin_prices().items())
        shop_coin_entries = '\n'.join(f'            case {item_id}: return {price};' for item_id,price in native_shop_coin_prices().items())
        text=replace_once(text, '    public int getBuy(int id)', '''    private static int nativeGigasPriceRaw(int id, int serverPrice)
    {
        switch (id) {
'''+gigas_entries+'''
            default: return serverPrice;
        }
    }

    private static int nativeShopGigasPriceRaw(int id)
    {
        switch (id) {
'''+shop_gigas_entries+'''
            default: return -1;
        }
    }

    private static int nativeGigasPrice(int id, int serverPrice)
    {
        return (int) Math.max(0L, Math.min(Integer.MAX_VALUE, Math.round(nativeGigasPriceRaw(id, serverPrice) * ChannelServer.NativeServerConfig.load().shopGigasPriceMultiplier)));
    }

    private static int nativeCoinPriceRaw(int id, int serverPrice)
    {
        switch (id) {
'''+coin_entries+'''
            default: return serverPrice;
        }
    }

    private static int nativeShopCoinPriceRaw(int id)
    {
        switch (id) {
'''+shop_coin_entries+'''
            default: return -1;
        }
    }

    private static int nativeCoinPrice(int id, int serverPrice)
    {
        double mult = ChannelServer.NativeServerConfig.load().shopCoinPriceMultiplier;
        int raw = nativeCoinPriceRaw(id, serverPrice);
        if (mult == 1.0) return raw;
        return (int) Math.max(0L, Math.min(Integer.MAX_VALUE, Math.round(raw * mult)));
    }

    public int getBuy(int id)''')
        text=replace_once(text,'''            if(rs.getInt("buyable") == 1)
                return rs.getInt("buy");''','''            ChannelServer.NativeShopOverrides shopOv = ChannelServer.NativeShopOverrides.load();
            Boolean ovBuyable = shopOv.buyable(id);
            if (ovBuyable == Boolean.FALSE) return -1;
            int nativeShopPrice = nativeShopGigasPriceRaw(id);
            if (nativeShopPrice >= 0 || rs.getInt("buyable") == 1 || ovBuyable == Boolean.TRUE) {
                Integer ovPrice = shopOv.buyGigas(id);
                if (ovPrice != null) return ovPrice.intValue();
                if (nativeShopPrice < 0 && ovBuyable != Boolean.TRUE && rs.getInt("buy") <= 0) return -1;
                return nativeGigasPrice(id, nativeShopPrice >= 0 ? nativeShopPrice : rs.getInt("buy"));
            }''')
        text=replace_once(text,'''            if(rs.getInt("buyable") == 1)
                return rs.getInt("coins");''','''            ChannelServer.NativeShopOverrides shopOv = ChannelServer.NativeShopOverrides.load();
            Boolean ovBuyable = shopOv.buyable(id);
            if (ovBuyable == Boolean.FALSE) return -1;
            int nativeShopPrice = nativeShopCoinPriceRaw(id);
            if (nativeShopPrice >= 0 || rs.getInt("buyable") == 1 || ovBuyable == Boolean.TRUE) {
                Integer ovCoins = shopOv.buyCoins(id);
                if (ovCoins != null) return ovCoins.intValue();
                if (nativeShopPrice < 0 && ovBuyable != Boolean.TRUE && rs.getInt("coins") <= 0) return -1;
                return nativeCoinPrice(id, nativeShopPrice >= 0 ? nativeShopPrice : rs.getInt("coins"));
            }''')
        text=replace_once(text, 'return rs.getInt("sell");', 'Integer ovSell = ChannelServer.NativeShopOverrides.load().sellGigas(id);\n                if (ovSell != null) return ovSell.intValue();\n                return (int) Math.max(0L, Math.min(Integer.MAX_VALUE, Math.round(rs.getInt("sell") * ChannelServer.NativeServerConfig.load().shopSellPriceMultiplier)));')
        text=replace_once(text, 'ResultSet rs = sql.doquery("SELECT name FROM bout_items WHERE id="+ id +" LIMIT 1");', 'ResultSet rs = sql.doqueryPrepared("SELECT name FROM bout_items WHERE id=? LIMIT 1", Integer.valueOf(id));')
        text=replace_once(text, 'ResultSet rs = sql.doquery("SELECT id FROM bout_items WHERE name=\'"+ name +"\' LIMIT 1");', 'ResultSet rs = sql.doqueryPrepared("SELECT id FROM bout_items WHERE name=? LIMIT 1", name);')
        text=replace_once(text, 'ResultSet rs = sql.doquery("SELECT id,name FROM bout_items WHERE name LIKE \'" + name + "%\'");', 'ResultSet rs = sql.doqueryPrepared("SELECT id,name FROM bout_items WHERE name LIKE ?", name + "%");')
        text=replace_once(text, 'ResultSet rs = sql.doquery("SELECT * FROM bout_items WHERE id="+ id +" LIMIT 1");', 'ResultSet rs = sql.doqueryPrepared("SELECT * FROM bout_items WHERE id=? LIMIT 1", Integer.valueOf(id));')
        text=replace_once(text, 'ResultSet rs = sql.doquery("SELECT sell FROM bout_items WHERE id="+ id +" LIMIT 1");', 'ResultSet rs = sql.doqueryPrepared("SELECT sell FROM bout_items WHERE id=? LIMIT 1", Integer.valueOf(id));')
        text=replace_once(text, 'ResultSet rs = sql.doquery("SELECT buy, buyable FROM bout_items WHERE id="+ id +" LIMIT 1");', 'ResultSet rs = sql.doqueryPrepared("SELECT buy, buyable FROM bout_items WHERE id=? LIMIT 1", Integer.valueOf(id));')
        text=replace_once(text, 'ResultSet rs = sql.doquery("SELECT coins, buyable FROM bout_items WHERE id="+ id +" LIMIT 1");', 'ResultSet rs = sql.doqueryPrepared("SELECT coins, buyable FROM bout_items WHERE id=? LIMIT 1", Integer.valueOf(id));')
        text=replace_once(text, 'ResultSet rs = sql.doquery("SELECT days FROM bout_items WHERE id="+ id +" LIMIT 1");', 'ResultSet rs = sql.doqueryPrepared("SELECT days FROM bout_items WHERE id=? LIMIT 1", Integer.valueOf(id));')
        text=replace_once(text, 'ResultSet rs = sql.doquery("SELECT script FROM bout_items WHERE id="+ id +" LIMIT 1");', 'ResultSet rs = sql.doqueryPrepared("SELECT script FROM bout_items WHERE id=? LIMIT 1", Integer.valueOf(id));')
        text=replace_once(text, 'return rs.getString("script");', 'return ChannelServer.NativeShopOverrides.load().mergeItemScript(id, rs.getString("script"));')
        text=replace_once(text, 'ResultSet rs = sql.doquery("SELECT reqlevel, bot, part FROM bout_items WHERE id="+ id +" LIMIT 1");', 'ResultSet rs = sql.doqueryPrepared("SELECT reqlevel, bot, part FROM bout_items WHERE id=? LIMIT 1", Integer.valueOf(id));')
    elif name=='Shop.java':
        text=replace_once(text,'''        bot.setGigas(cgigas-price);
        bot.setInvent(id, slot);''','''        if (!bot.persistNativeShopChange(slot, 0, id, false, -price)) return getErrorPacket(noitem, head_buy);''')
        text=replace_once(text,'''        if (price == -1) {
            return getErrorPacket(noitem,head_buy);
        }''','''        if (price == -1) {
            return getErrorPacket(noitem,head_buy);
        }
        if (id == 5041400) {
            int err = bot.purchaseNativeExpandGuildItem(id, price, false);
            if (err != 0) return getErrorPacket(err, head_buy);
            return bot.getInventPacket(head_buy);
        }''')
        text=replace_once(text,'''        bot.setCoins(ccoins-price);
        bot.setInvent(id, slot);''','''        if (!bot.persistNativeShopChange(slot, 0, id, true, -price)) return getErrorPacket(noitem, head_buycoins);''')
        text=replace_once(text,'''        if (price == -1) {
            return getErrorPacket(noitem,head_buycoins);
        }''','''        if (price == -1) {
            return getErrorPacket(noitem,head_buycoins);
        }
        if (id == 5041300) {
            int err = bot.purchaseNativeExpandGuildItem(id, price, true);
            if (err != 0) return getErrorPacket(err, head_buycoins);
            return bot.getInventPacket(head_buycoins);
        }''')
        text=replace_once(text,'''        bot.setGigas(bot.getGigas()+price);
        bot.setInvent(0, slot);''','''        if (!bot.persistNativeShopChange(slot, id, 0, false, price)) return getErrorPacket(noitem, head_sell);''')
    elif name=='ChannelServerConnection.java':
        text=replace_once(text,'''    private void agendaLoja(final byte[] raw, int delayMs) {
        SHOP_SCHED.schedule(new Runnable() { public void run() {
            try {
                if (socket == null || socket.isClosed()) return;
                synchronized (writeLock) { rawOut.write(raw); rawOut.flush(); }
            } catch (Throwable t) { Dump.trace("loja-rajada", t); }
        }}, delayMs, java.util.concurrent.TimeUnit.MILLISECONDS);
    }''','''    private void agendaLoja(final byte[] raw, int delayMs) {
        try {
            if (socket == null || socket.isClosed()) return;
            synchronized (writeLock) { rawOut.write(raw); rawOut.flush(); }
        } catch (Throwable t) { Dump.trace("loja-rajada", t); }
    }''')
        text=replace_once(text,'''                    Packet resposta = shop.buy(itemid);   // UMA chamada (antes rodava 2x na falha)
                    boolean comprou = (slotReal >= 0 && bot.getInvent(slotReal) == itemid);''','''                    Packet resposta = shop.buy(itemid);   // UMA chamada (antes rodava 2x na falha)
                    boolean isExpandGuildGigas = (itemid == 5041400);
                    boolean comprou = isExpandGuildGigas
                        ? (resposta.getPacket().length() >= 2 && resposta.getPacket().charAt(0) == 1)
                        : (slotReal >= 0 && bot.getInvent(slotReal) == itemid);''')
        text=replace_once(text,'''                        byte[] c402 = build402E13(slotReal, itemid, 0, 0);
                        byte[] ea = packetBytes(bot.getInventPacket(0xEA));
                        byte[] eb = packetBytes(bot.getInventPacket(0xEB));
                        agendaLoja(concatLoja(new byte[][]{ c402, K0000, c402 }), 600);
                        agendaLoja(concatLoja(new byte[][]{ K0000, ea, c402 }), 1400);
                        agendaLoja(concatLoja(new byte[][]{ K0000, PKT_372F, eb }), 2200);''','''                        byte[] ea = packetBytes(bot.getInventPacket(0xEA));
                        byte[] eb = packetBytes(bot.getInventPacket(0xEB));
                        if (isExpandGuildGigas) {
                            agendaLoja(ea, 0);
                            agendaLoja(concatLoja(new byte[][]{ nativeCoin372F(), eb }), 0);
                            lobby.broadcastNativeGuildRoster(bot.getGuildId(), bot);
                        } else {
                            byte[] c402 = build402E13(slotReal, itemid, 0, 0);
                            agendaLoja(concatLoja(new byte[][]{ c402, K0000, c402 }), 600);
                            agendaLoja(concatLoja(new byte[][]{ K0000, ea, c402 }), 1400);
                            agendaLoja(concatLoja(new byte[][]{ K0000, PKT_372F, eb }), 2200);
                        }''')
        text=replace_once(text,'''                    Packet resposta = shop.buycoin(itemid);
                    boolean comprou = (slotReal >= 0 && bot.getInvent(slotReal) == itemid);''','''                    Packet resposta = shop.buycoin(itemid);
                    boolean isExpandGuildCoin = (itemid == 5041300);
                    boolean comprou = isExpandGuildCoin
                        ? (resposta.getPacket().length() >= 2 && resposta.getPacket().charAt(0) == 1)
                        : (slotReal >= 0 && bot.getInvent(slotReal) == itemid);''')
        text=replace_once(text,'''                        byte[] c402 = build402E13(slotReal, itemid, 0, 0);
                        byte[] ec = packetBytes(bot.getInventPacket(0xEC));
                        agendaLoja(concatLoja(new byte[][]{ c402, K0000, c402 }), 600);
                        agendaLoja(concatLoja(new byte[][]{ K0000, ec, c402 }), 1400);
                        agendaLoja(concatLoja(new byte[][]{ K0000, PKT_372F, ec }), 2200);''','''                        byte[] ec = packetBytes(bot.getInventPacket(0xEC));
                        if (isExpandGuildCoin) {
                            agendaLoja(ec, 0);
                            agendaLoja(concatLoja(new byte[][]{ nativeCoin372F(), ec }), 0);
                            lobby.broadcastNativeGuildRoster(bot.getGuildId(), bot);
                        } else {
                            byte[] c402 = build402E13(slotReal, itemid, 0, 0);
                            agendaLoja(concatLoja(new byte[][]{ c402, K0000, c402 }), 600);
                            agendaLoja(concatLoja(new byte[][]{ K0000, ec, c402 }), 1400);
                            agendaLoja(concatLoja(new byte[][]{ K0000, PKT_372F, ec }), 2200);
                        }''')
        start=text.index('                case 0x0B2B:')
        end=text.index('                case 0x392B:',start)
        text=text[:start]+'''                case 0x0B2B:
                {
                    int[] room=bot.getRoom();
                    if(packet.length()!=10 || !lobby.validRoom(room))break;
                    pack.setPacket(packet); pack.removeHeader();
                    int number=pack.getInt(2), map=pack.getInt(2), seed=pack.getInt(2);
                    send(lobby.startNativeSector(room,bot.getName(),number,map,seed));
                    break;
                }

                case 0x542B:
                {
                    int[] room=bot.getRoom();
                    String body=packet.length()>=4?packet.substring(4):"";
                    String player=bot.getName();
                    if(body.length()==8 && nativeSectorWord(body,0)==clientNumber && lobby.validRoom(room)) {
                        int winnerTeam=nativeSectorWord(body,2);
                        int token=nativeSectorWord(body,4) | nativeSectorWord(body,6)<<16;
                        Packet res=lobby.finishNativeBaseMatch(room,player,winnerTeam,token);
                        if(res!=null)send(res);
                    }
                    break;
                }

                case 0x3E2B:
                {
                    int[] room=bot.getRoom();
                    String body=packet.substring(4);
                    String player=bot.getName();
                    if(body.length()!=17 || nativeSectorWord(body,0)!=clientNumber ||
                       !nativeSectorNameMatches(body,player) || !lobby.validRoom(room))break;
                    lobby.loadNativeSector(room,player);
                    break;
                }

'''+text[end:]
        text=replace_once(text,'''                case 0x392B:
                {
                    int slot = lobby.getSlot(bot.getRoom(), bot.getName());
                    if (slot == -1)
                    {
                        lobby.kickPlayer(this.charname, "Player " + this.charname + " has been kick for try to be ready and not being in a room(hacking)");
                    }
                    lobby.setRoomStatus(bot.getRoom(), slot);
                    break;
                }''','''                case 0x392B:
                {
                    int[] room = bot.getRoom();
                    if (!lobby.validRoom(room)) break;
                    if (packet.length() >= 4 + 8) {
                        int reqSlot = nativeSectorWord(packet, 6);
                        int action = nativeSectorWord(packet, 10);
                        if (action == 0) {
                            lobby.toggleRoomSlotClosed(room, bot.getName(), reqSlot);
                            break;
                        }
                        if (action == 2) {
                            int slot = lobby.getSlot(room, bot.getName());
                            if (slot >= 0) lobby.toggleRoomTeam(room, slot);
                            break;
                        }
                    }
                    int slot = lobby.getSlot(room, bot.getName());
                    if (slot == -1)
                    {
                        lobby.kickPlayer(this.charname, "Player " + this.charname + " has been kick for try to be ready and not being in a room(hacking)");
                        break;
                    }
                    lobby.setRoomStatus(room, slot);
                    break;
                }

                case 0x402B:
                {
                    int[] room = bot.getRoom();
                    if (!lobby.validRoom(room) || packet.length() < 4 + 21) break;
                    int targetSlot = nativeSectorWord(packet, 4 + 17);
                    lobby.kickRoomSlot(room, bot.getName(), targetSlot);
                    break;
                }''')
        start=text.index('                case 0x6F2B:')
        end=text.index('                case 0x3A2B:',start)
        text=text[:start]+'''                case 0x6F2B:
                {
                    int[] room=bot.getRoom();
                    if(packet.length()==8 && nativeSectorWord(packet,4)==clientNumber && nativeSectorWord(packet,6)==0 && lobby.validRoom(room)) {
                        Packet death=lobby.checkNativeSectorDeath(room,bot.getName());
                        if(death!=null)send(death);
                    }
                    break;
                }

'''+text[end:]
        text=replace_once(text,'''                case 0x3A2B:
                {
                    int[] room = lobby.haveRoom(bot.getName());''','''                case 0x3A2B:
                {
                    if(lobby.nativeSectorActive(bot.getRoom(),bot.getName())) {
                        int[] kill=nativeSectorKillFields(packet);
                        if(kill==null)break;
                        int num=kill[0], typ=kill[1], who=kill[2];
                        Packet died=lobby.nativeSectorMonsterDead(bot.getRoom(),bot.getName(),num,typ,who);
                        if(died!=null)send(died);
                        break;
                    }
                    int[] room = lobby.haveRoom(bot.getName());''')
        text=replace_once(text,'''                case 0x3C2B:
                {''','''                case 0x3C2B:
                {
                    if(lobby.nativeSectorActive(bot.getRoom(),bot.getName())) {
                        if(packet.length()!=8 || nativeSectorWord(packet,4)!=clientNumber)break;
                        lobby.nativeSectorPickup(bot.getRoom(),bot.getName(),packet.charAt(6)&255,packet.charAt(7)&255);
                        break;
                    }''')
        # H1/H2: the supplied handlers assumed captured layouts from another client.
        # bots.exe sends FC2A 29 B [client][account 23][index i32] (4f99a0),
        # 032B 46 B [account 23][name 15][index i32][id u32] (5305a0),
        # 322B/342B 21 B [client][index i32][name 15] (4f99a0) and
        # 332B 21 B [client][slot u32][name 15] (4fa5a0). REA1756-1770.
        text=replace_once(text,'''                    pack.setPacket(packet);
                    pack.removeHeader();
                    pack.getInt(2);                    // 06 00 = subcodigo constante
                    int eqSlot = pack.getInt(1);       // slot do inventario (0-based)
                    int itemid = pack.getInt(4);''','''                    if (packet.length() != 4 + 29) break;
                    int eqSlot = nativeSectorWord(packet, 4 + 25) | nativeSectorWord(packet, 4 + 27) << 16;
                    int itemid = (eqSlot >= 0 && eqSlot < 10) ? bot.getInvent(eqSlot) : 0;''')
        text=replace_once(text, 'if (ers.next()) eqPart = ers.getInt("part");',
                          'if (ers.next()) eqPart = ItemClass.nativeEquipmentPart(itemid, ers.getInt("part"));')
        text=replace_once(text,'''                    pack.setPacket(packet);
                    pack.removeHeader();
                    pack.getInt(2);                    // 06 00 = subcodigo constante
                    int slotnum = pack.getInt(1);
                    int itemid = pack.getInt(4);''','''                    if (packet.length() != 4 + 46) break;
                    int slotnum = nativeSectorWord(packet, 4 + 38) | nativeSectorWord(packet, 4 + 40) << 16;
                    int itemid = nativeSectorWord(packet, 4 + 42) | nativeSectorWord(packet, 4 + 44) << 16;
                    if (slotnum < 0 || slotnum > 9) break;''')
        text=replace_once(text,'''                    pack.setPacket(packet);
                    pack.removeHeader();
                    pack.getInt(2);
                    int eqSlot = pack.getInt(1);
                    int itemid = pack.getInt(4);''','''                    if (packet.length() != 4 + 21) break;
                    int eqSlot = nativeSectorWord(packet, 4 + 2) | nativeSectorWord(packet, 4 + 4) << 16;
                    int itemid = (eqSlot >= 0 && eqSlot < 10) ? bot.getInvent(eqSlot) : 0;''')
        text=replace_once(text,'''                    pack.setPacket(packet);
                    pack.getString(0, 29, false);
                    int catIdx = pack.getInt(2);
                    pack.getInt(2);
                    byte hh2''','''                    if (packet.length() != 4 + 21) break;
                    int catIdx = nativeSectorWord(packet, 4 + 2) | nativeSectorWord(packet, 4 + 4) << 16;
                    byte hh2''')
        start=text.index('                case 0x462B:')
        end=text.index('                default:',start)
        text=text[:start]+'''                case 0x3B2B:
                case 0x462B:
                case 0x382B:
                case 0x3F2B:
                {
                    int[] room=bot.getRoom();
                    if(!lobby.validRoom(room))break;
                    String player=bot.getName(), body=packet.substring(4);
                    int size=cmd==0x3B2B ? 8 : cmd==0x462B ? 21 : cmd==0x382B ? 41 : 2;
                    // The staged hello assigns client number 1 to this connection.
                    if(body.length()!=size || nativeSectorWord(body,0)!=clientNumber)break;
                    Packet response=null;
                    if(cmd==0x3B2B) {
                        int hitScore=nativeSectorWord(body,2);
                        int killerSlot=nativeSectorWord(body,4);
                        int deathReason=nativeSectorWord(body,6);
                        boolean validKiller=killerSlot==0xffff || (killerSlot>=0 && killerSlot<8);
                        boolean validReason=deathReason>=0 && deathReason<=3;
                        if(validKiller && validReason) {
                            lobby.recordNativeDeathInfo(room,player,hitScore,killerSlot,deathReason & 1);
                            response=lobby.finishNativeSector(room,player,0,(deathReason & 2)!=0 ? 0xFFFF : 0);
                            if(response!=null && response.getLen()==2) {
                                Packet ack=new Packet();
                                ack.addHeader((byte)0x22,(byte)0x2F);
                                ack.addByte4((byte)1,(byte)0,(byte)lobby.getSlot(room,player),(byte)0);
                                ack.addInt(0,4,false);
                                send(ack);
                            }
                        }
                    } else if(cmd==0x3F2B) {
                        lobby.returnNativeSector(room,player);
                    } else {
                        if(!nativeSectorNameMatches(body,player))break;
                        if(cmd==0x462B) {
                            int token=nativeSectorWord(body,17) | nativeSectorWord(body,19)<<16;
                            response=lobby.finishNativeSector(room,player,1,token);
                        } else {
                            lobby.nativeSectorResult(room,player,body);
                            if (bot.getGuildId() > 0) lobby.broadcastNativeGuildRoster(bot.getGuildId(), bot);
                        }
                    }
                    if(response!=null)send(response);
                    break;
                }

                case 0x3D2B:
                {
                    int[] room=bot.getRoom();
                    if(packet.length()!=4+6 || !lobby.validRoom(room))break;
                    String body=packet.substring(4);
                    if(nativeSectorWord(body,0)!=clientNumber)break;
                    int primaryHitScore=nativeSectorWord(body,2);
                    int secondaryHitScore=nativeSectorWord(body,4);
                    lobby.recordNativeHitInfo(room,bot.getName(),primaryHitScore,secondaryHitScore);
                    break;
                }

                case 0x4A2B:
                {
                    int[] room=bot.getRoom();
                    if(packet.length()!=4+8 || !lobby.validRoom(room))break;
                    String body=packet.substring(4);
                    if(nativeSectorWord(body,0)!=clientNumber)break;
                    int reason=nativeSectorWord(body,2);
                    lobby.nativeSectorNetSysState(room,bot.getName(),reason);
                    break;
                }

'''+text[end:]
        text=replace_once(text,'    protected void send(Packet pack)','''    private static int nativeSectorWord(String payload, int offset) {
        return (payload.charAt(offset)&255) | (payload.charAt(offset+1)&255)<<8;
    }
    static int[] nativeSectorKillFields(String packet) {
        // 4-byte header, then either the gateway's 3 words or the native
        // 8-byte record. The trailing native word has no staged meaning.
        if(packet.length()!=10 && packet.length()!=12)return null;
        return new int[]{nativeSectorWord(packet,4),nativeSectorWord(packet,6),nativeSectorWord(packet,8)};
    }
    private static boolean nativeSectorNameMatches(String payload, String player) {
        int end=payload.indexOf(0,2);
        return end>=3 && end<17 && player.equals(payload.substring(2,end));
    }
    protected void send(Packet pack)''')
        text=replace_once(text,'    protected String account;','    protected String account;\n    private int boundLoginCount = -1;\n    private final java.util.concurrent.atomic.AtomicBoolean cleanupStarted = new java.util.concurrent.atomic.AtomicBoolean();')
        text=replace_once(text,'    private int boundLoginCount = -1;','    private int boundLoginCount = -1;\n    private boolean changingChannel;')
        text=replace_once(text,'    protected boolean firstlog = true;','    protected boolean firstlog = true;\n    private boolean roomListSent;\n    private boolean nativeGuildNoticeSent;')
        text=replace_once(text, 'this.lobbyPage = Math.min(pack.getInt(2), 9);', 'this.lobbyPage = Math.max(0, Math.min(pack.getInt(2), Lobby.MAXROOMS / 6 - 1));')
        text=replace_once(text,'''                    send(lobby.getroompacket(this.lobbyMode, this.lobbyPage));
                    this.rawOut.write(REAL_F22E); this.rawOut.flush();''','''                    if (!roomListSent) {
                        send(lobby.getroompacket(this.lobbyMode, this.lobbyPage));
                        roomListSent = true;
                    }
                    lobby.registerNativeConn(this.charname, this);
                    lobby.notifyNativeFriendsStatus(this.charname);
                    send(lobby.getlobbypacket());
                    sendRawBytes(bot.nativeFriendListPacket(0x2F0E, lobby));
                    sendRawBytes(bot.nativeGuildStatePacket());
                    if (bot.getGuildId() > 0) {
                        sendRawBytes(bot.nativeGuildInfoPacket(0));
                        sendRawBytes(bot.nativeGuildMembersPacket(0));
                        if (!nativeGuildNoticeSent) {
                            nativeGuildNoticeSent = true;
                            String gNotice = bot.getNativeGuildNotice();
                            if (!gNotice.isEmpty()) sendRawBytes(BotClass.nativeChatPacketBytes(8, "[Guild Notice] " + gNotice));
                        }
                    }
                    sendRawBytes(bot.nativeUnreadMemoCountPacket());
                    sendRawBytes(bot.nativeGiftListPacket());
                    sendRawBytes(bot.nativeBlockListPacket());''')
        text=replace_once(text,'''                    this.rawOut.write(ChannelServer.OK_HEADER);
                    this.rawOut.write(ChannelServer.OK_PACKET);
                    this.rawOut.flush();
                    // 0x4008 = lobby pronto (wire: 40 08 01 00 6F)
                    this.rawOut.write(REAL_0C2F); this.rawOut.flush();''','                    // 0x4008 = lobby pronto (wire: 40 08 01 00 6F)')
        text=replace_once(text,'''                    this.lobbyMode = mode <= 2 ? mode : 0;
                    pack.clean();''','''                    this.lobbyMode = mode <= 2 ? mode : 0;
                    pack.clean();
                    send(lobby.getroompacket(this.lobbyMode, this.lobbyPage));
                    if (bot.getGuildId() > 0) {
                        sendRawBytes(bot.nativeGuildInfoPacket(0));
                        sendRawBytes(bot.nativeGuildMembersPacket(0));
                    }
                    roomListSent = true;''')
        text=replace_once(text,'                    sendChatMsg("Servidor local - divirta-se :)", 4);\n','')
        text=replace_once(text,'                case 0x262B:\n','')
        text=replace_once(text,'                case 0x612B:\n','')
        text=replace_once(text,'                case 0x082B:', '''                case 0x262B:
                    if (!firstlog && packet.length() == 21) {
                        send(lobby.getlobbypacket());
                        sendRawBytes(bot.nativeFriendListPacket(0x2F0E, lobby));
                    }
                    break;

                case 0x082B:''')
        text=replace_once(text,'                case 0x222B:\n                    sendBye(1);','''                case 0x222B:
                    if (packet.length() != 21 || lobby.validRoom(bot.getRoom())) break;
                    changingChannel = true;
                    if (!firstlog) {
                        lobby.onNativeDisconnect(charname);
                        lobby.removeuser(charname);
                        charname = "";
                    }
                    sendBye(1);''')
        text=replace_once(text,'                case 0xFB2A:\n                    int anwser = bot.deleteBot(this.charname, this.account);\n                    sendBye(anwser);\n                    break;','''                case 0xFB2A: {
                    if (lobby.validRoom(bot.getRoom()) || bot.getGuildId() > 0 || bot.hasEquippedCoinItem()) {
                        sendRawBytes(BotClass.nativePacketBytes(0x2EE3, new byte[]{0, (byte) 0xC4}));
                        break;
                    }
                    java.util.List<ChannelServerConnection> friendPeers = lobby.collectNativeFriends(this.charname);
                    int anwser = bot.deleteBot(this.charname, this.account);
                    if (anwser > 0) {
                        bot.cleanupNativeBotData(this.charname);
                        lobby.refreshCollectedFriends(friendPeers);
                        changingChannel = true;
                        if (!firstlog) {
                            lobby.onNativeDisconnect(charname);
                            lobby.removeuser(charname);
                            charname = "";
                        }
                        sendRawBytes(BotClass.nativePacketBytes(0x2EE3, new byte[]{1, 0}));
                    } else {
                        sendRawBytes(BotClass.nativePacketBytes(0x2EE3, new byte[]{0, 1}));
                    }
                    break;
                }''')
        text=replace_once(text,'    protected void finalize()\n    {','    protected void finalize()\n    {\n        if (!cleanupStarted.compareAndSet(false,true)) return;\n        if (charname != null && !charname.isEmpty()) lobby.onNativeDisconnect(charname);\n        if (roomPeers != null) roomPeers.remove(clientNumber);')
        text=replace_once(text,'            if (this.account != null)\n            {\n                // Libera','            if (!changingChannel && this.account != null)\n            {\n                // Libera')
        text=replace_once(text,'try { Main.sql.doupdate("UPDATE bout_users SET current_ip=\'\' WHERE username=\'" + this.account + "\' AND current_ip=\'" + this.ip + "\'"); }','try { this.sql.doupdatePrepared("UPDATE bout_users SET current_ip=\'\' WHERE username=? AND current_ip=? AND logincount=?", this.account, this.ip, Integer.valueOf(this.boundLoginCount)); }')
        text=replace_once(text,'ResultSet rs = Main.sql.doquery("SELECT username FROM bout_users WHERE current_ip=\'" + Main.getip(socket) + "\' ORDER BY lastlogin DESC LIMIT 1");','ResultSet rs = Main.sql.doqueryPrepared("SELECT username FROM bout_users WHERE current_ip=? ORDER BY lastlogin DESC LIMIT 1", Main.getip(socket));')
        text=replace_once(text,'ResultSet rs = Main.sql.doquery("SELECT banned FROM bout_users WHERE username=\'" + account + "\' LIMIT 1");','ResultSet rs = Main.sql.doqueryPrepared("SELECT banned FROM bout_users WHERE username=? LIMIT 1", account);')
        text=replace_once(text,'ResultSet rs = Main.sql.doquery("SELECT username FROM bout_characters WHERE name=\'" + charname + "\' LIMIT 1");','ResultSet rs = Main.sql.doqueryPrepared("SELECT username FROM bout_characters WHERE name=? LIMIT 1", charname);')
        text=replace_once(text,'rs = Main.sql.doquery("SELECT name FROM bout_characters WHERE username=\'" + account + "\' LIMIT 1");','rs = Main.sql.doqueryPrepared("SELECT name FROM bout_characters WHERE username=? LIMIT 1", account);')
        text=replace_once(text,'rs = Main.sql.doquery("SELECT * FROM bout_users WHERE username=\'" + account + "\' LIMIT 1");','rs = Main.sql.doqueryPrepared("SELECT * FROM bout_users WHERE username=? LIMIT 1", account);')
        text=replace_once(text,'            checkAccount();\n            bot = new BotClass(this.account, this.ip, this.item, sql);','            // Bind only after validating the account carried by the native hello.\n            this.account = null;')
        text=replace_once(text,'    private boolean changingChannel;', '''    private boolean changingChannel;
    private GatewayChannelAuth gatewayAuth;

    void requireGatewayAuth(String key) {
        gatewayAuth = new GatewayChannelAuth(key);
    }''')
        text=replace_once(text,'            startHeartbeat();','''            if (gatewayAuth != null) {
                socket.setSoTimeout(4000);
                rawOut.write(gatewayAuth.challengeFrame());
                rawOut.flush();
            } else {
                startHeartbeat();
            }''')
        text=replace_once(text,'            shop = new Shop(bot, item);','            shop = null;')
        text=replace_once(text,'            switch (cmd)','            if (bot == null && cmd != 0xF82A) { socket.close(); return; }\n            switch (cmd)')
        text=replace_once(text,'                case 0xF82A:\n                    debug("parse f8");','''                case 0xF82A:
                    if (bot != null || !bindNativeAccount(packet)) { socket.close(); return; }
                    if (gatewayAuth != null) {
                        socket.setSoTimeout(0);
                        startHeartbeat();
                    }
                    debug("parse f8");''')
        text=replace_once(text,'    public void checkAccount()', '''    void evictForOverlappingLogin() {
        this.changingChannel = true;
        this.finalize();
    }
    private boolean bindNativeAccount(String packet) {
        try {
            byte[] encoded=packet.substring(4).getBytes("ISO8859-1");
            if(gatewayAuth!=null) {
                encoded=gatewayAuth.verifyHello(encoded);
                if(encoded==null)return false;
            }
            if(encoded.length!=92)return false;
            byte[] plain=new byte[92]; long key=0x5b7f;
            for(int i=0;i<encoded.length;i++) { int value=encoded[i]&255; plain[i]=(byte)(value^((key>>>8)&255)^(i%2==0?0x8a:0xa8)); key=((key+value)*0xd0d0L+0x86d0L)&0xffffffffL; }
            if(plain[33]!='H')return false;
            int end=34; while(end<56 && plain[end]!=0)end++;
            String claimed=new String(plain,34,end-34,"ISO8859-1");
            if(!claimed.matches("[A-Za-z0-9_]{1,21}"))return false;
            String lookup = gatewayAuth == null
                ? "SELECT logincount FROM bout_users WHERE username=? AND current_ip=? AND banned=0"
                : "SELECT logincount FROM bout_users WHERE username=? AND banned=0";
            try (ResultSet rows = gatewayAuth == null
                    ? sql.doqueryPrepared(lookup, claimed, ip)
                    : sql.doqueryPrepared(lookup, claimed)) {
                if (rows == null || !rows.next()) return false;
                boundLoginCount = rows.getInt("logincount");
            }
            this.server.evictAccountConnections(claimed, this);
            this.account=claimed;bot=new BotClass(account,ip,item,sql);shop=new Shop(bot,item);return true;
        } catch(Exception error) { return false; }
    }
    public void checkAccount()''')
        text=replace_once(text,'                    sendChatMsg("Welcome to BOTS Acclaim!", 4);','''                    ChannelServer.NativeServerConfig motdCfg = ChannelServer.NativeServerConfig.load();
                    if ("Welcome to BOTS Acclaim!".equals(motdCfg.welcomeLine1)) sendChatMsg("Welcome to BOTS Acclaim!", 4);
                    else if (!motdCfg.welcomeLine1.isEmpty()) sendChatMsg(motdCfg.welcomeLine1, 4);
                    if (!motdCfg.welcomeLine2.isEmpty()) sendChatMsg(motdCfg.welcomeLine2, 4);
                    if (!motdCfg.welcomeLine3.isEmpty()) sendChatMsg(motdCfg.welcomeLine3, 4);''')
        text=replace_once(text,'lobby.writeMessage(pack.getPacket(), this.charname, isGM());','if (pack.getPacket().length() > 4 && (pack.getPacket().charAt(4) & 0xFF) == 5) lobby.guildMessage(bot.getGuildId(), pack.getPacket());\n                            else if (lobby.validRoom(bot.getRoom())) lobby.roomMessage(bot.getRoom(), pack.getPacket(), this.charname, isGM());\n                            else lobby.writeMessage(pack.getPacket(), this.charname, isGM());')
        text=replace_once(text,'''                        chatpack = chatpack.substring((a + this.charname.length() + 3));
                        chatpack = chatpack.substring(0, (chatpack.length() - 1));''','''                        int closeBracket = chatpack.indexOf(']', a);
                        int msgStart = closeBracket >= 0 && closeBracket + 2 <= chatpack.length() ? closeBracket + 2 : (a + this.charname.length() + 3);
                        chatpack = chatpack.substring(Math.min(msgStart, chatpack.length()));
                        if (chatpack.endsWith("\\u0000")) chatpack = chatpack.substring(0, chatpack.length() - 1);''')
        text=replace_once(text,'                    if (rcmd.equals("coins"))','                    if (rcmd.equals("notice") && isGM())\n                    {\n                        if (i + 1 < cmd.length()) lobby.broadcastNotice(cmd.substring(i + 1));\n                    }\n                    else if (rcmd.equals("coins") && isGM())')
        text=replace_once(text,'if (rcmd.equals("gigas"))','if (rcmd.equals("gigas") && isGM())')
        text=replace_once(text,'if (rcmd.equals("delinvent"))','if (rcmd.equals("delinvent") && isGM())')
        text=replace_once(text,'''                                                sendChatMsg("@coins <amount>", 2);
                                                sendChatMsg("@gigas <amount>", 2);
                                                sendChatMsg("@delinvent <part/0 for all>", 2);''','''                                                sendChatMsg("@notice <message>        - need gm rights", 2);
                                                sendChatMsg("@coins <amount>          - need gm rights", 2);
                                                sendChatMsg("@gigas <amount>          - need gm rights", 2);
                                                sendChatMsg("@delinvent <part/0>      - need gm rights", 2);''')
        text=replace_once(text,'''    protected boolean isGM()
    {
        if (this.account.equals("auron") || this.account.equals("auron3") || this.account.equals("kevinwagner"))
        {
            return true;
        }
        return false;
    }''','''    protected boolean isGM()
    {
        if (this.account == null || this.account.isEmpty()) return false;
        try (ResultSet rs = Main.sql.doqueryPrepared("SELECT is_gm FROM bout_users WHERE username=? LIMIT 1", this.account)) {
            return rs != null && rs.next() && rs.getInt(1) != 0;
        } catch (Exception e) {
            return false;
        }
    }''')
        text=replace_once(text,'String cpass = pack.getString(0, 10, false);\n                    pack.getInt(2);','String cpass = pack.getString(0, 11, false);\n                    int capacity = pack.getInt(1);')
        text=replace_once(text,'int capacity = pack.getInt(1);\n                    int roommode = pack.getInt(1);','int capacity = pack.getInt(1);\n                    int roommode = pack.getInt(1);\n                    int nativeRule = roommode;\n                    int roomMinLevel = packet.length() >= 4 + 42 ? (packet.charAt(4 + 40) & 0xFF) : 0;\n                    int roomMaxLevel = packet.length() >= 4 + 42 ? (packet.charAt(4 + 41) & 0xFF) : 0;\n                    boolean validLevelLimits = roomMinLevel <= 125 && roomMaxLevel <= 125 && (roomMaxLevel == 0 || roomMinLevel <= roomMaxLevel);')
        text=replace_once(text,'int num = lobby.addroom(roommode, cname,','''int num = nativeRule >= 0 && nativeRule <= 3 && capacity >= 1 && capacity <= 8 && validLevelLimits
                        ? lobby.addroom(roommode, nativeRule, capacity, roomMinLevel, roomMaxLevel, cname,''')
        text=replace_once(text,'this.socketOut, bot);\n                    //lobby.setStatus(bot.getName(),0);','''this.socketOut, bot)
                        : -1;
                    if (num < 0) {
                        Packet rejected = new Packet();
                        if (bot.nativeVirtualAddress == null) rejected.addHeader((byte)0x28, (byte)0x2F);
                        else rejected.addHeader((byte)0xEE, (byte)0x2E);
                        rejected.addByte2((byte)0, (byte)0x50);
                        send(rejected);
                        break;
                    }''')
        start=text.index('                    try { this.rawOut.write(REAL_EE2E);')
        end=text.index('                    break;',start)
        text=text[:start]+'                    send(lobby.roomSnapshot(room));\n'+text[end:]
        start=text.index('                    int roomnum = pack.getInt(1) - 89;')
        end=text.index('                    String rname =',start)
        text=text[:start]+'''                    int nativeRoom = pack.getInt(2);
                    int roommode = nativeRoom > 1200 ? 2 : nativeRoom > 600 ? 0 : 1;
                    int roomnum = nativeRoom - (roommode==0 ? 600 : roommode==2 ? 1200 : 0) - 1;
'''+text[end:]
        text=replace_once(text,'String rpass = pack.getString(0, 10, false);','String rpass = pack.getString(0, 11, false);')
        text=replace_once(text,'int acao = pack.getInt(1);\n                        int mapa = pack.getInt(2);\n                        pack.getInt(1);   // flag 0x31','int acao = pack.getInt(2); // native client number\n                        int mapa = pack.getInt(2);')
        text=replace_once(text,'Packet npacket = lobby.addRoomPlayer(room, rpass, ip, socketOut, bot);','if (!lobby.validRoom(room)) { Packet rejected=new Packet(); rejected.addHeader((byte)0x28,(byte)0x2F); rejected.addByte2((byte)0,(byte)0x3F); send(rejected); break; }\n                    Packet npacket = lobby.addRoomPlayer(room, rpass, ip, socketOut, bot);')
        start=text.index('                        ResultSet rs;\n                        int port = 0;',text.index('case 0x062B:'))
        end=text.index('                    }\n                    else',start)
        text=text[:start]+'''                        // No unbounded wait for an obsolete IP-only P2P registration.
                        // Browser gameplay relay is still a separate unfinished system.
'''+text[end:]
        text=replace_once(text,'                case 0x422B:', '''                case 0x0E2B:
                case 0x432B:
                {
                    pack.setPacket(packet);
                    pack.removeHeader();
                    int targetRule = 0;
                    if (packet.length() >= 17) {
                        pack.getInt(2);
                        pack.getString(0, 6, false);
                        targetRule = pack.getInt(4);
                    } else if (packet.length() >= 8) {
                        pack.getInt(2);
                        targetRule = pack.getInt(2);
                    }
                    int[] room = lobby.findQuickJoinRoom(targetRule, bot);
                    if (room == null || !lobby.validRoom(room)) {
                        Packet rejected = new Packet();
                        rejected.addHeader((byte)0x28, (byte)0x2F);
                        rejected.addByte2((byte)0, (byte)150);
                        send(rejected);
                        break;
                    }
                    Packet npacket = lobby.addRoomPlayer(room, "", ip, socketOut, bot);
                    if (npacket.getLen() == 1715) {
                        bot.setRoom(room);
                        lobby.setStatus(bot.getName(), 2);
                        lobby.peerRoom(room).sendJoinedRoom(bot.getName(), npacket);
                    } else {
                        send(npacket);
                    }
                    break;
                }

                case 0x522B:
                {
                    pack.setPacket(packet);
                    pack.removeHeader();
                    pack.getInt(2);
                    pack.getString(0, 23, false);
                    String newPass = pack.getString(0, 11, false);
                    int[] room = bot.getRoom();
                    if (room == null || !lobby.validRoom(room)) {
                        Packet failPkt = new Packet();
                        failPkt.addHeader((byte)0x38, (byte)0x2F);
                        failPkt.addByte2((byte)0, (byte)0);
                        send(failPkt);
                        break;
                    }
                    lobby.updateRoomPassword(room, bot.getName(), newPass);
                    break;
                }

                case 0x422B:''')
        text=replace_once(text,'lobby.removeRoomPlayer(room, bot.getName());\n                    break;','lobby.removeRoomPlayer(room, bot.getName());\n                    bot.setRoom(new int[]{-1,-1});\n                    lobby.setStatus(bot.getName(),1);\n                    break;')
        text=replace_once(text,'bot.setRoom(room);\n                    send(lobby.roomSnapshot(room));','''bot.setRoom(room);
                    lobby.setStatus(bot.getName(),2);
                    if (bot.nativeVirtualAddress == null) {
                        send(lobby.roomSnapshot(room));
                    } else {
                        Packet created = new Packet();
                        created.addHeader((byte) 0xEE, (byte) 0x2E);
                        created.addByte2((byte) 1, (byte) 0);
                        created.addInt(lobby.peerRoom(room).getNativeNumber(), 2, false);
                        for (byte octet : socket.getInetAddress().getAddress()) created.addByte(octet);
                        send(created);
                    }''')
        text=replace_once(text,'bot.setRoom(room);\n                        send(npacket);','bot.setRoom(room);\n                        lobby.setStatus(bot.getName(),2);\n                        lobby.peerRoom(room).sendJoinedRoom(bot.getName(), npacket);')
        first=text.index('                case 0x472B:')
        last=text.index('                case 0x262B:',first)
        text=text[:first]+'''                case 0x472B:
                    if (packet.length() == 10) {
                        bot.nativeVirtualAddress = packet.substring(4, 8).getBytes("ISO8859-1");
                    }
                    break;

'''+text[last:]
        text=text.replace('bot.setRoom(room);','enterPeerRoom(room);')
        text=replace_once(text,'                    lobby.removeRoomPlayer(room, bot.getName());\n                    bot.setRoom(new int[]{-1,-1});','                    if (roomPeers != null) roomPeers.leave(clientNumber);\n                    lobby.removeRoomPlayer(room, bot.getName());\n                    bot.setRoom(new int[]{-1,-1});')
        text=replace_once(text,'    protected void send(Packet pack)','''    public int getLobbyMode() { return this.lobbyMode; }
    public int getLobbyPage() { return this.lobbyPage; }
    private void enterPeerRoom(int[] room) {
        bot.setRoom(room);
        if (roomPeers == null) return;
        Room peerRoom = lobby.peerRoom(room);
        if (peerRoom != null) roomPeers.join(clientNumber, peerRoom, peerRoom.getSlot(bot.getName()), bot);
    }

    protected void send(Packet pack)''')

    # Coins, stash and stats (inventory-shop-findings.md, 2026-11-11 capstone trace):
    # 372F carries the coin balance at payload +2 (4fb010 -> DAT_00a91524), the
    # sheet carries the stash at +815/+816, and 2b68/2b69 move items in and out.
    if name=='BotClass.java':
        dur_rows=native_item_durations()
        dur_ids=','.join(str(r[0]) for r in dur_rows)
        dur_flags=','.join(str(r[1]) for r in dur_rows)
        dur_vals=','.join(str(r[2]) for r in dur_rows)
        transform_parts=','.join(str(pid) for pid in native_transform_parts())
        inv_gift_ids, shop_gift_ids = native_item_gift_flags()
        inv_gift_csv=','.join(str(iid) for iid in inv_gift_ids)
        shop_gift_csv=','.join(str(iid) for iid in shop_gift_ids)
        text=replace_once(text,'    public static final int MAX_LEVEL = 125;','''    private static final int[] NATIVE_DUR_IDS = {'''+dur_ids+'''};
    private static final int[] NATIVE_DUR_FLAGS = {'''+dur_flags+'''};
    private static final int[] NATIVE_DUR_VALS = {'''+dur_vals+'''};
    private static final int[] NATIVE_TRANSFORM_PARTS = {'''+transform_parts+'''};
    private static final int[] NATIVE_INV_GIFTABLE_IDS = {'''+inv_gift_csv+'''};
    private static final int[] NATIVE_SHOP_GIFTABLE_IDS = {'''+shop_gift_csv+'''};
    public static boolean canNativeInventoryGift(int id) { return id > 0 && java.util.Arrays.binarySearch(NATIVE_INV_GIFTABLE_IDS, id) >= 0; }
    public static boolean canNativeShopGift(int id) { return id > 0 && java.util.Arrays.binarySearch(NATIVE_SHOP_GIFTABLE_IDS, id) >= 0; }
    private final int[] nativeInvDurVal = new int[10];
    private final int[] nativeInvDurFlag = new int[10];
    private final long[] nativeInvExpiresAt = new long[10];
    private final int[] nativePartDurVal = new int[3];
    private final int[] nativePartDurFlag = new int[3];
    private final long[] nativePartExpiresAt = new long[3];
    private final int[] nativeGearDurVal = new int[8];
    private final int[] nativeGearDurFlag = new int[8];
    private final long[] nativeGearExpiresAt = new long[8];
    private final int[] nativePackDurVal = new int[6];
    private final int[] nativePackDurFlag = new int[6];
    private final long[] nativePackExpiresAt = new long[6];
    private final int[] nativeCoinDurVal = new int[2];
    private final int[] nativeCoinDurFlag = new int[2];
    private final long[] nativeCoinExpiresAt = new long[2];
    private final int[] nativeStashDurVal = new int[50];
    private final int[] nativeStashDurFlag = new int[50];
    private final long[] nativeStashExpiresAt = new long[50];
    private boolean nativeDurLoaded;
    private boolean nativeDurTableReady;
    private static int nativeCatalogIndex(int id)
    {
        return id <= 0 ? -1 : java.util.Arrays.binarySearch(NATIVE_DUR_IDS, id);
    }
    private static int nativeDefaultDurFlag(int id, boolean equipped)
    {
        int idx = nativeCatalogIndex(id);
        if (idx < 0) return 0;
        int f = NATIVE_DUR_FLAGS[idx];
        if (f == 1) return equipped ? 1 : 4;
        return f;
    }
    private static int nativeDefaultDurVal(int id)
    {
        int idx = nativeCatalogIndex(id);
        if (idx < 0) return 0;
        int f = NATIVE_DUR_FLAGS[idx];
        int d = NATIVE_DUR_VALS[idx];
        return f == 1 ? d * 24 : d;
    }
    private static long nativeDurationExpiresAt(int val, int flag, long expiresAt)
    {
        if (flag != 1 || val <= 0) return 0L;
        return expiresAt > 0L ? expiresAt : System.currentTimeMillis() + (long) val * 3600000L;
    }
    private static int nativeRemainingHours(long expiresAt, long nowMs)
    {
        if (expiresAt <= nowMs) return 0;
        return (int) Math.min(Integer.MAX_VALUE, (expiresAt - nowMs + 3599999L) / 3600000L);
    }
    private void ensureNativeItemDurTable()
    {
        if (nativeDurTableReady || this.sql == null) return;
        nativeDurTableReady = true;
        sql.doupdate("CREATE TABLE IF NOT EXISTS `bout_itemdur` (`name` varchar(25) NOT NULL, `slot` varchar(16) NOT NULL, `item` int NOT NULL DEFAULT 0, `val` int NOT NULL DEFAULT 0, `flag` int NOT NULL DEFAULT 0, `expires_at` bigint NOT NULL DEFAULT 0, PRIMARY KEY (`name`, `slot`)) ENGINE=InnoDB DEFAULT CHARSET=latin1");
        try {
            ResultSet cols = sql.doquery("SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='bout_itemdur' AND COLUMN_NAME='expires_at'");
            if (cols != null && cols.next() && cols.getInt(1) == 0) {
                sql.doupdate("ALTER TABLE `bout_itemdur` ADD COLUMN `expires_at` bigint NOT NULL DEFAULT 0");
            }
        } catch (Exception e) { debug("itemdur alter: " + e.getMessage()); }
    }
    private void saveNativeDur(String key, int id, int val, int flag)
    {
        saveNativeDur(key, id, val, flag, nativeDurationExpiresAt(val, flag, 0L));
    }
    private void saveNativeDur(String key, int id, int val, int flag, long expiresAt)
    {
        if (this.botname == null || this.sql == null) return;
        ensureNativeItemDurTable();
        if (id == 0 || flag == 0) sql.doupdatePrepared("DELETE FROM `bout_itemdur` WHERE `name`=? AND `slot`=?", this.botname, key);
        else {
            long effExp = nativeDurationExpiresAt(val, flag, expiresAt);
            sql.doupdatePrepared("REPLACE INTO `bout_itemdur` (`name`, `slot`, `item`, `val`, `flag`, `expires_at`) VALUES (?, ?, ?, ?, ?, ?)",
                this.botname, key, Integer.valueOf(id), Integer.valueOf(Math.max(0, val)), Integer.valueOf(flag), Long.valueOf(effExp));
        }
    }
    private synchronized void loadNativeItemDurs()
    {
        if (nativeDurLoaded || this.botname == null) return;
        nativeDurLoaded = true;
        loadNativeStash();
        ensureNativeItemDurTable();
        java.util.HashMap<String, long[]> rows = new java.util.HashMap<String, long[]>();
        if (this.sql != null) {
            try (ResultSet rs = sql.doqueryPrepared("SELECT `slot`, `item`, `val`, `flag`, `expires_at` FROM `bout_itemdur` WHERE `name`=?", this.botname)) {
                while (rs != null && rs.next()) {
                    rows.put(rs.getString("slot"), new long[]{ rs.getInt("item"), rs.getInt("val"), rs.getInt("flag"), rs.getLong("expires_at") });
                }
            } catch (Exception e) { debug("itemdur load: " + e.getMessage()); }
        }
        reconcileDurArray("inv", this.inventitems, this.nativeInvDurVal, this.nativeInvDurFlag, this.nativeInvExpiresAt, false, rows);
        reconcileDurArray("part", this.equipitemspart, this.nativePartDurVal, this.nativePartDurFlag, this.nativePartExpiresAt, true, rows);
        reconcileDurArray("gear", this.equipitemsgear, this.nativeGearDurVal, this.nativeGearDurFlag, this.nativeGearExpiresAt, true, rows);
        reconcileDurArray("pack", this.equipitemspack, this.nativePackDurVal, this.nativePackDurFlag, this.nativePackExpiresAt, true, rows);
        reconcileDurArray("coin", this.equipitemscoin, this.nativeCoinDurVal, this.nativeCoinDurFlag, this.nativeCoinExpiresAt, true, rows);
        reconcileDurArray("stash", this.nativeStash, this.nativeStashDurVal, this.nativeStashDurFlag, this.nativeStashExpiresAt, false, rows);
        purgeExpiredNativeDurations();
    }
    private void reconcileDurArray(String prefix, int[] ids, int[] vals, int[] flags, long[] expiresAts, boolean equipped, java.util.HashMap<String, long[]> rows)
    {
        long now = System.currentTimeMillis();
        for (int i = 0; i < ids.length; i++) {
            int id = ids[i];
            if (id <= 0) { vals[i] = 0; flags[i] = 0; expiresAts[i] = 0L; continue; }
            long[] row = rows.get(prefix + i);
            int maxDur = nativeDefaultDurVal(id);
            if (row != null && row[0] == id && row[2] > 0 && row[1] >= 0 && row[1] <= maxDur) {
                int fl = (equipped && row[2] == 4) ? 1 : (int) row[2];
                int vl = (int) row[1];
                long exp = row[3];
                if (fl == 1) {
                    if (exp > 0L) {
                        vl = Math.min(maxDur, nativeRemainingHours(exp, now));
                    } else if (vl > 0) {
                        exp = now + (long) vl * 3600000L;
                        saveNativeDur(prefix + i, id, vl, fl, exp);
                    }
                } else {
                    exp = 0L;
                }
                vals[i] = vl;
                flags[i] = fl;
                expiresAts[i] = exp;
                if (equipped && row[2] == 4) saveNativeDur(prefix + i, id, vals[i], flags[i], expiresAts[i]);
            } else {
                flags[i] = nativeDefaultDurFlag(id, equipped);
                vals[i] = maxDur;
                expiresAts[i] = nativeDurationExpiresAt(vals[i], flags[i], 0L);
                // Consumable slot counts are initialized by equip or the first committed use.
                if (flags[i] > 0 && !("pack".equals(prefix) && i == 2 && isNativeSectorCountPackId(id))) {
                    saveNativeDur(prefix + i, id, vals[i], flags[i], expiresAts[i]);
                }
            }
        }
    }
    public synchronized void purgeExpiredNativeDurations()
    {
        if (this.botname == null || this.sql == null) return;
        if (!nativeDurLoaded) { loadNativeItemDurs(); return; }
        long now = System.currentTimeMillis();
        java.util.List<String> delSlots = new java.util.ArrayList<>();
        java.util.List<String> updateSql = new java.util.ArrayList<>();
        boolean clearPackDays = false;
        boolean equipChanged = false;
        boolean stashChanged = false;
        for (int family = 0; family < NATIVE_EQUIP_COLUMNS.length; family++) {
            int epart = family + 1;
            String[] columns = NATIVE_EQUIP_COLUMNS[family];
            int offset = NATIVE_EQUIP_PART_OFFSETS[family];
            for (int slot = 0; slot < columns.length; slot++) {
                int part = slot + offset;
                int id = getEquip(epart, part);
                if (id == 0) continue;
                int idx = epart == 2 ? part - 3 : epart == 3 ? part - 11 : part;
                int val = epart == 1 ? nativePartDurVal[idx] : epart == 2 ? nativeGearDurVal[idx] : epart == 3 ? nativePackDurVal[idx] : nativeCoinDurVal[idx];
                int flag = epart == 1 ? nativePartDurFlag[idx] : epart == 2 ? nativeGearDurFlag[idx] : epart == 3 ? nativePackDurFlag[idx] : nativeCoinDurFlag[idx];
                long exp = epart == 1 ? nativePartExpiresAt[idx] : epart == 2 ? nativeGearExpiresAt[idx] : epart == 3 ? nativePackExpiresAt[idx] : nativeCoinExpiresAt[idx];
                if (epart == 3 && part == 13 && isNativeSectorCountPackId(id)) {
                    val = nativeRevivalPackDays();
                    flag = 2;
                    exp = 0L;
                }
                boolean expired = false;
                if (flag == 1) {
                    if (exp > 0L) {
                        int rem = nativeRemainingHours(exp, now);
                        setRawEquipDur(epart, part, rem, 1, exp);
                        expired = rem <= 0;
                    } else {
                        expired = val <= 0;
                    }
                } else if ((flag == 2 || flag == 3) && val <= 0) {
                    expired = true;
                }
                if (!expired) continue;
                String key = nativeEquipDurKey(epart, part);
                setEquipInMemory(0, epart, part);
                setRawEquipDur(epart, part, 0, 0, 0L);
                if (epart == 3 && part == 13) { nativePackItem = 0; nativePackDays = 0; clearPackDays = true; }
                delSlots.add(key);
                updateSql.add("UPDATE `bout_characters` SET `" + columns[slot] + "`=0 WHERE `name`=?");
                equipChanged = true;
            }
        }
        for (int i = 0; i < inventitems.length; i++) {
            int id = inventitems[i];
            if (id == 0) continue;
            int val = nativeInvDurVal[i], flag = nativeInvDurFlag[i];
            long exp = nativeInvExpiresAt[i];
            boolean expired = false;
            if (flag == 1) {
                if (exp > 0L) {
                    int rem = nativeRemainingHours(exp, now);
                    nativeInvDurVal[i] = rem;
                    expired = rem <= 0;
                } else {
                    expired = val <= 0;
                }
            } else if ((flag == 2 || flag == 3) && val <= 0) {
                expired = true;
            }
            if (!expired) continue;
            inventitems[i] = 0;
            nativeInvDurVal[i] = 0;
            nativeInvDurFlag[i] = 0;
            nativeInvExpiresAt[i] = 0L;
            delSlots.add("inv" + i);
            updateSql.add("UPDATE `bout_inventory` SET `item" + (i + 1) + "`=0 WHERE `name`=?");
        }
        for (int i = 0; i < nativeStash.length; i++) {
            int id = nativeStash[i];
            if (id == 0) continue;
            int val = nativeStashDurVal[i], flag = nativeStashDurFlag[i];
            long exp = nativeStashExpiresAt[i];
            boolean expired = false;
            if (flag == 1) {
                if (exp > 0L) {
                    int rem = nativeRemainingHours(exp, now);
                    nativeStashDurVal[i] = rem;
                    expired = rem <= 0;
                } else {
                    expired = val <= 0;
                }
            } else if ((flag == 2 || flag == 3) && val <= 0) {
                expired = true;
            }
            if (!expired) continue;
            nativeStash[i] = 0;
            nativeStashDurVal[i] = 0;
            nativeStashDurFlag[i] = 0;
            nativeStashExpiresAt[i] = 0L;
            delSlots.add("stash" + i);
            stashChanged = true;
        }
        if (!delSlots.isEmpty() || !updateSql.isEmpty() || clearPackDays || stashChanged) {
            ensureNativeItemDurTable();
            try (Connection db = sql.openNativeCommerceConnection()) {
                db.setAutoCommit(false);
                try {
                    for (String stmt : updateSql) {
                        try (PreparedStatement ps = db.prepareStatement(stmt)) {
                            ps.setString(1, botname);
                            ps.executeUpdate();
                        }
                    }
                    for (String key : delSlots) {
                        try (PreparedStatement del = db.prepareStatement("DELETE FROM bout_itemdur WHERE name=? AND slot=?")) {
                            del.setString(1, botname);
                            del.setString(2, key);
                            del.executeUpdate();
                        }
                    }
                    if (clearPackDays) {
                        try (PreparedStatement del = db.prepareStatement("DELETE FROM bout_packdays WHERE name=?")) {
                            del.setString(1, botname);
                            del.executeUpdate();
                        }
                    }
                    if (stashChanged) {
                        java.util.StringJoiner cells = new java.util.StringJoiner(",");
                        for (int i = 0; i < nativeStash.length; i++) cells.add(Integer.toString(nativeStash[i]));
                        ensureNativeStashRow(db);
                        try (PreparedStatement up = db.prepareStatement("UPDATE bout_stash SET items=? WHERE name=?")) {
                            up.setString(1, cells.toString());
                            up.setString(2, botname);
                            up.executeUpdate();
                        }
                    }
                    db.commit();
                } catch (SQLException error) {
                    db.rollback();
                    throw error;
                }
            } catch (SQLException error) {
                debug("Expired duration purge failed: " + error.getMessage());
            }
        }
        if (equipChanged) loadEquipBonus();
    }
    public synchronized int getNativeInvDurVal(int slot) { loadNativeItemDurs(); return (slot >= 0 && slot < 10 && this.inventitems[slot] != 0) ? nativeInvDurVal[slot] : 0; }
    public synchronized int getNativeInvDurFlag(int slot) { loadNativeItemDurs(); return (slot >= 0 && slot < 10 && this.inventitems[slot] != 0) ? nativeInvDurFlag[slot] : 0; }
    public synchronized int grantNativeSectorItem(int id) {
        int slot = slotAvaible();
        if (slot < 0) return -1;
        return persistNativeShopChange(slot, 0, id, false, 0) ? slot : -2;
    }
    private void writeNativeCommerceWallet(Connection db, boolean useCoins, int previous, int next) throws SQLException {
        String query = useCoins ? "UPDATE bout_users SET coins=? WHERE username=? AND coins=?"
                                : "UPDATE bout_characters SET gigas=? WHERE name=? AND gigas=?";
        writeNativeCommerceCounter(db, query, useCoins ? this.account : this.botname, previous, next);
    }

    private void writeNativeCommerceCounter(Connection db, String query, String owner, int previous, int next) throws SQLException {
        if (previous == next) return;
        try (PreparedStatement update = db.prepareStatement(query)) {
            update.setInt(1, next);
            update.setString(2, owner);
            update.setInt(3, previous);
            if (update.executeUpdate() != 1) throw new SQLException("Shop balance changed");
        }
    }

    private void writeNativeCommerceSlot(Connection db, int slot, int expectedItem, int item) throws SQLException {
        String column = "item" + (slot + 1);
        try (PreparedStatement update = db.prepareStatement(
                "UPDATE bout_inventory SET " + column + "=? WHERE name=? AND " + column + "=?")) {
            update.setInt(1, item);
            update.setString(2, botname);
            update.setInt(3, expectedItem);
            if (update.executeUpdate() != 1) throw new SQLException("Inventory slot changed");
        }
    }

    private void writeNativeCommerceDuration(Connection db, String key, int item, int duration, int flag) throws SQLException {
        writeNativeCommerceDuration(db, key, item, duration, flag, nativeDurationExpiresAt(duration, flag, 0L));
    }

    private void writeNativeCommerceDuration(Connection db, String key, int item, int duration, int flag, long expiresAt) throws SQLException {
        if (flag > 0) {
            long effExp = nativeDurationExpiresAt(duration, flag, expiresAt);
            try (PreparedStatement row = db.prepareStatement(
                    "REPLACE INTO bout_itemdur (name, slot, item, val, flag, expires_at) VALUES (?, ?, ?, ?, ?, ?)")) {
                row.setString(1, botname); row.setString(2, key);
                row.setInt(3, item); row.setInt(4, duration); row.setInt(5, flag); row.setLong(6, effExp);
                row.executeUpdate();
            }
        } else {
            try (PreparedStatement row = db.prepareStatement("DELETE FROM bout_itemdur WHERE name=? AND slot=?")) {
                row.setString(1, botname); row.setString(2, key);
                row.executeUpdate();
            }
        }
    }

    public synchronized boolean persistNativeShopChange(int slot, int expectedItem, int item, boolean useCoins, int balanceDelta) {
        if (slot < 0 || slot >= 10 || inventitems[slot] != expectedItem || expectedItem == item || sql == null) return false;
        int previous = useCoins ? coins : gigas;
        long next = (long)previous + balanceDelta;
        if (next < 0 || next > Integer.MAX_VALUE) return false;
        loadNativeItemDurs();
        int flag = nativeDefaultDurFlag(item, false);
        int duration = flag > 0 ? nativeDefaultDurVal(item) : 0;
        long expiresAt = nativeDurationExpiresAt(duration, flag, 0L);
        boolean committed = false;
        try (Connection db = sql.openNativeCommerceConnection()) {
            db.setAutoCommit(false);
            try {
                writeNativeCommerceWallet(db, useCoins, previous, (int)next);
                writeNativeCommerceSlot(db, slot, expectedItem, item);
                writeNativeCommerceDuration(db, "inv" + slot, item, duration, flag, expiresAt);
                db.commit();
                committed = true;
            } catch (SQLException error) {
                db.rollback();
                throw error;
            }
        } catch (SQLException error) {
            debug("Shop persistence failed: " + error.getMessage());
            if (!committed) return false;
        }
        inventitems[slot] = item;
        nativeInvDurVal[slot] = duration;
        nativeInvDurFlag[slot] = flag;
        nativeInvExpiresAt[slot] = expiresAt;
        if (useCoins) coins = (int)next;
        else gigas = (int)next;
        return true;
    }
    public synchronized void clearNativeInvDur(int slot)
    {
        if (slot < 0 || slot >= 10) return;
        loadNativeItemDurs();
        nativeInvDurVal[slot] = 0; nativeInvDurFlag[slot] = 0; nativeInvExpiresAt[slot] = 0L;
        saveNativeDur("inv" + slot, 0, 0, 0, 0L);
    }

    public synchronized boolean persistNativeCombine(int couponSlot, int s0, int s1, int s2, int partId) {
        loadNativeItemDurs();
        int[] slots = {s0, s1, s2, couponSlot};
        boolean committed = false;
        try (Connection db = sql.openNativeCommerceConnection()) {
            db.setAutoCommit(false);
            try {
                for (int slot : slots) {
                    boolean coupon = slot == couponSlot;
                    writeNativeCommerceSlot(db, slot, coupon ? 5041200 : partId, coupon ? partId + 1 : 0);
                }
                for (int slot : slots) writeNativeCommerceDuration(db, "inv" + slot, 0, 0, 0, 0L);
                db.commit();
                committed = true;
            } catch (SQLException error) {
                db.rollback();
                throw error;
            }
        } catch (SQLException error) {
            debug("Combine persistence failed: " + error.getMessage());
            if (!committed) return false;
        }
        for (int slot : slots) {
            inventitems[slot] = slot == couponSlot ? partId + 1 : 0;
            nativeInvDurVal[slot] = 0;
            nativeInvDurFlag[slot] = 0;
            nativeInvExpiresAt[slot] = 0L;
        }
        return true;
    }
    private String nativeEquipDurKey(int epart, int part)
    {
        if (epart == 1) return "part" + part;
        if (epart == 2) return "gear" + (part - 3);
        if (epart == 3) return "pack" + (part - 11);
        return "coin" + part;
    }
    public synchronized int getNativeEquipDurVal(int epart, int part)
    {
        loadNativeItemDurs();
        if (epart == 1) return this.equipitemspart[part] != 0 ? nativePartDurVal[part] : 0;
        if (epart == 2) return this.equipitemsgear[part - 3] != 0 ? nativeGearDurVal[part - 3] : 0;
        if (epart == 3) {
            if (part == 13 && isNativeSectorCountPackId(this.equipitemspack[2])) return nativeRevivalPackDays();
            return this.equipitemspack[part - 11] != 0 ? nativePackDurVal[part - 11] : 0;
        }
        return this.equipitemscoin[part] != 0 ? nativeCoinDurVal[part] : 0;
    }
    public synchronized int getNativeEquipDurFlag(int epart, int part)
    {
        loadNativeItemDurs();
        if (epart == 1) return this.equipitemspart[part] != 0 ? nativePartDurFlag[part] : 0;
        if (epart == 2) return this.equipitemsgear[part - 3] != 0 ? nativeGearDurFlag[part - 3] : 0;
        if (epart == 3) {
            if (part == 13 && isNativeSectorCountPackId(this.equipitemspack[2])) return 2;
            return this.equipitemspack[part - 11] != 0 ? nativePackDurFlag[part - 11] : 0;
        }
        return this.equipitemscoin[part] != 0 ? nativeCoinDurFlag[part] : 0;
    }
    private void setRawEquipDur(int epart, int part, int val, int flag)
    {
        setRawEquipDur(epart, part, val, flag, nativeDurationExpiresAt(val, flag, 0L));
    }
    private void setRawEquipDur(int epart, int part, int val, int flag, long expiresAt)
    {
        long effExp = nativeDurationExpiresAt(val, flag, expiresAt);
        if (epart == 1) { nativePartDurVal[part] = val; nativePartDurFlag[part] = flag; nativePartExpiresAt[part] = effExp; }
        else if (epart == 2) { nativeGearDurVal[part - 3] = val; nativeGearDurFlag[part - 3] = flag; nativeGearExpiresAt[part - 3] = effExp; }
        else if (epart == 3) { nativePackDurVal[part - 11] = val; nativePackDurFlag[part - 11] = flag; nativePackExpiresAt[part - 11] = effExp; }
        else { nativeCoinDurVal[part] = val; nativeCoinDurFlag[part] = flag; nativeCoinExpiresAt[part] = effExp; }
    }
    private static final String[][] NATIVE_EQUIP_COLUMNS = {
        {"equiphead", "equipbody", "equiparm"},
        {"equipminibot", "equipgun", "equipefield", "equipwing", "equipshield", "equiparmpart", "equipflag1", "equipflag2"},
        {"equippassivskill", "equipaktivskill", "equippack", "equiptransbot", "equipmerc", "equipmerc2"},
        {"equipheadcoin", "equipminibotcoin"}
    };
    private static final int[] NATIVE_EQUIP_PART_OFFSETS = {0, 3, 11, 0};

    private long[] readNativeCommerceDuration(Connection db, String key, int id, boolean equipped) throws SQLException {
        int maximum = nativeDefaultDurVal(id);
        if (id != 0) {
            try (PreparedStatement query = db.prepareStatement(
                    "SELECT val, flag, expires_at FROM bout_itemdur WHERE name=? AND slot=? AND item=? FOR UPDATE")) {
                query.setString(1, botname);
                query.setString(2, key);
                query.setInt(3, id);
                try (ResultSet row = query.executeQuery()) {
                    if (row.next()) {
                        int val = row.getInt(1), flag = row.getInt(2);
                        long exp = row.getLong(3);
                        if (flag > 0 && val >= 0 && val <= maximum) {
                            int nextFlag = equipped && flag == 4 ? 1 : flag;
                            if (nextFlag == 1 && exp > 0L) val = Math.min(maximum, nativeRemainingHours(exp, System.currentTimeMillis()));
                            return new long[]{val, nextFlag, nextFlag == 1 ? nativeDurationExpiresAt(val, nextFlag, exp) : 0L};
                        }
                    }
                }
            }
        }
        int defFlag = nativeDefaultDurFlag(id, equipped);
        return new long[]{maximum, defFlag, nativeDurationExpiresAt(maximum, defFlag, 0L)};
    }

    private int readNativeCommercePackCount(Connection db, int id, int fallback) throws SQLException {
        try (PreparedStatement query = db.prepareStatement(
                "SELECT days FROM bout_packdays WHERE name=? AND item=? FOR UPDATE")) {
            query.setString(1, botname);
            query.setInt(2, id);
            try (ResultSet row = query.executeQuery()) {
                if (row.next() && row.getInt(1) >= 0) return row.getInt(1);
            }
        }
        return fallback;
    }

    private void writeNativeCommercePackCount(Connection db, int id, int count) throws SQLException {
        try (PreparedStatement row = db.prepareStatement(
                "REPLACE INTO bout_packdays (name, item, days) VALUES (?, ?, ?)")) {
            row.setString(1, botname);
            row.setInt(2, id);
            row.setInt(3, count);
            row.executeUpdate();
        }
    }

    private boolean swapNativeInventoryEquipment(int invSlot, int epart, int part) {
        int invId = inventitems[invSlot], eqId = getEquip(epart, part);
        String invKey = "inv" + invSlot, eqKey = nativeEquipDurKey(epart, part);
        int index = epart == 2 ? part - 3 : epart == 3 ? part - 11 : part;
        String column = NATIVE_EQUIP_COLUMNS[epart - 1][index];
        boolean countSlot = epart == 3 && part == 13;
        boolean committed = false;
        long[] toInventory = null, toEquipment = null;
        int packCount = 0;
        try (Connection db = sql.openNativeCommerceConnection()) {
            db.setAutoCommit(false);
            try {
                writeNativeCommerceSlot(db, invSlot, invId, eqId);
                try (PreparedStatement update = db.prepareStatement(
                        "UPDATE bout_characters SET " + column + "=? WHERE name=? AND " + column + "=?")) {
                    update.setInt(1, invId);
                    update.setString(2, botname);
                    update.setInt(3, eqId);
                    if (update.executeUpdate() != 1) throw new SQLException("Equipment slot changed");
                }
                toInventory = readNativeCommerceDuration(db, eqKey, eqId, true);
                toEquipment = readNativeCommerceDuration(db, invKey, invId, false);
                if (toEquipment[1] == 4) toEquipment[1] = 1;
                toEquipment[2] = nativeDurationExpiresAt((int) toEquipment[0], (int) toEquipment[1], toEquipment[2]);
                if (countSlot) {
                    if (isNativeSectorCountPackId(eqId)) {
                        toInventory[0] = readNativeCommercePackCount(db, eqId, (int) toInventory[0]);
                        toInventory[1] = 2;
                        toInventory[2] = 0L;
                    }
                    if (isNativeSectorCountPackId(invId)) {
                        packCount = (int) toEquipment[0];
                        toEquipment[1] = 2;
                        toEquipment[2] = 0L;
                    }
                    writeNativeCommercePackCount(db, invId, packCount);
                }
                writeNativeCommerceDuration(db, invKey, eqId, (int) toInventory[0], (int) toInventory[1], toInventory[2]);
                writeNativeCommerceDuration(db, eqKey, invId, (int) toEquipment[0], (int) toEquipment[1], toEquipment[2]);
                db.commit();
                committed = true;
            } catch (SQLException error) {
                db.rollback();
                throw error;
            }
        } catch (SQLException error) {
            debug("Equipment persistence failed: " + error.getMessage());
            if (!committed) return false;
        }
        inventitems[invSlot] = eqId;
        setEquipInMemory(invId, epart, part);
        nativeInvDurVal[invSlot] = (int) toInventory[0];
        nativeInvDurFlag[invSlot] = (int) toInventory[1];
        nativeInvExpiresAt[invSlot] = toInventory[2];
        setRawEquipDur(epart, part, (int) toEquipment[0], (int) toEquipment[1], toEquipment[2]);
        if (countSlot) {
            nativePackItem = invId;
            nativePackDays = packCount;
        }
        return true;
    }
    public synchronized void decrementNativeGameDurations()
    {
        if (sql == null || botname == null) return;
        if (!ChannelServer.NativeServerConfig.load().itemDurationDecayEnabled) return;
        java.util.List<int[]> updated = new java.util.ArrayList<>();
        java.util.List<int[]> cleared = new java.util.ArrayList<>();
        boolean committed = false;
        try (Connection db = sql.openNativeCommerceConnection()) {
            db.setAutoCommit(false);
            try (PreparedStatement character = db.prepareStatement(
                    "SELECT * FROM bout_characters WHERE name=? FOR UPDATE")) {
                character.setString(1, botname);
                try (ResultSet stored = character.executeQuery()) {
                    if (!stored.next()) throw new SQLException("Character missing");
                    for (int family = 0; family < NATIVE_EQUIP_COLUMNS.length; family++) {
                        int epart = family + 1;
                        String[] columns = NATIVE_EQUIP_COLUMNS[family];
                        for (int slot = 0; slot < columns.length; slot++) {
                            int part = slot + NATIVE_EQUIP_PART_OFFSETS[family];
                            int id = getEquip(epart, part);
                            if (id == 0 || stored.getInt(columns[slot]) != id) continue;
                            String key = nativeEquipDurKey(epart, part);
                            long[] duration = readNativeCommerceDuration(db, key, id, true);
                            if (duration[1] != 3) continue;
                            if (duration[0] > 1) {
                                int remaining = (int) duration[0] - 1;
                                writeNativeCommerceDuration(db, key, id, remaining, 3, 0L);
                                updated.add(new int[]{epart, part, remaining});
                            } else {
                                try (PreparedStatement clear = db.prepareStatement(
                                        "UPDATE bout_characters SET `" + columns[slot] + "`=0 WHERE name=?")) {
                                    clear.setString(1, botname);
                                    clear.executeUpdate();
                                }
                                writeNativeCommerceDuration(db, key, 0, 0, 0, 0L);
                                cleared.add(new int[]{epart, part});
                            }
                        }
                    }
                }
                db.commit();
                committed = true;
            } catch (SQLException error) {
                db.rollback();
                throw error;
            }
        } catch (SQLException error) {
            debug("Match equipment duration persistence failed: " + error.getMessage());
            if (!committed) return;
        }
        for (int[] slot : updated) {
            setRawEquipDur(slot[0], slot[1], slot[2], 3, 0L);
        }
        for (int[] slot : cleared) {
            setEquipInMemory(0, slot[0], slot[1]);
            setRawEquipDur(slot[0], slot[1], 0, 0, 0L);
        }
        if (!cleared.isEmpty()) loadEquipBonus();
        purgeExpiredNativeDurations();
    }
    private static int nativeTransformPartId(int id, int targetBot)
    {
        if (id <= 0) return 0;
        int cat = id / 1000000, bot = (id / 100000) % 10;
        if ((cat != 1 && cat != 2) || bot < 1 || bot > 3) return id;
        int cand = (cat * 10 + targetBot) * 100000 + (id % 100000);
        return java.util.Arrays.binarySearch(NATIVE_TRANSFORM_PARTS, cand) >= 0 ? cand : id;
    }
    /** 4fbf60 / 2b72: Transform-Coupon 5010200 -> switch bottype (1..3) and transform equipped parts. */
    public synchronized int transformNativeBot(int targetBot)
    {
        if (targetBot < 1 || targetBot > 3 || targetBot == this.bottype) return 0x60;
        int couponSlot = -1;
        for (int i = 0; i < 10; i++) if (this.inventitems[i] == 5010200) { couponSlot = i; break; }
        if (couponSlot < 0) return 0x60;
        loadNativeItemDurs();
        setInvent(0, couponSlot);
        clearNativeInvDur(couponSlot);
        this.bottype = targetBot;
        for (int i = 0; i < 3; i++) {
            int next = nativeTransformPartId(this.equipitemspart[i], targetBot);
            if (next != this.equipitemspart[i]) {
                this.equipitemspart[i] = next;
                saveNativeDur("part" + i, next, nativePartDurVal[i], nativePartDurFlag[i], nativePartExpiresAt[i]);
            }
        }
        updateEquip();
        updateBot();
        loadEquipBonus();
        return 0;
    }
    /** 2f57 (4fc050): [01 00][botType u16][00 00][02][10x9B inv][3x9B parts] = 124 bytes; [00 code] on refusal. */
    public synchronized byte[] nativeClassChangeReply(int code)
    {
        byte[] b = new byte[code != 0 ? 6 : 4 + 124];
        if (code != 0) { b[5] = (byte) code; }
        else {
            loadNativeItemDurs();
            b[4] = 1; b[6] = (byte) (this.bottype & 0xFF); b[7] = (byte) ((this.bottype >> 8) & 0xFF); b[10] = 2;
            for (int i = 0; i < 10; i++) {
                int id = this.inventitems[i], dv = id != 0 ? getNativeInvDurVal(i) : 0, df = id != 0 ? getNativeInvDurFlag(i) : 0;
                for (int k = 0; k < 4; k++) b[4 + 7 + i * 9 + k] = (byte) ((id >> (8 * k)) & 0xFF);
                for (int k = 0; k < 4; k++) b[4 + 7 + i * 9 + 4 + k] = (byte) ((dv >> (8 * k)) & 0xFF);
                b[4 + 7 + i * 9 + 8] = (byte) df;
            }
            for (int i = 0; i < 3; i++) {
                int id = this.equipitemspart[i], dv = id != 0 ? getNativeEquipDurVal(1, i) : 0, df = id != 0 ? getNativeEquipDurFlag(1, i) : 0;
                for (int k = 0; k < 4; k++) b[4 + 97 + i * 9 + k] = (byte) ((id >> (8 * k)) & 0xFF);
                for (int k = 0; k < 4; k++) b[4 + 97 + i * 9 + 4 + k] = (byte) ((dv >> (8 * k)) & 0xFF);
                b[4 + 97 + i * 9 + 8] = (byte) df;
            }
        }
        b[0] = (byte) (0x2F57 & 0xFF); b[1] = (byte) ((0x2F57 >> 8) & 0xFF);
        b[2] = (byte) ((b.length - 4) & 0xFF); b[3] = (byte) (((b.length - 4) >> 8) & 0xFF);
        return b;
    }

    // CStash: DAT_00a9120e (sheet +815) opened tabs, DAT_00a9120f (+816) 5 x 10 9-byte cells.
    private final int[] nativeStash = new int[50];
    private int nativeStashCount = 1;
    private boolean nativeStashLoaded;
    private void loadNativeStash()
    {
        if (nativeStashLoaded || this.botname == null) return;
        nativeStashLoaded = true;
        if (this.sql == null) return;
        sql.doupdate("CREATE TABLE IF NOT EXISTS `bout_stash` (`name` varchar(25) NOT NULL, `count` int NOT NULL DEFAULT 1, `items` varchar(600) NOT NULL DEFAULT '', PRIMARY KEY (`name`)) ENGINE=InnoDB DEFAULT CHARSET=latin1");
        try (ResultSet rs = sql.doqueryPrepared("SELECT `count`, `items` FROM bout_stash WHERE name=? LIMIT 1", this.botname)) {
            if (rs != null && rs.next()) {
                nativeStashCount = Math.max(1, Math.min(5, rs.getInt("count")));
                int[] items = decodeNativeStashItems(rs.getString("items"));
                System.arraycopy(items, 0, nativeStash, 0, nativeStash.length);
            }
        } catch (Exception e) { debug("stash load: " + e.getMessage()); }
    }
    private static int[] decodeNativeStashItems(String stored) {
        int[] items = new int[50];
        String[] ids = stored.split(",");
        for (int i = 0; i < ids.length && i < items.length; i++) {
            if (!ids[i].trim().isEmpty()) items[i] = Integer.parseInt(ids[i].trim());
        }
        return items;
    }
    public synchronized int getNativeStashCount() { loadNativeStash(); return nativeStashCount; }
    public synchronized int getNativeStash(int tab, int cell) { loadNativeStash(); return nativeStash[tab * 10 + cell]; }

    private void ensureNativeStashRow(Connection db) throws SQLException {
        try (PreparedStatement ensure = db.prepareStatement(
                "INSERT INTO bout_stash (name, items) VALUES (?, '') ON DUPLICATE KEY UPDATE name=name")) {
            ensure.setString(1, botname);
            ensure.executeUpdate();
        }
    }

    public synchronized int moveNativeStashItem(boolean putIn, int tab, int source) {
        loadNativeItemDurs();
        if (tab < 0 || tab >= nativeStashCount || source < 0 || source >= 10) return 0x62;
        if (sql == null || botname == null) return 0x60;
        int start = tab * 10;
        int item = putIn ? inventitems[source] : nativeStash[start + source];
        if (item == 0) return 0x60;
        int free = -1;
        for (int cell = 0; cell < 10 && free < 0; cell++) {
            if ((putIn ? nativeStash[start + cell] : inventitems[cell]) == 0) free = cell;
        }
        if (free < 0) return 0x61;
        int invSlot = putIn ? source : free;
        int stashSlot = start + (putIn ? free : source);
        int duration = putIn ? nativeInvDurVal[invSlot] : nativeStashDurVal[stashSlot];
        int flag = putIn ? nativeInvDurFlag[invSlot] : nativeStashDurFlag[stashSlot];
        long expiresAt = putIn ? nativeInvExpiresAt[invSlot] : nativeStashExpiresAt[stashSlot];
        int nextInv = putIn ? 0 : item;
        int nextStash = putIn ? item : 0;
        java.util.StringJoiner cells = new java.util.StringJoiner(",");
        for (int i = 0; i < nativeStash.length; i++) cells.add(Integer.toString(i == stashSlot ? nextStash : nativeStash[i]));
        boolean committed = false;
        try (Connection db = sql.openNativeCommerceConnection()) {
            db.setAutoCommit(false);
            try {
                writeNativeCommerceSlot(db, invSlot, inventitems[invSlot], nextInv);
                ensureNativeStashRow(db);
                try (PreparedStatement query = db.prepareStatement("SELECT `count`,items FROM bout_stash WHERE name=? FOR UPDATE")) {
                    query.setString(1, botname);
                    try (ResultSet row = query.executeQuery()) {
                        if (!row.next() || row.getInt(1) != nativeStashCount ||
                                !java.util.Arrays.equals(nativeStash, decodeNativeStashItems(row.getString(2)))) {
                            throw new SQLException("Stash contents changed");
                        }
                    }
                }
                try (PreparedStatement update = db.prepareStatement("UPDATE bout_stash SET items=? WHERE name=?")) {
                    update.setString(1, cells.toString()); update.setString(2, botname);
                    update.executeUpdate();
                }
                writeNativeCommerceDuration(db, "inv" + invSlot, nextInv, putIn ? 0 : duration, putIn ? 0 : flag, putIn ? 0L : expiresAt);
                writeNativeCommerceDuration(db, "stash" + stashSlot, nextStash, putIn ? duration : 0, putIn ? flag : 0, putIn ? expiresAt : 0L);
                db.commit();
                committed = true;
            } catch (SQLException | NumberFormatException error) {
                db.rollback();
                throw error;
            }
        } catch (SQLException | NumberFormatException error) {
            debug("Stash move persistence failed: " + error.getMessage());
            if (!committed) return 0x60;
        }
        inventitems[invSlot] = nextInv;
        nativeInvDurVal[invSlot] = putIn ? 0 : duration;
        nativeInvDurFlag[invSlot] = putIn ? 0 : flag;
        nativeInvExpiresAt[invSlot] = putIn ? 0L : expiresAt;
        nativeStash[stashSlot] = nextStash;
        nativeStashDurVal[stashSlot] = putIn ? duration : 0;
        nativeStashDurFlag[stashSlot] = putIn ? flag : 0;
        nativeStashExpiresAt[stashSlot] = putIn ? expiresAt : 0L;
        return 0;
    }
    private String nativeStashSheet(int length)
    {
        loadNativeStash(); loadNativeItemDurs(); purgeExpiredNativeDurations();
        if (length > 815) return "";
        StringBuilder out = new StringBuilder();
        while (length + out.length() < 815) out.append((char) 0);
        out.append((char) nativeStashCount);
        for (int i = 0; i < 50; i++) {
            int id = nativeStash[i];
            int dv = id != 0 ? nativeStashDurVal[i] : 0;
            int df = id != 0 ? nativeStashDurFlag[i] : 0;
            if (id != 0 && df == 0) { df = nativeDefaultDurFlag(id, false); dv = nativeDefaultDurVal(id); }
            for (int k = 0; k < 4; k++) out.append((char) ((id >> (8 * k)) & 0xFF));
            for (int k = 0; k < 4; k++) out.append((char) ((dv >> (8 * k)) & 0xFF));
            out.append((char) df);
        }
        return out.toString();
    }
    /** 2f4d/2f4e: [01 00][marker 02][10 inventory items][tab @0x5d][10 stash items @0x5e]; [00 code] on refusal. */
    public synchronized byte[] nativeStashReply(int frame, int tab, int code)
    {
        byte[] b = new byte[code != 0 ? 6 : 4 + 184];
        if (code != 0) { b[5] = (byte) code; }
        else {
            loadNativeItemDurs(); purgeExpiredNativeDurations();
            b[4] = 1; b[6] = 2;
            for (int i = 0; i < 10; i++) {
                int id = this.inventitems[i], dv = id != 0 ? getNativeInvDurVal(i) : 0, df = id != 0 ? getNativeInvDurFlag(i) : 0;
                for (int k = 0; k < 4; k++) b[4 + 3 + i * 9 + k] = (byte) ((id >> (8 * k)) & 0xFF);
                for (int k = 0; k < 4; k++) b[4 + 3 + i * 9 + 4 + k] = (byte) ((dv >> (8 * k)) & 0xFF);
                b[4 + 3 + i * 9 + 8] = (byte) df;
            }
            b[4 + 0x5d] = (byte) tab;
            for (int i = 0; i < 10; i++) {
                int sid = getNativeStash(tab, i), idx = tab * 10 + i;
                int dv = sid != 0 ? nativeStashDurVal[idx] : 0, df = sid != 0 ? nativeStashDurFlag[idx] : 0;
                if (sid != 0 && df == 0) { df = nativeDefaultDurFlag(sid, false); dv = nativeDefaultDurVal(sid); }
                for (int k = 0; k < 4; k++) b[4 + 0x5e + i * 9 + k] = (byte) ((sid >> (8 * k)) & 0xFF);
                for (int k = 0; k < 4; k++) b[4 + 0x5e + i * 9 + 4 + k] = (byte) ((dv >> (8 * k)) & 0xFF);
                b[4 + 0x5e + i * 9 + 8] = (byte) df;
            }
        }
        b[0] = (byte) (frame & 0xFF); b[1] = (byte) ((frame >> 8) & 0xFF);
        b[2] = (byte) ((b.length - 4) & 0xFF); b[3] = (byte) (((b.length - 4) >> 8) & 0xFF);
        return b;
    }
    /** 2b67/2f4c: increment native stash tab count up to maxTabs and persist. */
    public synchronized int expandNativeStash(int maxTabs, int price)
    {
        loadNativeStash();
        if (nativeStashCount >= maxTabs) return -0x61;
        if (coins < price) return -0x41;
        if (sql == null || botname == null) return -0x60;
        int nextCount = nativeStashCount + 1;
        int nextCoins = coins - price;
        boolean committed = false;
        try (Connection db = sql.openNativeCommerceConnection()) {
            db.setAutoCommit(false);
            try {
                writeNativeCommerceWallet(db, true, coins, nextCoins);
                ensureNativeStashRow(db);
                try (PreparedStatement update = db.prepareStatement(
                        "UPDATE bout_stash SET `count`=? WHERE name=? AND `count`=?")) {
                    update.setInt(1, nextCount); update.setString(2, botname); update.setInt(3, nativeStashCount);
                    if (update.executeUpdate() != 1) throw new SQLException("Stash tab count changed");
                }
                db.commit();
                committed = true;
            } catch (SQLException error) {
                db.rollback();
                throw error;
            }
        } catch (SQLException error) {
            debug("Stash purchase persistence failed: " + error.getMessage());
            if (!committed) return -0x60;
        }
        nativeStashCount = nextCount;
        coins = nextCoins;
        return nextCount;
    }
    /** 2f4c: [01 00][count u8] on success; [00 code] on refusal. */
    public synchronized byte[] nativeBuyStashReply(int newCount, int code)
    {
        byte[] b = new byte[code != 0 ? 6 : 4 + 3];
        if (code != 0) { b[5] = (byte) code; }
        else { b[4] = 1; b[6] = (byte) newCount; }
        b[0] = (byte) (0x2F4C & 0xFF); b[1] = (byte) ((0x2F4C >> 8) & 0xFF);
        b[2] = (byte) ((b.length - 4) & 0xFF); b[3] = (byte) (((b.length - 4) >> 8) & 0xFF);
        return b;
    }
    /** 2f55 (4fd4a0): [01 00][marker 02][10 x 9-byte inventory] = 93 bytes; [00 code] on refusal. */
    public synchronized byte[] nativeCombineReply(int code)
    {
        byte[] b = new byte[code != 0 ? 6 : 4 + 93];
        if (code != 0) { b[5] = (byte) code; }
        else {
            loadNativeItemDurs();
            b[4] = 1; b[6] = 2;
            for (int i = 0; i < 10; i++) {
                int id = this.inventitems[i], dv = id != 0 ? getNativeInvDurVal(i) : 0, df = id != 0 ? getNativeInvDurFlag(i) : 0;
                for (int k = 0; k < 4; k++) b[4 + 3 + i * 9 + k] = (byte) ((id >> (8 * k)) & 0xFF);
                for (int k = 0; k < 4; k++) b[4 + 3 + i * 9 + 4 + k] = (byte) ((dv >> (8 * k)) & 0xFF);
                b[4 + 3 + i * 9 + 8] = (byte) df;
            }
        }
        b[0] = (byte) (0x2F55 & 0xFF); b[1] = (byte) ((0x2F55 >> 8) & 0xFF);
        b[2] = (byte) ((b.length - 4) & 0xFF); b[3] = (byte) (((b.length - 4) >> 8) & 0xFF);
        return b;
    }

    // 49a2c0 reads the equipped pack's days dword at sheet +535 (0xa910f6).
    // bout_characters stores only the item id. The remaining count starts at
    // bout_items.days (item.bin +56) and 2b36 subtracts one.
    public static boolean isNativeRevivalPackId(int id)
    {
        return id >= 4030101 && id <= 4030104;
    }
    public static boolean isNativeSectorHpPackId(int id)
    {
        return (id >= 4030201 && id <= 4030203) || id == 4030301 || id == 4030401;
    }
    public static boolean isNativeSectorCountPackId(int id)
    {
        return isNativeRevivalPackId(id) || isNativeSectorHpPackId(id);
    }
    private int nativePackItem = Integer.MIN_VALUE;
    private int nativePackDays = 0;
    private boolean nativePackTableReady;
    private void ensureNativePackTable()
    {
        if (nativePackTableReady || this.sql == null) return;
        nativePackTableReady = true;
        sql.doupdate("CREATE TABLE IF NOT EXISTS `bout_packdays` (`name` varchar(25) NOT NULL, `item` int NOT NULL DEFAULT 0, `days` int NOT NULL DEFAULT 0, PRIMARY KEY (`name`)) ENGINE=InnoDB DEFAULT CHARSET=latin1");
    }
    public synchronized int nativeRevivalPackDays()
    {
        int id = this.equipitemspack[2];
        if (nativePackItem == id) return nativePackDays;
        if (this.sql == null) {
            int days = isNativeSectorCountPackId(id) ? nativeDefaultDurVal(id) : 0;
            nativePackItem = id;
            nativePackDays = days;
            return days;
        }
        ensureNativePackTable();
        int storedItem = Integer.MIN_VALUE, storedDays = -1;
        try (ResultSet rs = sql.doqueryPrepared("SELECT `item`, `days` FROM bout_packdays WHERE name=? LIMIT 1", this.botname)) {
            if (rs != null && rs.next()) { storedItem = rs.getInt("item"); storedDays = rs.getInt("days"); }
        } catch (Exception e) { debug("pack days: " + e.getMessage()); }
        int days;
        if (storedItem == id && storedDays >= 0) days = storedDays;
        else if (isNativeSectorCountPackId(id)) {
            loadNativeItemDurs();
            days = nativePackDurVal[2];
        } else {
            days = 0;
            if (id != 0 && item != null) { int catalog = item.getCoinDays(id); if (catalog > 0) days = catalog; }
        }
        nativePackItem = id;
        nativePackDays = days;
        return days;
    }
    /** 592f80(2) / 2b36. Slot 2 and RevivalPack ids 4030101..4030104 only. */
    public synchronized boolean useNativeRevivalPack()
    {
        int id = this.equipitemspack[2];
        return isNativeRevivalPackId(id) && consumeNativePackUse(id);
    }
    /** 592f80(2) / 2b36 when alive in Sector with HP Pack 4030201..4030203, 4030301, 4030401. */
    public synchronized boolean useNativeSectorHpPack()
    {
        int id = this.equipitemspack[2];
        return isNativeSectorHpPackId(id) && consumeNativePackUse(id);
    }

    public synchronized int getNativeHpPackRemaining() { return nativePackDays; }

    private boolean consumeNativePackUse(int id) {
        if (sql == null || botname == null) return false;
        int remaining = 0;
        boolean committed = false;
        try (Connection db = sql.openNativeCommerceConnection()) {
            db.setAutoCommit(false);
            try (PreparedStatement equipped = db.prepareStatement(
                    "SELECT equippack FROM bout_characters WHERE name=? FOR UPDATE")) {
                equipped.setString(1, botname);
                try (ResultSet stored = equipped.executeQuery()) {
                    if (!stored.next() || stored.getInt(1) != id) {
                        db.rollback();
                        return false;
                    }
                }
                int fallback = (int) readNativeCommerceDuration(db, "pack2", id, true)[0];
                int count = readNativeCommercePackCount(db, id, fallback);
                if (count == 0) {
                    db.rollback();
                    return false;
                }
                remaining = count - 1;
                if (remaining > 0) {
                    writeNativeCommercePackCount(db, id, remaining);
                    writeNativeCommerceDuration(db, "pack2", id, remaining, 2, 0L);
                } else {
                    try (PreparedStatement clearEquip = db.prepareStatement(
                            "UPDATE bout_characters SET equippack=0 WHERE name=?")) {
                        clearEquip.setString(1, botname);
                        clearEquip.executeUpdate();
                    }
                    try (PreparedStatement delPack = db.prepareStatement(
                            "DELETE FROM bout_packdays WHERE name=?")) {
                        delPack.setString(1, botname);
                        delPack.executeUpdate();
                    }
                    writeNativeCommerceDuration(db, "pack2", 0, 0, 0, 0L);
                }
                db.commit();
                committed = true;
            } catch (SQLException error) {
                db.rollback();
                throw error;
            }
        } catch (SQLException error) {
            debug("Pack use persistence failed: " + error.getMessage());
            if (!committed) return false;
        }
        if (remaining > 0) {
            nativePackItem = id;
            nativePackDays = remaining;
            nativePackDurVal[2] = remaining;
            nativePackDurFlag[2] = 2;
            nativePackExpiresAt[2] = 0L;
        } else {
            equipitemspack[2] = 0;
            nativePackItem = 0;
            nativePackDays = 0;
            nativePackDurVal[2] = 0;
            nativePackDurFlag[2] = 0;
            nativePackExpiresAt[2] = 0L;
            loadEquipBonus();
        }
        return true;
    }

    // --- H3/H4/Friends Native Social Helpers (bout_friends, bout_guilds, bout_guild_members, bout_guild_requests, Trade swap) ---
    private volatile boolean nativeSocialTablesReady;
    private int nativeGuildId = 0;
    public synchronized int getGuildId() {
        ensureSocialTables();
        try (ResultSet rs = sql.doqueryPrepared("SELECT guild_id FROM bout_guild_members WHERE name=? LIMIT 1", this.botname)) {
            this.nativeGuildId = (rs != null && rs.next()) ? rs.getInt(1) : 0;
        } catch (Exception e) {}
        return this.nativeGuildId;
    }
    private void ensureSocialTables() {
        if (nativeSocialTablesReady) return;
        nativeSocialTablesReady = true;
        sql.doupdate("CREATE TABLE IF NOT EXISTS `bout_friends` (`owner` varchar(25) NOT NULL, `friend` varchar(25) NOT NULL, PRIMARY KEY (`owner`,`friend`)) ENGINE=MyISAM DEFAULT CHARSET=latin1");
        sql.doupdate("CREATE TABLE IF NOT EXISTS `bout_guilds` (`id` int NOT NULL AUTO_INCREMENT, `name` varchar(25) NOT NULL, `master` varchar(25) NOT NULL, `created_at` varchar(25) NOT NULL, `max_members` int NOT NULL DEFAULT 10, `item_bonus_members` int NOT NULL DEFAULT 0, `points` int NOT NULL DEFAULT 0, `notice` varchar(120) NOT NULL DEFAULT '', PRIMARY KEY (`id`), UNIQUE KEY `uk_guild_name` (`name`)) ENGINE=InnoDB DEFAULT CHARSET=latin1");
        sql.doupdate("CREATE TABLE IF NOT EXISTS `bout_guild_members` (`guild_id` int NOT NULL, `name` varchar(25) NOT NULL, `points` int NOT NULL DEFAULT 0, PRIMARY KEY (`name`)) ENGINE=InnoDB DEFAULT CHARSET=latin1");
        sql.doupdate("CREATE TABLE IF NOT EXISTS `bout_guild_requests` (`guild_id` int NOT NULL, `name` varchar(25) NOT NULL, `level` int NOT NULL DEFAULT 1, PRIMARY KEY (`guild_id`,`name`)) ENGINE=MyISAM DEFAULT CHARSET=latin1");
        sql.doupdate("CREATE TABLE IF NOT EXISTS `bout_memos` (`id` int NOT NULL AUTO_INCREMENT, `sender` varchar(25) NOT NULL, `recipient` varchar(25) NOT NULL, `message` varchar(120) NOT NULL, `created_at` varchar(25) NOT NULL, `is_read` tinyint NOT NULL DEFAULT 0, PRIMARY KEY (`id`), KEY `idx_memo_rec` (`recipient`,`id`)) ENGINE=MyISAM DEFAULT CHARSET=latin1");
        sql.doupdate("CREATE TABLE IF NOT EXISTS `bout_gifts` (`id` int NOT NULL AUTO_INCREMENT, `sender` varchar(25) NOT NULL, `recipient` varchar(25) NOT NULL, `gift_type` int NOT NULL DEFAULT 0, `title` varchar(40) NOT NULL, `item_id` int NOT NULL DEFAULT 0, `item_dur` int NOT NULL DEFAULT 0, `item_flag` int NOT NULL DEFAULT 0, `gigas` int NOT NULL DEFAULT 0, `botstract` int NOT NULL DEFAULT 0, `created_at` varchar(25) NOT NULL, PRIMARY KEY (`id`), KEY `idx_gift_rec` (`recipient`,`id`)) ENGINE=InnoDB DEFAULT CHARSET=latin1");
        sql.doupdate("CREATE TABLE IF NOT EXISTS `bout_blocks` (`owner` varchar(25) NOT NULL, `blocked` varchar(25) NOT NULL, PRIMARY KEY (`owner`,`blocked`)) ENGINE=InnoDB DEFAULT CHARSET=latin1");
        try { sql.doupdate("ALTER TABLE `bout_users` ADD COLUMN `is_gm` tinyint(1) NOT NULL DEFAULT 0"); } catch (Exception ignored) {}
        try { sql.doupdate("ALTER TABLE `bout_guilds` ADD COLUMN `item_bonus_members` int NOT NULL DEFAULT 0"); } catch (Exception ignored) {}
    }
    public static byte[] nativePacketBytes(int commandId, byte[] body) {
        int len = body == null ? 0 : body.length;
        byte[] out = new byte[4 + len];
        out[0] = (byte) (commandId & 0xFF);
        out[1] = (byte) ((commandId >> 8) & 0xFF);
        out[2] = (byte) (len & 0xFF);
        out[3] = (byte) ((len >> 8) & 0xFF);
        if (len > 0) System.arraycopy(body, 0, out, 4, len);
        return out;
    }
    public static byte[] nativePacketBytes(int commandId, String body) {
        try { return nativePacketBytes(commandId, body == null ? new byte[0] : body.getBytes("ISO8859-1")); }
        catch (Exception e) { return nativePacketBytes(commandId, new byte[0]); }
    }
    public static String nativeCString(byte[] data, int off, int maxLen) {
        if (data == null || off >= data.length) return "";
        int end = off, limit = Math.min(data.length, off + maxLen);
        while (end < limit && data[end] != 0) end++;
        try { return new String(data, off, end - off, "ISO8859-1").trim(); }
        catch (Exception e) { return ""; }
    }
    public static void putNativeCString(byte[] dst, int off, int maxLen, String s) {
        if (s == null) return;
        try {
            byte[] src = s.getBytes("ISO8859-1");
            int n = Math.min(maxLen - 1, src.length);
            if (n > 0) System.arraycopy(src, 0, dst, off, n);
        } catch (Exception e) {}
    }
    public synchronized boolean hasNativeFriend(String target) {
        ensureSocialTables();
        try (ResultSet rs = sql.doqueryPrepared("SELECT 1 FROM bout_friends WHERE owner=? AND LOWER(friend)=LOWER(?) LIMIT 1", this.botname, target)) {
            return rs != null && rs.next();
        } catch (Exception e) { return false; }
    }
    public synchronized int addNativeFriend(String target) {
        ensureSocialTables();
        if (target == null || target.isEmpty() || target.equalsIgnoreCase(this.botname)) return 1;
        String canonical = null;
        try (ResultSet rs = sql.doqueryPrepared("SELECT name FROM bout_characters WHERE LOWER(name)=LOWER(?) LIMIT 1", target)) {
            if (rs != null && rs.next()) canonical = rs.getString(1);
        } catch (Exception e) {}
        if (canonical == null) return 2;
        if (hasNativeFriend(canonical)) return 3;
        int count = 0;
        try (ResultSet rs = sql.doqueryPrepared("SELECT COUNT(*) FROM bout_friends WHERE owner=?", this.botname)) {
            if (rs != null && rs.next()) count = rs.getInt(1);
        } catch (Exception e) {}
        if (count >= 10) return 4;
        if (sql.doupdatePreparedCount("INSERT IGNORE INTO bout_friends (owner, friend) VALUES (?, ?)", this.botname, canonical) < 0) {
            return 5;
        }
        return 0;
    }
    public synchronized boolean removeNativeFriend(String target) {
        ensureSocialTables();
        return sql.doupdatePreparedCount("DELETE FROM bout_friends WHERE owner=? AND LOWER(friend)=LOWER(?)", this.botname, target) > 0;
    }
    public synchronized byte[] nativeFriendListPacket(int cmd, Lobby lobby) {
        ensureSocialTables();
        byte[] body = new byte[2 + 230];
        body[0] = 1;
        int idx = 0;
        try (ResultSet rs = sql.doqueryPrepared(
                "SELECT f.friend, COALESCE(c.level, 1) FROM bout_friends f LEFT JOIN bout_characters c ON c.name = f.friend WHERE f.owner=? ORDER BY f.friend LIMIT 10",
                this.botname)) {
            while (rs != null && rs.next() && idx < 10) {
                String fn = rs.getString(1);
                int lvl = rs.getInt(2);
                int on = (lobby != null && lobby.isCharOnline(fn)) ? 1 : 0;
                int off = 2 + idx * 23;
                putNativeCString(body, off, 15, fn);
                putLE(body, off + 15, lvl, 4);
                putLE(body, off + 19, on, 4);
                idx++;
            }
        } catch (Exception e) {}
        return nativePacketBytes(cmd, body);
    }
    public byte[] nativeTradeCompletePacket() {
        loadNativeItemDurs();
        byte[] body = new byte[100];
        body[0] = 1;
        body[1] = 1;
        for (int i = 0; i < 10; i++) {
            int iid = this.inventitems[i];
            int dv = iid != 0 ? getNativeInvDurVal(i) : 0;
            int df = iid != 0 ? getNativeInvDurFlag(i) : 0;
            int off = 2 + i * 9;
            putLE(body, off, iid, 4);
            putLE(body, off + 4, dv, 4);
            body[off + 8] = (byte) df;
        }
        putLE(body, 92, this.gigas, 4);
        putLE(body, 96, this.botstract, 4);
        return nativePacketBytes(0x2733, body);
    }
    private static final class NativeTradeInventory {
        final BotClass bot;
        final int[] ids, durations, flags;
        final long[] expiresAt;
        final boolean[] touched = new boolean[10];

        NativeTradeInventory(BotClass bot) {
            this.bot = bot;
            this.ids = bot.inventitems.clone();
            this.durations = bot.nativeInvDurVal.clone();
            this.flags = bot.nativeInvDurFlag.clone();
            this.expiresAt = bot.nativeInvExpiresAt.clone();
        }

        boolean removeOffer(int[] slots, int[] offerIds, int[] offerDurations, int[] offerFlags) {
            for (int i = 0; i < slots.length; i++) {
                int slot = slots[i];
                if (slot < 0) continue;
                if (slot >= ids.length || ids[slot] == 0 || ids[slot] != offerIds[i] ||
                        durations[slot] != offerDurations[i] || flags[slot] != offerFlags[i]) return false;
                ids[slot] = 0;
                durations[slot] = 0;
                flags[slot] = 0;
                expiresAt[slot] = 0L;
                touched[slot] = true;
            }
            return true;
        }

        boolean receiveOffer(int[] offerIds, int[] offerDurations, int[] offerFlags) {
            int slot = 0;
            for (int i = 0; i < offerIds.length; i++) {
                if (offerIds[i] == 0) continue;
                while (slot < ids.length && ids[slot] != 0) slot++;
                if (slot == ids.length) return false;
                ids[slot] = offerIds[i];
                durations[slot] = offerDurations[i];
                flags[slot] = offerFlags[i];
                expiresAt[slot] = nativeDurationExpiresAt(offerDurations[i], offerFlags[i], 0L);
                touched[slot] = true;
            }
            return true;
        }

        void persist(Connection db) throws SQLException {
            for (int slot = 0; slot < ids.length; slot++) {
                if (!touched[slot]) continue;
                int oldId = bot.inventitems[slot];
                bot.writeNativeCommerceSlot(db, slot, oldId, ids[slot]);
                String key = "inv" + slot;
                long[] stored = bot.readNativeCommerceDuration(db, key, oldId, false);
                if (stored[0] != bot.nativeInvDurVal[slot] || stored[1] != bot.nativeInvDurFlag[slot]) {
                    throw new SQLException("Trade inventory duration changed");
                }
                bot.writeNativeCommerceDuration(db, key, ids[slot], durations[slot], flags[slot], expiresAt[slot]);
            }
        }

        void apply() {
            System.arraycopy(ids, 0, bot.inventitems, 0, ids.length);
            System.arraycopy(durations, 0, bot.nativeInvDurVal, 0, durations.length);
            System.arraycopy(flags, 0, bot.nativeInvDurFlag, 0, flags.length);
            System.arraycopy(expiresAt, 0, bot.nativeInvExpiresAt, 0, expiresAt.length);
        }
    }

    public static int executeNativeTrade(BotClass a, BotClass b, Lobby.NativeTradeSession offer) {
        if (a == null || b == null || a == b) return 1;
        BotClass first = a.id <= b.id ? a : b;
        BotClass second = first == a ? b : a;
        synchronized (first) {
            synchronized (second) {
                a.loadNativeItemDurs();
                b.loadNativeItemDurs();
                int aGigas = offer.p1Gigas, bGigas = offer.p2Gigas, aBst = offer.p1Botstract, bBst = offer.p2Botstract;
                if (aGigas < 0 || bGigas < 0 || aBst < 0 || bBst < 0) return 2;
                if (a.gigas < aGigas || b.gigas < bGigas || a.botstract < aBst || b.botstract < bBst) return 2;
                long aNextGigas = (long)a.gigas - aGigas + bGigas, bNextGigas = (long)b.gigas - bGigas + aGigas;
                long aNextBst = (long)a.botstract - aBst + bBst, bNextBst = (long)b.botstract - bBst + aBst;
                if (aNextGigas > Integer.MAX_VALUE || bNextGigas > Integer.MAX_VALUE ||
                        aNextBst > Integer.MAX_VALUE || bNextBst > Integer.MAX_VALUE) return 2;
                NativeTradeInventory aInventory = new NativeTradeInventory(a), bInventory = new NativeTradeInventory(b);
                if (!aInventory.removeOffer(offer.p1Slots, offer.p1Ids, offer.p1Durs, offer.p1Flags) ||
                    !bInventory.removeOffer(offer.p2Slots, offer.p2Ids, offer.p2Durs, offer.p2Flags)) return 3;
                if (!aInventory.receiveOffer(offer.p2Ids, offer.p2Durs, offer.p2Flags) ||
                    !bInventory.receiveOffer(offer.p1Ids, offer.p1Durs, offer.p1Flags)) return 4;
                boolean committed = false;
                try (Connection db = a.sql.openNativeCommerceConnection()) {
                    db.setAutoCommit(false);
                    try {
                        a.writeNativeTradeBalance(db, (int)aNextGigas, (int)aNextBst);
                        b.writeNativeTradeBalance(db, (int)bNextGigas, (int)bNextBst);
                        aInventory.persist(db);
                        bInventory.persist(db);
                        db.commit();
                        committed = true;
                    } catch (SQLException error) {
                        db.rollback();
                        throw error;
                    }
                } catch (SQLException error) {
                    a.debug("Trade persistence failed: " + error.getMessage());
                    if (!committed) return 1;
                }
                aInventory.apply();
                bInventory.apply();
                a.gigas = (int)aNextGigas;
                b.gigas = (int)bNextGigas;
                a.botstract = (int)aNextBst;
                b.botstract = (int)bNextBst;
                return 0;
            }
        }
    }

    private void writeNativeTradeBalance(Connection db, int nextGigas, int nextBst) throws SQLException {
        writeNativeCommerceWallet(db, false, gigas, nextGigas);
        writeNativeCommerceCounter(db, "UPDATE bout_characters SET botstract=? WHERE name=? AND botstract=?",
                botname, botstract, nextBst);
    }
    public synchronized int[] readGuildMembership() {
        ensureSocialTables();
        try (ResultSet rs = sql.doqueryPrepared(
                "SELECT gm.guild_id, g.master FROM bout_guild_members gm JOIN bout_guilds g ON g.id=gm.guild_id WHERE gm.name=? LIMIT 1",
                this.botname)) {
            if (rs != null && rs.next()) {
                int gid = rs.getInt(1);
                int master = this.botname.equalsIgnoreCase(rs.getString(2)) ? 1 : 0;
                this.nativeGuildId = gid;
                return new int[]{gid, 2, master};
            }
        } catch (Exception e) {}
        this.nativeGuildId = 0;
        try (ResultSet rs = sql.doqueryPrepared("SELECT guild_id FROM bout_guild_requests WHERE name=? LIMIT 1", this.botname)) {
            if (rs != null && rs.next()) return new int[]{rs.getInt(1), 1, 0};
        } catch (Exception e) {}
        return new int[]{0, 0, 0};
    }
    public synchronized byte[] nativeGuildStatePacket() {
        int[] st = readGuildMembership();
        byte[] body = new byte[46];
        putLE(body, 0, st[0], 4);
        putLE(body, 4, st[1], 4);
        body[26] = (byte) st[2];
        if (st[0] > 0) {
            try (ResultSet rs = sql.doqueryPrepared("SELECT name FROM bout_guilds WHERE id=? LIMIT 1", Integer.valueOf(st[0]))) {
                if (rs != null && rs.next()) putNativeCString(body, 27, 19, rs.getString(1));
            } catch (Exception e) {}
        }
        return nativePacketBytes(0x2F46, body);
    }
    public synchronized byte[] nativeGuildInfoPacket(int guildId) {
        ensureSocialTables();
        int gid = guildId > 0 ? guildId : readGuildMembership()[0];
        if (gid <= 0) return nativePacketBytes(0x2F45, new byte[2]);
        byte[] body = new byte[192];
        try (ResultSet rs = sql.doqueryPrepared(
                "SELECT g.id, g.name, g.master, g.created_at, g.max_members, g.points, g.notice, (SELECT COUNT(*) FROM bout_guild_members gm WHERE gm.guild_id=g.id) AS cnt FROM bout_guilds g WHERE g.id=? LIMIT 1",
                Integer.valueOf(gid))) {
            if (rs == null || !rs.next()) return nativePacketBytes(0x2F45, new byte[2]);
            body[0] = 1;
            putLE(body, 2, rs.getInt("id"), 4);
            putNativeCString(body, 6, 17, rs.getString("name"));
            putNativeCString(body, 23, 15, rs.getString("master"));
            putNativeCString(body, 44, 20, rs.getString("created_at"));
            putLE(body, 64, rs.getInt("cnt"), 4);
            putLE(body, 68, rs.getInt("max_members"), 4);
            putLE(body, 72, rs.getInt("points"), 4);
            putLE(body, 76, 1, 4);
            putNativeCString(body, 80, 102, rs.getString("notice"));
        } catch (Exception e) { return nativePacketBytes(0x2F45, new byte[2]); }
        return nativePacketBytes(0x2F45, body);
    }
    public synchronized byte[] nativeGuildMembersPacket(int guildId) {
        ensureSocialTables();
        int gid = guildId > 0 ? guildId : readGuildMembership()[0];
        byte[] body = new byte[100 * 19];
        if (gid <= 0) return nativePacketBytes(0x2F48, body);
        int idx = 0;
        try (ResultSet rs = sql.doqueryPrepared("SELECT name, points FROM bout_guild_members WHERE guild_id=? ORDER BY points DESC, name ASC LIMIT 100", Integer.valueOf(gid))) {
            while (rs != null && rs.next() && idx < 100) {
                putNativeCString(body, idx * 19, 15, rs.getString(1));
                putLE(body, idx * 19 + 15, rs.getInt(2), 4);
                idx++;
            }
        } catch (Exception e) {}
        return nativePacketBytes(0x2F48, body);
    }
    public synchronized byte[] nativeGuildRequestsPacket(int guildId) {
        ensureSocialTables();
        int gid = guildId > 0 ? guildId : readGuildMembership()[0];
        byte[] body = new byte[2 + 100 * 23];
        body[0] = 1;
        if (gid <= 0) return nativePacketBytes(0x2F49, body);
        int idx = 0;
        try (ResultSet rs = sql.doqueryPrepared("SELECT name, level FROM bout_guild_requests WHERE guild_id=? ORDER BY name ASC LIMIT 100", Integer.valueOf(gid))) {
            while (rs != null && rs.next() && idx < 100) {
                putNativeCString(body, 2 + idx * 23, 15, rs.getString(1));
                putLE(body, 2 + idx * 23 + 15, rs.getInt(2), 4);
                idx++;
            }
        } catch (Exception e) {}
        return nativePacketBytes(0x2F49, body);
    }
    public synchronized int createNativeGuild(String guildName) {
        ensureSocialTables();
        ChannelServer.NativeServerConfig cfg = ChannelServer.NativeServerConfig.load();
        int[] st = readGuildMembership();
        if (st[1] != 0) return 5;
        if (this.level < cfg.guildCreateMinLevel) return 2;
        if (this.gigas < cfg.guildCreateGigasCost) return 3;
        if (guildName == null || !guildName.matches("[A-Za-z0-9]{4,20}")) return 4;
        String now = new java.text.SimpleDateFormat("yyyy-MM-dd").format(new java.util.Date());
        int newId = 0;
        int nextGigas = gigas - cfg.guildCreateGigasCost;
        boolean committed = false;
        try (Connection db = sql.openNativeCommerceConnection()) {
            db.setAutoCommit(false);
            try {
                writeNativeCommerceWallet(db, false, gigas, nextGigas);
                try (PreparedStatement insert = db.prepareStatement(
                        "INSERT INTO bout_guilds (name, master, created_at, max_members, points, notice) VALUES (?, ?, ?, ?, 0, '')",
                        Statement.RETURN_GENERATED_KEYS)) {
                    insert.setString(1, guildName); insert.setString(2, botname); insert.setString(3, now); insert.setInt(4, cfg.guildStartMaxMembers);
                    try {
                        insert.executeUpdate();
                    } catch (SQLException error) {
                        if (error.getErrorCode() != 1062) throw error;
                        db.rollback();
                        return 1;
                    }
                    try (ResultSet key = insert.getGeneratedKeys()) {
                        if (key.next()) newId = key.getInt(1);
                    }
                }
                if (newId <= 0) throw new SQLException("Guild insert returned no ID");
                try (PreparedStatement member = db.prepareStatement(
                        "INSERT INTO bout_guild_members (guild_id, name, points) VALUES (?, ?, 0)")) {
                    member.setInt(1, newId); member.setString(2, botname); member.executeUpdate();
                }
                db.commit();
                committed = true;
            } catch (SQLException error) {
                db.rollback();
                throw error;
            }
        } catch (SQLException error) {
            debug("Guild creation persistence failed: " + error.getMessage());
            if (!committed) return 5;
        }
        this.gigas = nextGigas;
        this.nativeGuildId = newId;
        return 0;
    }
    public synchronized int applyNativeGuild(String guildName) {
        ensureSocialTables();
        int[] st = readGuildMembership();
        if (st[1] != 0) return 2;
        int gid = 0, cnt = 0, maxM = 10;
        try (ResultSet rs = sql.doqueryPrepared(
                "SELECT g.id, g.max_members, (SELECT COUNT(*) FROM bout_guild_members gm WHERE gm.guild_id=g.id) FROM bout_guilds g WHERE LOWER(g.name)=LOWER(?) LIMIT 1",
                guildName)) {
            if (rs == null || !rs.next()) return 1;
            gid = rs.getInt(1); maxM = rs.getInt(2); cnt = rs.getInt(3);
        } catch (Exception e) { return 1; }
        if (cnt >= maxM) return 3;
        if (sql.doupdatePreparedCount("REPLACE INTO bout_guild_requests (guild_id, name, level) VALUES (?, ?, ?)",
                Integer.valueOf(gid), this.botname, Integer.valueOf(this.level)) < 0) {
            return 4;
        }
        return 0;
    }
    public synchronized boolean cancelNativeGuildApplication() {
        ensureSocialTables();
        return sql.doupdatePreparedCount("DELETE FROM bout_guild_requests WHERE name=?", this.botname) > 0;
    }
    public synchronized int handleNativeGuildRequestDecision(String applicant, boolean accept) {
        ensureSocialTables();
        int[] st = readGuildMembership();
        if (st[1] != 2 || st[2] != 1) return 1;
        int gid = st[0];
        if (accept) {
            int cnt = 0, maxM = 10;
            try (ResultSet rs = sql.doqueryPrepared(
                    "SELECT max_members, (SELECT COUNT(*) FROM bout_guild_members WHERE guild_id=?) FROM bout_guilds WHERE id=? LIMIT 1",
                    Integer.valueOf(gid), Integer.valueOf(gid))) {
                if (rs != null && rs.next()) { maxM = rs.getInt(1); cnt = rs.getInt(2); }
            } catch (Exception e) { return 2; }
            if (cnt >= maxM) return 3;
            try (ResultSet rs = sql.doqueryPrepared("SELECT 1 FROM bout_guild_members WHERE LOWER(name)=LOWER(?) LIMIT 1", applicant)) {
                if (rs != null && rs.next()) return 4;
            } catch (Exception e) {}
            if (sql.doupdatePreparedCount("INSERT INTO bout_guild_members (guild_id, name, points) VALUES (?, ?, 0)",
                    Integer.valueOf(gid), applicant) < 0) {
                return 2;
            }
        }
        if (accept) {
            sql.doupdatePrepared("DELETE FROM bout_guild_requests WHERE LOWER(name)=LOWER(?)", applicant);
        } else {
            sql.doupdatePrepared("DELETE FROM bout_guild_requests WHERE LOWER(name)=LOWER(?) AND guild_id=?", applicant, Integer.valueOf(gid));
        }
        return 0;
    }
    public synchronized int addNativeGuildMemberDirect(String targetName) {
        ensureSocialTables();
        int[] st = readGuildMembership();
        if (st[1] != 2 || st[2] != 1) return 1;
        int gid = st[0];
        int cnt = 0, maxM = 10;
        try (ResultSet rs = sql.doqueryPrepared(
                "SELECT max_members, (SELECT COUNT(*) FROM bout_guild_members WHERE guild_id=?) FROM bout_guilds WHERE id=? LIMIT 1",
                Integer.valueOf(gid), Integer.valueOf(gid))) {
            if (rs != null && rs.next()) { maxM = rs.getInt(1); cnt = rs.getInt(2); }
        } catch (Exception e) { return 2; }
        if (cnt >= maxM) return 3;
        if (sql.doupdatePreparedCount("INSERT INTO bout_guild_members (guild_id, name, points) VALUES (?, ?, 0)",
                Integer.valueOf(gid), targetName) < 0) {
            return 4;
        }
        sql.doupdatePrepared("DELETE FROM bout_guild_requests WHERE LOWER(name)=LOWER(?)", targetName);
        return 0;
    }
    public synchronized int kickNativeGuildMember(String targetName) {
        ensureSocialTables();
        int[] st = readGuildMembership();
        if (st[1] != 2 || st[2] != 1 || this.botname.equalsIgnoreCase(targetName)) return 1;
        return sql.doupdatePreparedCount("DELETE FROM bout_guild_members WHERE guild_id=? AND LOWER(name)=LOWER(?)",
                Integer.valueOf(st[0]), targetName) > 0 ? 0 : 2;
    }
    public synchronized int expandNativeGuild(int quotedCost) {
        ensureSocialTables();
        int[] st = readGuildMembership();
        if (st[1] != 2 || st[2] != 1) return 1;
        int nextGigas = gigas;
        boolean committed = false;
        try (Connection db = sql.openNativeCommerceConnection()) {
            db.setAutoCommit(false);
            try {
                int curMax;
                int itemBonus;
                try (PreparedStatement query = db.prepareStatement(
                        "SELECT max_members, item_bonus_members FROM bout_guilds WHERE id=? AND master=? FOR UPDATE")) {
                    query.setInt(1, st[0]); query.setString(2, botname);
                    try (ResultSet row = query.executeQuery()) {
                        if (!row.next()) return 1;
                        curMax = row.getInt(1);
                        itemBonus = Math.max(0, row.getInt(2));
                    }
                }
                ChannelServer.NativeServerConfig cfg = ChannelServer.NativeServerConfig.load();
                int baseMax = Math.max(cfg.guildStartMaxMembers, curMax - itemBonus);
                if (baseMax >= cfg.guildMaxMembersCap) return 2;
                int tierStep = Math.max(0, (baseMax - cfg.guildStartMaxMembers) / 10);
                long rawCost = (long) cfg.guildExpandBaseCost << Math.min(tierStep, 20);
                int cost = (int) Math.min(Integer.MAX_VALUE, rawCost);
                if (quotedCost != 0 && quotedCost != cost) return 4;
                if (gigas < cost) return 3;
                nextGigas = gigas - cost;
                writeNativeCommerceWallet(db, false, gigas, nextGigas);
                int nextMax = Math.min(cfg.guildMaxMembersCap, baseMax + 10) + itemBonus;
                try (PreparedStatement update = db.prepareStatement("UPDATE bout_guilds SET max_members=? WHERE id=?")) {
                    update.setInt(1, nextMax); update.setInt(2, st[0]);
                    if (update.executeUpdate() != 1) throw new SQLException("Guild capacity changed");
                }
                db.commit();
                committed = true;
            } catch (SQLException error) {
                db.rollback();
                throw error;
            }
        } catch (SQLException error) {
            debug("Guild expansion persistence failed: " + error.getMessage());
            if (!committed) return 4;
        }
        this.gigas = nextGigas;
        return 0;
    }
    public synchronized int purchaseNativeExpandGuildItem(int itemId, int price, boolean useCoins) {
        ensureSocialTables();
        int[] st = readGuildMembership();
        if (st[1] != 2 || st[2] != 1) return 0x7D;
        int previous = useCoins ? coins : gigas;
        if (price <= 0) return 0x42;
        if (previous < price) return 0x41;
        int nextBalance = previous - price;
        boolean committed = false;
        try (Connection db = sql.openNativeCommerceConnection()) {
            db.setAutoCommit(false);
            try {
                int curMax;
                int itemBonus;
                try (PreparedStatement query = db.prepareStatement(
                        "SELECT max_members, item_bonus_members FROM bout_guilds WHERE id=? AND master=? FOR UPDATE")) {
                    query.setInt(1, st[0]); query.setString(2, botname);
                    try (ResultSet row = query.executeQuery()) {
                        if (!row.next()) return 0x7D;
                        curMax = row.getInt(1);
                        itemBonus = Math.max(0, row.getInt(2));
                    }
                }
                if (itemBonus >= 20) return 0x31;
                int gain = Math.min(5, 20 - itemBonus);
                int nextMax = curMax + gain;
                int nextBonus = itemBonus + gain;
                writeNativeCommerceWallet(db, useCoins, previous, nextBalance);
                try (PreparedStatement update = db.prepareStatement(
                        "UPDATE bout_guilds SET max_members=?, item_bonus_members=? WHERE id=?")) {
                    update.setInt(1, nextMax); update.setInt(2, nextBonus); update.setInt(3, st[0]);
                    if (update.executeUpdate() != 1) throw new SQLException("Guild capacity changed");
                }
                db.commit();
                committed = true;
            } catch (SQLException error) {
                db.rollback();
                throw error;
            }
        } catch (SQLException error) {
            debug("Expand-Guild item persistence failed: " + error.getMessage());
            if (!committed) return 0x42;
        }
        if (useCoins) this.coins = nextBalance;
        else this.gigas = nextBalance;
        return 0;
    }
    public synchronized int withdrawNativeGuild() {
        ensureSocialTables();
        int[] st = readGuildMembership();
        if (st[1] != 2) return 1;
        int gid = st[0];
        if (st[2] == 1) {
            int remaining = 0;
            try (ResultSet rs = sql.doqueryPrepared("SELECT COUNT(*) FROM bout_guild_members WHERE guild_id=? AND LOWER(name)<>LOWER(?)", Integer.valueOf(gid), this.botname)) {
                if (rs != null && rs.next()) remaining = rs.getInt(1);
            } catch (Exception e) {}
            if (remaining > 0) return 2;
            sql.doupdatePrepared("DELETE FROM bout_guild_requests WHERE guild_id=?", Integer.valueOf(gid));
            sql.doupdatePrepared("DELETE FROM bout_guild_members WHERE guild_id=?", Integer.valueOf(gid));
            sql.doupdatePrepared("DELETE FROM bout_guilds WHERE id=?", Integer.valueOf(gid));
        } else {
            sql.doupdatePrepared("DELETE FROM bout_guild_members WHERE guild_id=? AND LOWER(name)=LOWER(?)", Integer.valueOf(gid), this.botname);
        }
        this.nativeGuildId = 0;
        return 0;
    }
    public static byte[] nativeChatPacketBytes(int color, String msg) {
        try {
            byte[] m = msg == null ? new byte[0] : msg.getBytes("ISO8859-1");
            byte[] body = new byte[6 + m.length + 1];
            body[4] = (byte) (color & 0xFF);
            body[5] = (byte) ((color >> 8) & 0xFF);
            if (m.length > 0) System.arraycopy(m, 0, body, 6, m.length);
            return nativePacketBytes(0x271A, body);
        } catch (Exception e) { return nativePacketBytes(0x271A, new byte[7]); }
    }
    public synchronized String getGuildName() {
        ensureSocialTables();
        try (ResultSet rs = sql.doqueryPrepared(
                "SELECT g.name FROM bout_guild_members gm JOIN bout_guilds g ON g.id=gm.guild_id WHERE gm.name=? LIMIT 1",
                this.botname)) {
            if (rs != null && rs.next()) {
                String n = rs.getString(1);
                return n == null ? "" : n.trim();
            }
        } catch (Exception e) {}
        return "";
    }
    public synchronized String getNativeGuildNotice() {
        ensureSocialTables();
        try (ResultSet rs = sql.doqueryPrepared(
                "SELECT g.notice FROM bout_guild_members gm JOIN bout_guilds g ON g.id=gm.guild_id WHERE gm.name=? LIMIT 1",
                this.botname)) {
            if (rs != null && rs.next()) {
                String n = rs.getString(1);
                return n == null ? "" : n.trim();
            }
        } catch (Exception e) {}
        return "";
    }
    public synchronized int setNativeGuildNotice(String notice) {
        ensureSocialTables();
        int[] st = readGuildMembership();
        if (st[1] != 2 || st[2] != 1) return 1;
        String cleaned = notice == null ? "" : notice.substring(0, Math.min(100, notice.length()));
        return sql.doupdatePreparedCount("UPDATE bout_guilds SET notice=? WHERE id=?", cleaned, Integer.valueOf(st[0])) >= 0 ? 0 : 2;
    }

    public synchronized boolean hasEquippedCoinItem() {
        if (this.equipitemscoin[0] != 0 || this.equipitemscoin[1] != 0) return true;
        java.util.List<Integer> equippedIds = new java.util.ArrayList<>();
        for (int id : this.equipitemspart) if (id != 0) equippedIds.add(id);
        for (int id : this.equipitemsgear) if (id != 0) equippedIds.add(id);
        for (int id : this.equipitemspack) if (id != 0) equippedIds.add(id);
        if (equippedIds.isEmpty()) return false;
        StringBuilder placeholders = new StringBuilder();
        for (int i = 0; i < equippedIds.size(); i++) {
            if (i > 0) placeholders.append(',');
            placeholders.append('?');
        }
        try (ResultSet rs = sql.doqueryPrepared(
                "SELECT 1 FROM bout_items WHERE id IN (" + placeholders + ") AND coins > 0 LIMIT 1",
                equippedIds.toArray())) {
            return rs != null && rs.next();
        } catch (Exception e) {
            return false;
        }
    }

    public synchronized void cleanupNativeBotData(String targetName) {
        if (targetName == null || targetName.isEmpty()) return;
        ensureSocialTables();
        String[] singleNameTables = {
            "DELETE FROM bout_guild_requests WHERE LOWER(name)=LOWER(?)",
            "DELETE FROM bout_inventory WHERE LOWER(name)=LOWER(?)",
            "DELETE FROM bout_itemdur WHERE LOWER(name)=LOWER(?)",
            "DELETE FROM bout_stash WHERE LOWER(name)=LOWER(?)",
            "DELETE FROM bout_packdays WHERE LOWER(name)=LOWER(?)",
        };
        for (String sqlStmt : singleNameTables) {
            sql.doupdatePrepared(sqlStmt, targetName);
        }
        String[] pairTables = {
            "DELETE FROM bout_friends WHERE LOWER(owner)=LOWER(?) OR LOWER(friend)=LOWER(?)",
            "DELETE FROM bout_blocks WHERE LOWER(owner)=LOWER(?) OR LOWER(blocked)=LOWER(?)",
            "DELETE FROM bout_memos WHERE LOWER(sender)=LOWER(?) OR LOWER(recipient)=LOWER(?)",
            "DELETE FROM bout_gifts WHERE LOWER(sender)=LOWER(?) OR LOWER(recipient)=LOWER(?)",
        };
        for (String sqlStmt : pairTables) {
            sql.doupdatePrepared(sqlStmt, targetName, targetName);
        }
    }

    // --- Batch 5: Server-persisted Native Block List (0x2b6b/0x2b6c -> 0x2f4f/0x2f50/0x2f51) ---
    public synchronized java.util.List<String> getNativeBlockList() {
        ensureSocialTables();
        java.util.ArrayList<String> out = new java.util.ArrayList<String>();
        try (ResultSet rs = sql.doqueryPrepared(
                "SELECT blocked FROM bout_blocks WHERE LOWER(owner)=LOWER(?) ORDER BY blocked ASC LIMIT 20",
                this.botname)) {
            while (rs != null && rs.next() && out.size() < 20) {
                String n = rs.getString(1);
                if (n != null && !n.trim().isEmpty()) out.add(n.trim());
            }
        } catch (Exception e) {}
        return out;
    }
    public synchronized boolean hasNativeBlock(String senderName) {
        if (senderName == null || senderName.trim().isEmpty()) return false;
        ensureSocialTables();
        try (ResultSet rs = sql.doqueryPrepared(
                "SELECT 1 FROM bout_blocks WHERE LOWER(owner)=LOWER(?) AND LOWER(blocked)=LOWER(?) LIMIT 1",
                this.botname, senderName.trim())) {
            return rs != null && rs.next();
        } catch (Exception e) { return false; }
    }
    public synchronized boolean isBlockedByOwner(String ownerName) {
        if (ownerName == null || ownerName.trim().isEmpty()) return false;
        ensureSocialTables();
        try (ResultSet rs = sql.doqueryPrepared(
                "SELECT 1 FROM bout_blocks WHERE LOWER(owner)=LOWER(?) AND LOWER(blocked)=LOWER(?) LIMIT 1",
                ownerName.trim(), this.botname)) {
            return rs != null && rs.next();
        } catch (Exception e) { return false; }
    }
    public synchronized byte[] nativeBlockListPacket() {
        java.util.List<String> list = getNativeBlockList();
        byte[] body = new byte[306];
        body[0] = 1;
        putLE(body, 4, list.size(), 2);
        for (int i = 0; i < list.size() && i < 20; i++) {
            putNativeCString(body, 6 + i * 15, 15, list.get(i));
        }
        return nativePacketBytes(0x2F4F, body);
    }
    public synchronized Object[] addNativeBlock(String target) {
        ensureSocialTables();
        String cleaned = target == null ? "" : target.trim();
        if (cleaned.isEmpty() || cleaned.equalsIgnoreCase(this.botname)) {
            return new Object[]{Integer.valueOf(0xBD), ""};
        }
        String canonical = null;
        try (ResultSet rs = sql.doqueryPrepared(
                "SELECT name FROM bout_characters WHERE LOWER(name)=LOWER(?) LIMIT 1", cleaned)) {
            if (rs != null && rs.next()) canonical = rs.getString(1);
        } catch (Exception e) {}
        if (canonical == null) return new Object[]{Integer.valueOf(0xBD), ""};
        if (hasNativeBlock(canonical)) return new Object[]{Integer.valueOf(0xBE), canonical};
        int count = 0;
        try (ResultSet rs = sql.doqueryPrepared(
                "SELECT COUNT(*) FROM bout_blocks WHERE LOWER(owner)=LOWER(?)", this.botname)) {
            if (rs != null && rs.next()) count = rs.getInt(1);
        } catch (Exception e) {}
        if (count >= 20) return new Object[]{Integer.valueOf(0xBF), ""};
        if (sql.doupdatePreparedCount("INSERT IGNORE INTO bout_blocks (owner, blocked) VALUES (?, ?)", this.botname, canonical) < 0) {
            return new Object[]{Integer.valueOf(0xBD), ""};
        }
        return new Object[]{Integer.valueOf(0), canonical};
    }
    public synchronized boolean removeNativeBlock(String target) {
        ensureSocialTables();
        String cleaned = target == null ? "" : target.trim();
        if (cleaned.isEmpty()) return false;
        return sql.doupdatePreparedCount(
                "DELETE FROM bout_blocks WHERE LOWER(owner)=LOWER(?) AND LOWER(blocked)=LOWER(?)",
                this.botname, cleaned) > 0;
    }

    // --- H5/H6/H7 Native Memo, Gift, and Ranking SQL Helpers ---
    public synchronized int countUnreadNativeMemos() {
        ensureSocialTables();
        try (ResultSet rs = sql.doqueryPrepared("SELECT COUNT(*) FROM bout_memos WHERE LOWER(recipient)=LOWER(?) AND is_read=0", this.botname)) {
            if (rs != null && rs.next()) return rs.getInt(1);
        } catch (Exception e) {}
        return 0;
    }
    public synchronized byte[] nativeUnreadMemoCountPacket() {
        byte[] body = new byte[6];
        body[0] = 1;
        putLE(body, 2, countUnreadNativeMemos(), 4);
        return nativePacketBytes(0x2F14, body);
    }
    public synchronized byte[] nativeMemoListPacket() {
        ensureSocialTables();
        java.util.ArrayList<Object[]> rows = new java.util.ArrayList<Object[]>();
        try (ResultSet rs = sql.doqueryPrepared("SELECT id, sender, created_at FROM bout_memos WHERE LOWER(recipient)=LOWER(?) ORDER BY id DESC LIMIT 20", this.botname)) {
            if (rs == null) return nativePacketBytes(0x2F10, new byte[]{0, 1});
            while (rs.next() && rows.size() < 20) rows.add(new Object[]{ Integer.valueOf(rs.getInt(1)), rs.getString(2), rs.getString(3) });
        } catch (Exception e) { return nativePacketBytes(0x2F10, new byte[]{0, 1}); }
        byte[] body = new byte[4 + rows.size() * 36];
        body[0] = 1;
        putLE(body, 2, rows.size(), 2);
        for (int i = 0; i < rows.size(); i++) {
            Object[] r = rows.get(i);
            int off = 4 + i * 36;
            putLE(body, off, ((Integer) r[0]).intValue(), 4);
            putNativeCString(body, off + 4, 15, (String) r[1]);
            putNativeCString(body, off + 19, 17, (String) r[2]);
        }
        return nativePacketBytes(0x2F10, body);
    }
    public synchronized int sendNativeMemo(String recipient, String message) {
        ensureSocialTables();
        if (recipient == null || recipient.isEmpty() || recipient.equalsIgnoreCase(this.botname)) return 1;
        String cleaned = message == null ? "" : message.trim();
        if (cleaned.isEmpty()) return 2;
        if (cleaned.length() > 100) cleaned = cleaned.substring(0, 100);
        String canonical = null;
        try (ResultSet rs = sql.doqueryPrepared("SELECT name FROM bout_characters WHERE LOWER(name)=LOWER(?) LIMIT 1", recipient)) {
            if (rs != null && rs.next()) canonical = rs.getString(1);
        } catch (Exception e) {}
        if (canonical == null) return 3;
        if (isBlockedByOwner(canonical)) return 6;
        int count = 0;
        try (ResultSet rs = sql.doqueryPrepared("SELECT COUNT(*) FROM bout_memos WHERE LOWER(recipient)=LOWER(?)", canonical)) {
            if (rs != null && rs.next()) count = rs.getInt(1);
        } catch (Exception e) {}
        if (count >= 20) return 4;
        String now = new java.text.SimpleDateFormat("yyyy-MM-dd HH:mm").format(new java.util.Date());
        return sql.doupdatePreparedCount("INSERT INTO bout_memos (sender, recipient, message, created_at, is_read) VALUES (?, ?, ?, ?, 0)",
                this.botname, canonical, cleaned, now) >= 0 ? 0 : 5;
    }
    public synchronized byte[] nativeReceiveMemoPacket(int memoId) {
        ensureSocialTables();
        String sender;
        String msg;
        try (ResultSet rs = sql.doqueryPrepared("SELECT sender, message FROM bout_memos WHERE id=? AND LOWER(recipient)=LOWER(?) LIMIT 1", Integer.valueOf(memoId), this.botname)) {
            if (rs == null || !rs.next()) return nativePacketBytes(0x2F12, new byte[]{0, 1});
            sender = rs.getString(1);
            msg = rs.getString(2);
        } catch (Exception e) { return nativePacketBytes(0x2F12, new byte[]{0, 1}); }
        sql.doupdatePrepared("UPDATE bout_memos SET is_read=1 WHERE id=? AND LOWER(recipient)=LOWER(?)", Integer.valueOf(memoId), this.botname);
        byte[] body = new byte[118];
        body[0] = 1;
        putNativeCString(body, 2, 15, sender);
        putNativeCString(body, 17, 101, msg);
        return nativePacketBytes(0x2F12, body);
    }
    public synchronized byte[] nativeDeleteMemoPacket(int memoId) {
        ensureSocialTables();
        if (sql.doupdatePreparedCount("DELETE FROM bout_memos WHERE id=? AND LOWER(recipient)=LOWER(?)", Integer.valueOf(memoId), this.botname) <= 0) {
            return nativePacketBytes(0x2F13, new byte[]{0, 1});
        }
        byte[] body = new byte[6];
        body[0] = 1;
        putLE(body, 2, memoId, 4);
        return nativePacketBytes(0x2F13, body);
    }
    public synchronized byte[] nativeGiftBalancePacket(int cmd) {
        loadNativeItemDurs();
        byte[] body = new byte[113];
        body[0] = 1;
        putLE(body, 2, this.gigas, 4);
        putLE(body, 6, this.botstract, 4);
        for (int i = 0; i < 10; i++) {
            int iid = this.inventitems[i];
            int dv = iid != 0 ? getNativeInvDurVal(i) : 0;
            int df = iid != 0 ? getNativeInvDurFlag(i) : 0;
            int off = 22 + i * 9;
            putLE(body, off, iid, 4);
            putLE(body, off + 4, dv, 4);
            body[off + 8] = (byte) df;
        }
        return nativePacketBytes(cmd, body);
    }
    public synchronized byte[] nativeGiftListPacket() {
        ensureSocialTables();
        byte[] body = new byte[2 + 15 * 88];
        body[0] = 1;
        int idx = 0;
        try (ResultSet rs = sql.doqueryPrepared("SELECT sender, title, item_id, item_dur, item_flag, gigas, botstract, created_at FROM bout_gifts WHERE LOWER(recipient)=LOWER(?) ORDER BY id DESC LIMIT 15", this.botname)) {
            if (rs == null) return nativePacketBytes(0x2F15, new byte[]{0, 1});
            while (rs.next() && idx < 15) {
                int off = 2 + idx * 88;
                putNativeCString(body, off, 15, rs.getString(1));
                putNativeCString(body, off + 15, 31, rs.getString(2));
                putLE(body, off + 0x2e, rs.getInt(6), 4);
                putLE(body, off + 0x32, rs.getInt(3), 4);
                putLE(body, off + 0x36, rs.getInt(4), 4);
                body[off + 0x3a] = (byte) rs.getInt(5);
                putLE(body, off + 0x3b, rs.getInt(7), 4);
                String dt = rs.getString(8);
                if (dt != null && dt.length() >= 16) {
                    byte[] yr = dt.substring(0, 4).getBytes("ISO8859-1");
                    byte[] mo = dt.substring(5, 7).getBytes("ISO8859-1");
                    byte[] dy = dt.substring(8, 10).getBytes("ISO8859-1");
                    byte[] hr = dt.substring(11, 13).getBytes("ISO8859-1");
                    byte[] mn = dt.substring(14, 16).getBytes("ISO8859-1");
                    System.arraycopy(yr, 0, body, off + 0x4b, Math.min(4, yr.length));
                    System.arraycopy(mo, 0, body, off + 0x4f, Math.min(2, mo.length));
                    System.arraycopy(dy, 0, body, off + 0x51, Math.min(2, dy.length));
                    System.arraycopy(hr, 0, body, off + 0x53, Math.min(2, hr.length));
                    System.arraycopy(mn, 0, body, off + 0x55, Math.min(2, mn.length));
                }
                idx++;
            }
        } catch (Exception e) { return nativePacketBytes(0x2F15, new byte[]{0, 1}); }
        return nativePacketBytes(0x2F15, body);
    }
    public synchronized int sendNativeGift(int giftType, String recipient, String title, int itemSlot, int gigasAmt, int bstAmt) {
        if (giftType == 0) {
            if (itemSlot < 0 || itemSlot >= 10 || inventitems[itemSlot] == 0) return 5;
            if (!canNativeInventoryGift(inventitems[itemSlot])) return 0x42;
            return persistNativeOutgoingGift(recipient, title, 0, itemSlot, inventitems[itemSlot], 0, 0, 0, false);
        }
        if (giftType == 1) {
            if (gigasAmt <= 0 || gigas < gigasAmt) return 6;
            return persistNativeOutgoingGift(recipient, title, 1, -1, 0, gigasAmt, 0, 0, false);
        }
        if (giftType == 2) {
            if (bstAmt <= 0 || botstract < bstAmt) return 7;
            return persistNativeOutgoingGift(recipient, title, 2, -1, 0, 0, bstAmt, 0, false);
        }
        return 8;
    }

    public synchronized int sendNativeShopGift(ItemClass ic, String recipient, String title, int itemId) {
        if (ic == null || itemId <= 0) return 8;
        if (!canNativeShopGift(itemId)) return 0x42;
        int gigasPrice = ic.getBuy(itemId);
        boolean useCoins = gigasPrice <= 0;
        int price = useCoins ? ic.getBuyCoins(itemId) : gigasPrice;
        if (price <= 0) return 0x42;
        if ((useCoins ? coins : gigas) < price) return 0x41;
        return persistNativeOutgoingGift(recipient, title, 0, -1, itemId, 0, 0, price, useCoins);
    }

    private String lockNativeGiftRecipient(Connection db, String recipient) throws SQLException {
        try (PreparedStatement target = db.prepareStatement("SELECT name FROM bout_characters WHERE name=? LIMIT 1 FOR UPDATE")) {
            target.setString(1, recipient);
            try (ResultSet row = target.executeQuery()) {
                return row.next() ? row.getString(1) : null;
            }
        }
    }

    private int persistNativeOutgoingGift(String recipient, String title, int giftType, int itemSlot, int itemId,
            int sentGigas, int sentBotstract, int price, boolean useCoins) {
        if (recipient == null || recipient.isEmpty() || recipient.equalsIgnoreCase(botname)) return 1;
        String cleanTitle = title == null ? "" : title.trim();
        if (cleanTitle.isEmpty()) return 2;
        if (cleanTitle.length() > 29) cleanTitle = cleanTitle.substring(0, 29);
        ensureSocialTables();
        if (itemSlot >= 0) loadNativeItemDurs();
        int itemDur = itemSlot >= 0 ? nativeInvDurVal[itemSlot] : nativeDefaultDurVal(itemId);
        int itemFlag = itemSlot >= 0 ? nativeInvDurFlag[itemSlot] : nativeDefaultDurFlag(itemId, false);
        int nextGigas = gigas - sentGigas - (useCoins ? 0 : price);
        int nextCoins = useCoins ? coins - price : coins;
        int nextBotstract = botstract - sentBotstract;
        boolean committed = false;
        try (Connection db = sql.openNativeCommerceConnection()) {
            db.setAutoCommit(false);
            try {
                String canonical = lockNativeGiftRecipient(db, recipient);
                if (canonical == null) return 3;
                try (PreparedStatement blockCheck = db.prepareStatement(
                        "SELECT 1 FROM bout_blocks WHERE LOWER(owner)=LOWER(?) AND LOWER(blocked)=LOWER(?) LIMIT 1")) {
                    blockCheck.setString(1, canonical); blockCheck.setString(2, botname);
                    try (ResultSet br = blockCheck.executeQuery()) {
                        if (br.next()) return 10;
                    }
                }
                try (PreparedStatement count = db.prepareStatement("SELECT COUNT(*) FROM bout_gifts WHERE recipient=?")) {
                    count.setString(1, canonical);
                    try (ResultSet row = count.executeQuery()) {
                        if (row.next() && row.getInt(1) >= 15) return 4;
                    }
                }
                writeNativeCommerceWallet(db, false, gigas, nextGigas);
                writeNativeCommerceWallet(db, true, coins, nextCoins);
                writeNativeCommerceCounter(db, "UPDATE bout_characters SET botstract=? WHERE name=? AND botstract=?",
                        botname, botstract, nextBotstract);
                if (itemSlot >= 0) {
                    writeNativeCommerceSlot(db, itemSlot, itemId, 0);
                    writeNativeCommerceDuration(db, "inv" + itemSlot, 0, 0, 0, 0L);
                }
                try (PreparedStatement insert = db.prepareStatement("INSERT INTO bout_gifts (sender, recipient, gift_type, title, "
                        + "item_id, item_dur, item_flag, gigas, botstract, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")) {
                    insert.setString(1, botname); insert.setString(2, canonical); insert.setInt(3, giftType); insert.setString(4, cleanTitle);
                    insert.setInt(5, itemId); insert.setInt(6, itemDur); insert.setInt(7, itemFlag);
                    insert.setInt(8, sentGigas); insert.setInt(9, sentBotstract);
                    insert.setString(10, new java.text.SimpleDateFormat("yyyy-MM-dd HH:mm").format(new java.util.Date()));
                    insert.executeUpdate();
                }
                db.commit();
                committed = true;
            } catch (SQLException error) {
                db.rollback();
                throw error;
            }
        } catch (SQLException error) {
            debug("Gift send persistence failed: " + error.getMessage());
            if (!committed) return 9;
        }
        gigas = nextGigas;
        coins = nextCoins;
        botstract = nextBotstract;
        if (itemSlot >= 0) {
            inventitems[itemSlot] = 0;
            nativeInvDurVal[itemSlot] = 0;
            nativeInvDurFlag[itemSlot] = 0;
            nativeInvExpiresAt[itemSlot] = 0L;
        }
        return 0;
    }
    public synchronized int claimNativeGift(int listIndex) {
        ensureSocialTables();
        loadNativeItemDurs();
        if (listIndex < 0 || listIndex >= 15) return 1;
        int free = -1, itemId = 0, itemDur = 0, itemFlag = 0;
        long claimedExp = 0L;
        int nextGigas = gigas, nextBotstract = botstract;
        boolean committed = false;
        try (Connection db = sql.openNativeCommerceConnection()) {
            db.setAutoCommit(false);
            try {
                String canonical = lockNativeGiftRecipient(db, botname);
                if (canonical == null) return 2;
                int rowId, gig, bst;
                try (PreparedStatement select = db.prepareStatement("SELECT id,item_id,item_dur,item_flag,gigas,botstract "
                        + "FROM bout_gifts WHERE recipient=? ORDER BY id DESC LIMIT 1 OFFSET ? FOR UPDATE")) {
                    select.setString(1, canonical); select.setInt(2, listIndex);
                    try (ResultSet row = select.executeQuery()) {
                        if (!row.next()) return 2;
                        rowId = row.getInt(1);
                        itemId = row.getInt(2); itemDur = row.getInt(3); itemFlag = row.getInt(4);
                        gig = row.getInt(5); bst = row.getInt(6);
                    }
                }
                if (itemId == 0 && gig == 0 && bst == 0) return 3;
                if (itemId > 0) {
                    for (int k = 0; k < 10 && free < 0; k++) if (inventitems[k] == 0) free = k;
                    if (free < 0) return 0x61;
                    writeNativeCommerceSlot(db, free, 0, itemId);
                    claimedExp = nativeDurationExpiresAt(itemDur, itemFlag, 0L);
                    writeNativeCommerceDuration(db, "inv" + free, itemId, itemDur, itemFlag, claimedExp);
                }
                if (gig > 0 || bst > 0) {
                    nextGigas = (int)Math.min(Integer.MAX_VALUE, (long)gigas + gig);
                    nextBotstract = (int)Math.min(Integer.MAX_VALUE, (long)botstract + bst);
                    writeNativeCommerceWallet(db, false, gigas, nextGigas);
                    writeNativeCommerceCounter(db, "UPDATE bout_characters SET botstract=? WHERE name=? AND botstract=?",
                            botname, botstract, nextBotstract);
                }
                try (PreparedStatement update = db.prepareStatement(
                        "UPDATE bout_gifts SET item_id=0,item_dur=0,item_flag=0,gigas=0,botstract=0 WHERE id=?")) {
                    update.setInt(1, rowId);
                    if (update.executeUpdate() != 1) throw new SQLException("Gift row changed");
                }
                db.commit();
                committed = true;
            } catch (SQLException error) {
                db.rollback();
                throw error;
            }
        } catch (SQLException error) {
            debug("Gift claim persistence failed: " + error.getMessage());
            if (!committed) return 4;
        }
        gigas = nextGigas;
        botstract = nextBotstract;
        if (free >= 0) {
            inventitems[free] = itemId;
            nativeInvDurVal[free] = itemFlag == 0 ? 0 : itemDur;
            nativeInvDurFlag[free] = itemFlag;
            nativeInvExpiresAt[free] = itemFlag == 0 ? 0L : claimedExp;
        }
        return 0;
    }
    public synchronized int deleteNativeGift(int listIndex) {
        ensureSocialTables();
        if (listIndex < 0 || listIndex >= 15) return 1;
        int rowId;
        try (ResultSet rs = sql.doqueryPrepared("SELECT id FROM bout_gifts WHERE LOWER(recipient)=LOWER(?) ORDER BY id DESC LIMIT 1 OFFSET ?", this.botname, Integer.valueOf(listIndex))) {
            if (rs == null || !rs.next()) return 2;
            rowId = rs.getInt(1);
        } catch (Exception e) { return 3; }
        return sql.doupdatePreparedCount("DELETE FROM bout_gifts WHERE id=?", Integer.valueOf(rowId)) >= 0 ? 0 : 3;
    }
    public synchronized byte[] nativeRankListPacket(int tab, String query) {
        ensureSocialTables();
        String q = query == null ? "" : query.trim().toLowerCase();
        boolean hasFilter = !q.isEmpty();
        java.util.ArrayList<byte[]> rows = new java.util.ArrayList<byte[]>();
        try {
            if (tab == 1) {
                String qStr = hasFilter
                    ? "SELECT g.name, g.master, g.points, (SELECT COUNT(*) FROM bout_guild_members gm WHERE gm.guild_id=g.id) AS cnt, g.max_members FROM bout_guilds g WHERE LOWER(g.name) LIKE ? ORDER BY g.points DESC, cnt DESC, g.name ASC LIMIT 100"
                    : "SELECT g.name, g.master, g.points, (SELECT COUNT(*) FROM bout_guild_members gm WHERE gm.guild_id=g.id) AS cnt, g.max_members FROM bout_guilds g ORDER BY g.points DESC, cnt DESC, g.name ASC LIMIT 100";
                try (ResultSet rs = hasFilter ? sql.doqueryPrepared(qStr, "%" + q + "%") : sql.doqueryPrepared(qStr)) {
                    int idx = 1;
                    while (rs != null && rs.next() && rows.size() < 100) {
                        byte[] rec = new byte[46];
                        putLE(rec, 0, idx++, 2);
                        rec[2] = 0;
                        putLE(rec, 3, rs.getInt(4), 2);
                        putLE(rec, 5, rs.getInt(3), 4);
                        putLE(rec, 9, rs.getInt(5), 4);
                        putNativeCString(rec, 13, 15, rs.getString(1));
                        putNativeCString(rec, 28, 18, rs.getString(2));
                        rows.add(rec);
                    }
                }
            } else {
                String qStr = hasFilter
                    ? "SELECT c.name, c.bot, c.level, c.exp, COALESCE((SELECT g.name FROM bout_guild_members gm JOIN bout_guilds g ON g.id=gm.guild_id WHERE gm.name=c.name LIMIT 1), '') FROM bout_characters c WHERE LOWER(c.name) LIKE ? ORDER BY c.level DESC, c.exp DESC, c.name ASC LIMIT 100"
                    : "SELECT c.name, c.bot, c.level, c.exp, COALESCE((SELECT g.name FROM bout_guild_members gm JOIN bout_guilds g ON g.id=gm.guild_id WHERE gm.name=c.name LIMIT 1), '') FROM bout_characters c ORDER BY c.level DESC, c.exp DESC, c.name ASC LIMIT 100";
                try (ResultSet rs = hasFilter ? sql.doqueryPrepared(qStr, "%" + q + "%") : sql.doqueryPrepared(qStr)) {
                    int idx = 1;
                    while (rs != null && rs.next() && rows.size() < 100) {
                        byte[] rec = new byte[46];
                        putLE(rec, 0, idx++, 2);
                        rec[2] = (byte) rs.getInt(2);
                        putLE(rec, 3, rs.getInt(3), 2);
                        putLE(rec, 5, rs.getInt(4), 4);
                        putLE(rec, 9, 0, 4);
                        putNativeCString(rec, 13, 15, rs.getString(1));
                        putNativeCString(rec, 28, 18, rs.getString(5));
                        rows.add(rec);
                    }
                }
            }
        } catch (Exception e) {}
        byte[] body = new byte[4 + rows.size() * 46];
        body[0] = 1;
        body[1] = (byte) (tab & 0xff);
        putLE(body, 2, rows.size(), 2);
        for (int i = 0; i < rows.size(); i++) System.arraycopy(rows.get(i), 0, body, 4 + i * 46, 46);
        return nativePacketBytes(0x2F59, body);
    }

    public byte[] applyDebugAdjust(int op, int val)
    {
        if (op == 1 || op == 2) {
            ChannelServer.NativeServerConfig cfg = ChannelServer.NativeServerConfig.load();
            int cap = Math.max(1, Math.min(MAX_LEVEL, cfg.levelCap));
            int nextLv = op == 1 ? (this.level + val) : val;
            if (nextLv < 1) nextLv = 1;
            if (nextLv > cap) nextLv = cap;
            int delta = nextLv - this.level;
            this.level = nextLv;
            this.exp = 0;
            this.hp = Math.max(100, Math.min(32000, this.hp + delta * cfg.levelUpHpGain));
            this.attmin = Math.max(10, Math.min(32000, this.attmin + delta * cfg.levelUpAttMinGain));
            this.attmax = Math.max(15, Math.min(32000, this.attmax + delta * cfg.levelUpAttMaxGain));
            this.attmintrans = Math.max(15, Math.min(32000, this.attmintrans + delta * cfg.levelUpAttMinTransGain));
            this.attmaxtrans = Math.max(20, Math.min(32000, this.attmaxtrans + delta * cfg.levelUpAttMaxTransGain));
            updateBot();
        } else if (op == 3 || op == 4) {
            long nextG = op == 3 ? ((long) this.gigas + (long) val) : (long) val;
            if (nextG < 0L) nextG = 0L;
            if (nextG > 999999999L) nextG = 999999999L;
            this.gigas = (int) nextG;
            updateBot();
        } else if (op == 5 || op == 6) {
            long nextC = op == 5 ? ((long) this.coins + (long) val) : (long) val;
            if (nextC < 0L) nextC = 0L;
            if (nextC > 999999999L) nextC = 999999999L;
            this.coins = (int) nextC;
            updateCoins();
        } else {
            return nativePacketBytes(0x2F5A, new byte[]{0, 1});
        }
        byte[] body = new byte[26];
        body[0] = 1;
        body[1] = 0;
        putLE(body, 2, this.level, 2);
        putLE(body, 4, this.exp, 4);
        putLE(body, 8, this.hp, 2);
        putLE(body, 10, this.attmin, 2);
        putLE(body, 12, this.attmax, 2);
        putLE(body, 14, this.attmintrans, 2);
        putLE(body, 16, this.attmaxtrans, 2);
        putLE(body, 18, this.gigas, 4);
        putLE(body, 22, this.coins, 4);
        return nativePacketBytes(0x2F5A, body);
    }

    public static final int MAX_LEVEL = 125;''')
        text=text.replace('!script.equals(null)', 'script != null')
        text=replace_once(text,'''    public String getpacketcinfo()
    {
        try {
        loadEquipBonus();''','''    public String getpacketcinfo()
    {
        try {
        purgeExpiredNativeDurations();
        loadEquipBonus();''')
        text=replace_once(text,'''        packet.addByte((byte)0x01);
        for (int i = 0; i<10; i++)''','''        purgeExpiredNativeDurations();
        packet.addByte((byte)0x01);
        for (int i = 0; i<10; i++)''')
        text=replace_once(text,'''        while(packet.length() != 1374) //1374
            packet += nullbyte;''','''        packet += nativeStashSheet(packet.length());
        while(packet.length() < 1374) //1374
            packet += nullbyte;''')
        text=replace_once(text,'''                packet += getbyte(this.equipitemspart[i], 4);
                packet += new String(aaa2);
            }
            packet += nullbyte;''','''                packet += getbyte(this.equipitemspart[i], 4);
                packet += getbyte(getNativeEquipDurVal(1, i), 4);
            }
            packet += (char) (this.equipitemspart[i] != 0 ? getNativeEquipDurFlag(1, i) : 0);''')
        text=replace_once(text,'''                packet += getbyte(this.equipitemsgear[i], 4);
                packet += new String(aaa2);
            }
            packet += nullbyte;''','''                packet += getbyte(this.equipitemsgear[i], 4);
                packet += getbyte(getNativeEquipDurVal(2, i + 3), 4);
            }
            packet += (char) (this.equipitemsgear[i] != 0 ? getNativeEquipDurFlag(2, i + 3) : 0);''')
        # Sheet pack slot 2 is offset 531; the next dword (535, 0xa910f6) is the days count.
        text=replace_once(text,'''                packet += getbyte(this.equipitemspack[i], 4);
                packet += new String(aaa2);
            }
            packet += nullbyte;''','''                packet += getbyte(this.equipitemspack[i], 4);
                packet += getbyte(i == 2 ? nativeRevivalPackDays() : getNativeEquipDurVal(3, i + 11), 4);
            }
            packet += (char) (this.equipitemspack[i] != 0 ? getNativeEquipDurFlag(3, i + 11) : 0);''')
        text=replace_once(text,'''                packet += getbyte(this.equipitemscoin[i], 4);
                packet += new String(aaa2);
            }
            packet += nullbyte;''','''                packet += getbyte(this.equipitemscoin[i], 4);
                packet += getbyte(getNativeEquipDurVal(4, i), 4);
            }
            packet += (char) (this.equipitemscoin[i] != 0 ? getNativeEquipDurFlag(4, i) : 0);''')
        text=replace_once(text,'''            packet.addInt(this.inventitems[i], 4, false);
            // campo de "dias/expiracao": o servidor real usa 00 00 00 00 (item permanente),
            // nao FF FF FF FF -- com FF o cliente Ohka ignora o slot.
            packet.addByte4((byte) 0x00, (byte) 0x00, (byte) 0x00, (byte) 0x00);

            packet.addByte((byte) 0x00);''','''            int invId = this.inventitems[i];
            packet.addInt(invId, 4, false);
            packet.addInt(invId != 0 ? getNativeInvDurVal(i) : 0, 4, false);
            packet.addByte((byte) (invId != 0 ? getNativeInvDurFlag(i) : 0));''')
        text=replace_once(text,'''    public void setEquip(int id, int epart, int part)
    {
        switch (epart)''','''    public void setEquip(int id, int epart, int part)
    {
        setEquipInMemory(id, epart, part);
        updateEquip();
    }

    private void setEquipInMemory(int id, int epart, int part)
    {
        switch (epart)''')
        text=replace_once(text,'''        updateEquip();
    }

    public void updateEquip()''','''    }

    public void updateEquip()''')
        text=replace_once(text,'public Packet equip(int slot, int epart)', 'public synchronized Packet equip(int slot, int epart)')
        text=replace_once(text,'int part = rs.getInt("part")-1;',
                          'int part = ItemClass.nativeEquipmentPart(aid, rs.getInt("part")) - 1;')
        text=replace_once(text,'public Packet deequip(int slot, int epart)', 'public synchronized Packet deequip(int slot, int epart)')
        text=replace_once(text,'''            if (old != -1)
            {
                if (old == 0)
                {
                    // setEquip primeiro: se lancar, o item continua no inventario
                    this.setEquip(aid, epart, part);
                    this.setInvent(0, slot);
                    packet.setPacket(this.getpacketcinfo());
                    return packet;
                }
                this.setEquip(aid, epart, part);
                this.setInvent(old, slot);
                packet.setPacket(this.getpacketcinfo());
                return packet;''','''            if (old != -1 && swapNativeInventoryEquipment(slot, epart, part))
            {
                packet.setPacket(this.getpacketcinfo());
                return packet;''')
        text=replace_once(text,'''                this.setInvent(aid, islot);
                this.setEquip(0, epart, slot);
                packet.setPacket(this.getpacketcinfo());''','''                if (!swapNativeInventoryEquipment(islot, epart, slot)) {
                    packet.addPacketHead((byte)0x00, (byte)0x60);
                    return packet;
                }
                packet.setPacket(this.getpacketcinfo());''')
    if name=='ChannelServerConnection.java':
        stash_coin_price=native_coin_prices().get(5010300,280)
        combine_targets=','.join(str(item_id) for item_id in native_combine_targets())
        text=replace_once(text,'    private static void leILoja(byte[] b, int off, int val, int n) {','''    // item.bin +41 for 5010300 (Stash) and valid +1 combinable 1xxxxxx part ids.
    private static final int NATIVE_STASH_COIN_PRICE = '''+str(stash_coin_price)+''';
    private static final int[] NATIVE_COMBINE_TARGETS = {'''+combine_targets+'''};

    /** 372F with the coin balance at payload +2 (4fb010 stores it in DAT_00a91524). */
    private byte[] nativeCoin372F() {
        byte[] b = PKT_372F.clone();
        int coins = bot != null ? bot.getCoins() : 0;
        for (int k = 0; k < 4; k++) b[6 + k] = (byte) ((coins >> (8 * k)) & 0xFF);
        return b;
    }

    public BotClass getNativeBot() { return this.bot; }
    public void sendRawBytes(byte[] raw) {
        if (raw == null || this.rawOut == null) return;
        try {
            synchronized (this.writeLock) {
                this.rawOut.write(raw);
                this.rawOut.flush();
            }
        } catch (Exception e) {}
    }
    private static byte[] makeTradeStatePayload(Lobby.NativeTradeSession tr, boolean asP1) {
        byte[] b = new byte[70];
        int[] mIds = asP1 ? tr.p1Ids : tr.p2Ids, mDurs = asP1 ? tr.p1Durs : tr.p2Durs, mFlags = asP1 ? tr.p1Flags : tr.p2Flags;
        int[] oIds = asP1 ? tr.p2Ids : tr.p1Ids, oDurs = asP1 ? tr.p2Durs : tr.p1Durs, oFlags = asP1 ? tr.p2Flags : tr.p1Flags;
        int mGig = asP1 ? tr.p1Gigas : tr.p2Gigas, mBst = asP1 ? tr.p1Botstract : tr.p2Botstract;
        int oGig = asP1 ? tr.p2Gigas : tr.p1Gigas, oBst = asP1 ? tr.p2Botstract : tr.p1Botstract;
        for (int i = 0; i < 3; i++) {
            leILoja(b, i * 9, mIds[i], 4); leILoja(b, i * 9 + 4, mDurs[i], 4); b[i * 9 + 8] = (byte) mFlags[i];
            leILoja(b, 35 + i * 9, oIds[i], 4); leILoja(b, 35 + i * 9 + 4, oDurs[i], 4); b[35 + i * 9 + 8] = (byte) oFlags[i];
        }
        leILoja(b, 27, mGig, 4); leILoja(b, 31, mBst, 4);
        leILoja(b, 62, oGig, 4); leILoja(b, 66, oBst, 4);
        return b;
    }
    private void pushNativeTradeSync(Lobby.NativeTradeSession tr) {
        if (tr == null) return;
        ChannelServerConnection c1 = lobby.getNativeConn(tr.p1);
        ChannelServerConnection c2 = lobby.getNativeConn(tr.p2);
        byte[] f1 = new byte[]{(byte)(tr.p1Complete?1:0), (byte)(tr.p1Accept?1:0), (byte)(tr.p2Complete?1:0), (byte)(tr.p2Accept?1:0)};
        byte[] f2 = new byte[]{(byte)(tr.p2Complete?1:0), (byte)(tr.p2Accept?1:0), (byte)(tr.p1Complete?1:0), (byte)(tr.p1Accept?1:0)};
        if (c1 != null) { lobby.relayRaw(c1, BotClass.nativePacketBytes(0x2735, makeTradeStatePayload(tr, true))); lobby.relayRaw(c1, BotClass.nativePacketBytes(0x2736, f1)); }
        if (c2 != null) { lobby.relayRaw(c2, BotClass.nativePacketBytes(0x2735, makeTradeStatePayload(tr, false))); lobby.relayRaw(c2, BotClass.nativePacketBytes(0x2736, f2)); }
    }

    private static void leILoja(byte[] b, int off, int val, int n) {''')
        text=replace_once(text,'''        for (int i = 0; i < 10; i++)
            leILoja(b, 7 + i*9, bot.getInvent(i), 4);   // qty/flag ficam 0''','''        bot.purgeExpiredNativeDurations();
        for (int i = 0; i < 10; i++) {
            int iid = bot.getInvent(i);
            leILoja(b, 7 + i*9, iid, 4);
            leILoja(b, 11 + i*9, iid != 0 ? bot.getNativeInvDurVal(i) : 0, 4);
            b[15 + i*9] = (byte) (iid != 0 ? bot.getNativeInvDurFlag(i) : 0);
        }''')
        if text.count('                        byte[] c402 = build402E13(slotReal, itemid, 0, 0);')!=2:raise RuntimeError('Room compatibility staging anchor changed: buy c402')
        text=text.replace('                        byte[] c402 = build402E13(slotReal, itemid, 0, 0);',
                          '                        byte[] c402 = build402E13(slotReal, itemid, bot.getNativeInvDurVal(slotReal), bot.getNativeInvDurFlag(slotReal));')
        text=replace_once(text,'''                    boolean tinha = (bot.getInvent(slotnum) == itemid);
                    Packet resposta = shop.sell(itemid, slotnum);
                    boolean vendeu = tinha && bot.getInvent(slotnum) == 0;''','''                    Packet resposta = shop.sell(itemid, slotnum);
                    boolean vendeu = resposta.getPacket().charAt(0) == 1;''')
        if text.count('                    agendaLoja(concatLoja(new byte[][]{ K0000, build402E13(eqSlot, deslocado, 0, 0) }), 500);')!=2:raise RuntimeError('Room compatibility staging anchor changed: equip c402')
        text=text.replace('                    agendaLoja(concatLoja(new byte[][]{ K0000, build402E13(eqSlot, deslocado, 0, 0) }), 500);','                    agendaLoja(concatLoja(new byte[][]{ K0000, build402E13(eqSlot, deslocado, bot.getNativeInvDurVal(eqSlot), bot.getNativeInvDurFlag(eqSlot)) }), 500);')
        text=replace_once(text,'                    if (bot.getInvent(eqSlot) == itemid)\n                    {\n                        // nada mudou:', '                    if (e42.getLen() == 2)\n                    {\n                        // nada mudou:')
        text=replace_once(text,'                    if (bot.getInvent(eqSlot) == itemid)\n                    {\n                        send(eResp);','                    if (eResp.getLen() == 2)\n                    {\n                        send(eResp);')
        if text.count('                    agendaLoja(concatLoja(new byte[][]{ K0000, build402E13(islot, caiu, 0, 0) }), 500);')!=2:raise RuntimeError('Room compatibility staging anchor changed: deequip c402')
        text=text.replace('                    agendaLoja(concatLoja(new byte[][]{ K0000, build402E13(islot, caiu, 0, 0) }), 500);','                    agendaLoja(concatLoja(new byte[][]{ K0000, build402E13(islot, caiu, bot.getNativeInvDurVal(islot), bot.getNativeInvDurFlag(islot)) }), 500);')
        if text.count('{ PKT_372F,')!=1 or text.count('K0000, PKT_372F, ')!=3:raise RuntimeError('Room compatibility staging anchor changed: PKT_372F')
        text=text.replace('{ PKT_372F,','{ nativeCoin372F(),').replace('K0000, PKT_372F, ','K0000, nativeCoin372F(), ')
        text=replace_once(text,'                case 0x512B:','''                case 0x362B:
                {
                    // 49a2c0 -> 592f80(2): 2b36, 21 bytes [client u16][slot u32 = 2][name 15].
                    if (packet.length() != 4 + 21) break;
                    if (nativeSectorWord(packet,4)!=clientNumber) break;
                    int packSlot = nativeSectorWord(packet, 4 + 2) | nativeSectorWord(packet, 4 + 4) << 16;
                    String packBody = packet.substring(4);
                    int packName = packBody.indexOf(0, 6);
                    if (packSlot != 2 || packName < 7 || packName >= 21 || !bot.getName().equals(packBody.substring(6, packName))) break;
                    int[] room=bot.getRoom();
                    if(lobby.validRoom(room))lobby.reviveNativeSector(room,bot.getName(),bot);
                    break;
                }

                case 0x782B:
                {
                    // Gateway-only acknowledged HP pack debit. The native 2b36 path stays wire-compatible.
                    if (gatewayAuth == null || packet.length() != 4 + 14 || nativeSectorWord(packet,4)!=clientNumber) break;
                    int run=nativeSectorWord(packet,10) | nativeSectorWord(packet,12) << 16;
                    int packId=nativeSectorWord(packet,14) | nativeSectorWord(packet,16) << 16;
                    int remaining=lobby.useBrowserSectorHpPack(bot.getRoom(),bot.getName(),bot,run,packId);
                    byte[] reply=new byte[8];
                    for(int i=0;i<4;i++) {
                        reply[i]=(byte)packet.charAt(6+i);
                        reply[4+i]=(byte)(remaining >> (8*i));
                    }
                    sendRawBytes(BotClass.nativePacketBytes(0x2F5C,reply));
                    break;
                }

                case 0x682B:
                case 0x692B:
                {
                    // CStash::RequestPutIn 536750 / RequestTakeOut 536a30: 27 bytes
                    // [client u16][account 23][cell u8 @25][tab u8 @26] -> 2f4d / 2f4e.
                    if (packet.length() != 4 + 27) break;
                    int stashCell = packet.charAt(4 + 25) & 0xFF;
                    int stashTab = packet.charAt(4 + 26) & 0xFF;
                    boolean putIn = cmd == 0x682B;
                    int stashCode = bot.moveNativeStashItem(putIn, stashTab, stashCell);
                    try { this.rawOut.write(bot.nativeStashReply(putIn ? 0x2F4D : 0x2F4E, stashTab, stashCode)); this.rawOut.flush(); } catch (Exception se) {}
                    break;
                }

                case 0x672B:
                {
                    // CStash::RequestBuyStash 5363c0 -> 53661f: 2b67, 29 bytes
                    // [client u16][account 23][itemId u32 = 5010300] -> 2f4c + coin 372f.
                    if (packet.length() != 4 + 29) break;
                    int buyId = nativeSectorWord(packet, 4 + 25) | nativeSectorWord(packet, 4 + 27) << 16;
                    int newCount = 0;
                    int buyCode = 0;
                    if (buyId != 5010300) buyCode = 0x60;
                    else {
                        ChannelServer.NativeServerConfig stashCfg = ChannelServer.NativeServerConfig.load();
                        int stashPrice = stashCfg.stashExpandCoinPrice >= 0 ? stashCfg.stashExpandCoinPrice : NATIVE_STASH_COIN_PRICE;
                        newCount = bot.expandNativeStash(stashCfg.stashMaxTabs, stashPrice);
                        if (newCount < 0) buyCode = -newCount;
                    }
                    try {
                        this.rawOut.write(bot.nativeBuyStashReply(newCount, buyCode));
                        if (buyCode == 0) this.rawOut.write(nativeCoin372F());
                        this.rawOut.flush();
                    } catch (Exception se) {}
                    break;
                }

                case 0x702B:
                {
                    // CInventory::RequestCombine 4fd340 -> 4fd4a0: 2b70, 6 bytes
                    // [client u16][couponSlot u8][slot0 u8][slot1 u8][slot2 u8] -> 2f55.
                    if (packet.length() != 4 + 6) break;
                    int couponSlot = packet.charAt(4 + 2) & 0xFF;
                    int s0 = packet.charAt(4 + 3) & 0xFF;
                    int s1 = packet.charAt(4 + 4) & 0xFF;
                    int s2 = packet.charAt(4 + 5) & 0xFF;
                    int combineCode = 0;
                    if (couponSlot > 9 || s0 > 9 || s1 > 9 || s2 > 9
                        || s0 == couponSlot || s1 == couponSlot || s2 == couponSlot
                        || s0 == s1 || s0 == s2 || s1 == s2) {
                        combineCode = 0x60;
                    } else if (bot.getInvent(couponSlot) != 5041200) {
                        combineCode = 0x60;
                    } else {
                        int partId = bot.getInvent(s0);
                        if (partId <= 0 || bot.getInvent(s1) != partId || bot.getInvent(s2) != partId
                            || java.util.Arrays.binarySearch(NATIVE_COMBINE_TARGETS, partId) < 0) {
                            combineCode = 0x60;
                        } else if (!bot.persistNativeCombine(couponSlot, s0, s1, s2, partId)) {
                            combineCode = 0x60;
                        }
                    }
                    try { this.rawOut.write(bot.nativeCombineReply(combineCode)); this.rawOut.flush(); } catch (Exception se) {}
                    break;
                }

                case 0x722B:
                {
                    // CInventory::RequestClassChange 4fbf60 -> 4fc050: 2b72, 21 bytes
                    // [client u16][targetBot u32][name 15] -> 2f57.
                    if (packet.length() != 4 + 21) break;
                    int targetBot = nativeSectorWord(packet, 4 + 2) | nativeSectorWord(packet, 4 + 4) << 16;
                    String transformBody = packet.substring(4);
                    int transformName = transformBody.indexOf(0, 6);
                    int nameEnd = transformName < 0 ? 21 : Math.min(21, transformName);
                    int transformCode = bot.getName().equals(transformBody.substring(6, nameEnd))
                        ? bot.transformNativeBot(targetBot) : 0x60;
                    if (transformCode == 0) this.bottype = targetBot;
                    try { this.rawOut.write(bot.nativeClassChangeReply(transformCode)); this.rawOut.flush(); } catch (Exception se) {}
                    break;
                }

                case 0x272B:
                {
                    // 0x2b27 Add Friend [u16][myName 15B][targetName 15B] -> target 0x2f0f / fail 0x2f0c
                    if (packet.length() < 4 + 32) break;
                    byte[] fb = packet.substring(4).getBytes("ISO8859-1");
                    String fTarget = BotClass.nativeCString(fb, 17, 15);
                    ChannelServerConnection tc = lobby.getNativeConn(fTarget);
                    if (fTarget.equalsIgnoreCase(bot.getName()) || !lobby.isCharOnline(fTarget) || tc == null || bot.hasNativeFriend(fTarget)) {
                        sendRawBytes(BotClass.nativePacketBytes(0x2F0C, new byte[]{0, 2}));
                    } else if (!lobby.isOnlineInLobby(fTarget)) {
                        sendRawBytes(BotClass.nativePacketBytes(0x2F0C, new byte[]{0, 3}));
                    } else {
                        byte[] inv = new byte[17];
                        inv[0] = 1;
                        BotClass.putNativeCString(inv, 2, 15, bot.getName());
                        lobby.relayRaw(tc, BotClass.nativePacketBytes(0x2F0F, inv));
                    }
                    break;
                }

                case 0x242B:
                {
                    // 0x2b24 Friend Reply [u16][u32 accept][myName 15B][requesterName 15B] -> 0x2f0c
                    if (packet.length() < 4 + 36) break;
                    byte[] rb = packet.substring(4).getBytes("ISO8859-1");
                    int acc = nativeSectorWord(packet, 6) | (nativeSectorWord(packet, 8) << 16);
                    String reqName = BotClass.nativeCString(rb, 21, 15);
                    ChannelServerConnection rc = lobby.getNativeConn(reqName);
                    if (acc == 1 && rc != null && rc.getNativeBot() != null) {
                        int ar1 = bot.addNativeFriend(reqName);
                        int ar2 = rc.getNativeBot().addNativeFriend(bot.getName());
                        if (ar1 == 0 || ar2 == 0) {
                            sendRawBytes(bot.nativeFriendListPacket(0x2F0C, lobby));
                            lobby.relayRaw(rc, rc.getNativeBot().nativeFriendListPacket(0x2F0C, lobby));
                        } else {
                            sendRawBytes(BotClass.nativePacketBytes(0x2F0C, new byte[]{0, (byte) ar1}));
                            lobby.relayRaw(rc, BotClass.nativePacketBytes(0x2F0C, new byte[]{0, (byte) ar2}));
                        }
                    } else if (rc != null) {
                        lobby.relayRaw(rc, BotClass.nativePacketBytes(0x2F0C, new byte[]{0, 1}));
                    }
                    break;
                }

                case 0x252B:
                {
                    // 0x2b25 Delete Friend [u16][myName 15B][targetName 15B] -> 0x2f0d
                    if (packet.length() < 4 + 32) break;
                    byte[] db = packet.substring(4).getBytes("ISO8859-1");
                    String dTarget = BotClass.nativeCString(db, 17, 15);
                    if (bot.removeNativeFriend(dTarget)) sendRawBytes(bot.nativeFriendListPacket(0x2F0D, lobby));
                    else sendRawBytes(BotClass.nativePacketBytes(0x2F0D, new byte[]{0, 1}));
                    break;
                }

                case 0x532B:
                {
                    // 0x2b53 Trade Invite [u16][myName 15B][targetName 15B]
                    if (packet.length() < 4 + 32) break;
                    byte[] tb = packet.substring(4).getBytes("ISO8859-1");
                    String tTarget = BotClass.nativeCString(tb, 17, 15);
                    ChannelServerConnection tc = lobby.getNativeConn(tTarget);
                    if (tTarget.equalsIgnoreCase(bot.getName()) || tc == null || !lobby.isOnlineInLobby(tTarget) || lobby.isInNativeTrade(bot.getName()) || lobby.isInNativeTrade(tTarget)) {
                        byte[] rej = new byte[34]; rej[0] = 0; rej[1] = 0;
                        BotClass.putNativeCString(rej, 4, 15, tTarget);
                        BotClass.putNativeCString(rej, 19, 15, bot.getName());
                        sendRawBytes(BotClass.nativePacketBytes(0x2F39, rej));
                    } else {
                        lobby.setPendingTradeInvite(tTarget, bot.getName());
                        byte[] fwd = new byte[32];
                        BotClass.putNativeCString(fwd, 2, 15, bot.getName());
                        BotClass.putNativeCString(fwd, 17, 15, tTarget);
                        lobby.relayRaw(tc, BotClass.nativePacketBytes(0x2B53, fwd));
                    }
                    break;
                }

                case 0x392F:
                {
                    // 0x2f39 Trade Invite Response [u8 ok][u8 reason][u16][myName 15B][inviterName 15B]
                    if (packet.length() < 4 + 34) break;
                    byte[] trb = packet.substring(4).getBytes("ISO8859-1");
                    int ok = trb[0] & 0xFF;
                    int reason = trb[1] & 0xFF;
                    String expectedInviter = lobby.consumePendingTradeInvite(bot.getName());
                    String inviter = expectedInviter != null ? expectedInviter : BotClass.nativeCString(trb, 19, 15);
                    ChannelServerConnection ic = lobby.getNativeConn(inviter);
                    if (ok == 1 && ic != null && lobby.isOnlineInLobby(inviter) && !lobby.isInNativeTrade(inviter) && !lobby.isInNativeTrade(bot.getName())) {
                        lobby.startNativeTrade(inviter, bot.getName());
                        byte[] res = new byte[34]; res[0] = 1; res[1] = 0;
                        BotClass.putNativeCString(res, 4, 15, bot.getName());
                        BotClass.putNativeCString(res, 19, 15, inviter);
                        lobby.relayRaw(ic, BotClass.nativePacketBytes(0x2F39, res));
                        sendRawBytes(BotClass.nativePacketBytes(0x2F39, res));
                    } else if (ic != null) {
                        byte[] rej = new byte[34]; rej[0] = 0; rej[1] = (byte) reason;
                        BotClass.putNativeCString(rej, 4, 15, bot.getName());
                        BotClass.putNativeCString(rej, 19, 15, inviter);
                        lobby.relayRaw(ic, BotClass.nativePacketBytes(0x2F39, rej));
                    }
                    break;
                }

                case 0x3127:
                {
                    // 0x2731 Trade Stage/Complete [u16][name 15B][u8 comp][3xi32 slots][i32 gigas][i32 bst]
                    if (packet.length() < 4 + 38) break;
                    Lobby.NativeTradeSession tr = lobby.getNativeTrade(bot.getName());
                    if (tr == null) break;
                    byte[] b = packet.substring(4).getBytes("ISO8859-1");
                    boolean comp = b[17] != 0;
                    int[] slots = new int[3], ids = new int[3], durs = new int[3], flags = new int[3];
                    boolean[] seen = new boolean[10];
                    boolean valid = true;
                    for (int i = 0; i < 3; i++) {
                        int s = (b[18+i*4]&0xFF) | ((b[19+i*4]&0xFF)<<8) | ((b[20+i*4]&0xFF)<<16) | ((b[21+i*4]&0xFF)<<24);
                        slots[i] = s;
                        if (s >= 0) {
                            if (s > 9 || seen[s] || bot.getInvent(s) == 0) { valid = false; break; }
                            seen[s] = true; ids[i] = bot.getInvent(s); durs[i] = bot.getNativeInvDurVal(s); flags[i] = bot.getNativeInvDurFlag(s);
                        }
                    }
                    int gig = (b[30]&0xFF) | ((b[31]&0xFF)<<8) | ((b[32]&0xFF)<<16) | ((b[33]&0xFF)<<24);
                    int bst = (b[34]&0xFF) | ((b[35]&0xFF)<<8) | ((b[36]&0xFF)<<16) | ((b[37]&0xFF)<<24);
                    if (!valid || gig < 0 || bst < 0 || gig > bot.getGigas() || bst > bot.getBotStract()) comp = false;
                    synchronized (tr) {
                        if (tr.closed) break;
                        if (tr.isP1(bot.getName())) {
                            tr.p1Complete = comp; tr.p1Accept = false; tr.p2Accept = false;
                            System.arraycopy(slots, 0, tr.p1Slots, 0, 3); System.arraycopy(ids, 0, tr.p1Ids, 0, 3);
                            System.arraycopy(durs, 0, tr.p1Durs, 0, 3); System.arraycopy(flags, 0, tr.p1Flags, 0, 3);
                            tr.p1Gigas = Math.max(0, Math.min(gig, bot.getGigas()));
                            tr.p1Botstract = Math.max(0, Math.min(bst, bot.getBotStract()));
                        } else {
                            tr.p2Complete = comp; tr.p1Accept = false; tr.p2Accept = false;
                            System.arraycopy(slots, 0, tr.p2Slots, 0, 3); System.arraycopy(ids, 0, tr.p2Ids, 0, 3);
                            System.arraycopy(durs, 0, tr.p2Durs, 0, 3); System.arraycopy(flags, 0, tr.p2Flags, 0, 3);
                            tr.p2Gigas = Math.max(0, Math.min(gig, bot.getGigas()));
                            tr.p2Botstract = Math.max(0, Math.min(bst, bot.getBotStract()));
                        }
                        pushNativeTradeSync(tr);
                    }
                    break;
                }

                case 0x3227:
                {
                    // 0x2732 Trade Accept [u16][name 15B][u8 accept]
                    if (packet.length() < 4 + 18) break;
                    Lobby.NativeTradeSession tr = lobby.getNativeTrade(bot.getName());
                    if (tr == null) break;
                    byte[] b = packet.substring(4).getBytes("ISO8859-1");
                    boolean acc = b[17] != 0;
                    synchronized (tr) {
                        if (tr.closed) break;
                        if (tr.p1Complete && tr.p2Complete) {
                            if (tr.isP1(bot.getName())) tr.p1Accept = acc; else tr.p2Accept = acc;
                        }
                        if (tr.p1Accept && tr.p2Accept) {
                            ChannelServerConnection c1 = lobby.getNativeConn(tr.p1);
                            ChannelServerConnection c2 = lobby.getNativeConn(tr.p2);
                            int res = c1 != null && c2 != null
                                    ? BotClass.executeNativeTrade(c1.getNativeBot(), c2.getNativeBot(), tr) : 1;
                            if (res == 0) {
                                pushNativeTradeSync(tr);
                                lobby.closeNativeTrade(tr);
                                lobby.relayRaw(c1, c1.getNativeBot().nativeTradeCompletePacket());
                                lobby.relayRaw(c2, c2.getNativeBot().nativeTradeCompletePacket());
                                break;
                            }
                            tr.p1Accept = false;
                            tr.p2Accept = false;
                        }
                        pushNativeTradeSync(tr);
                    }
                    break;
                }

                case 0x3427:
                {
                    // 0x2734 Trade Cancel [u16][name 15B]
                    Lobby.NativeTradeSession tr = lobby.getNativeTrade(bot.getName());
                    if (tr != null && lobby.closeNativeTrade(tr)) {
                        String partner = tr.partnerOf(bot.getName());
                        ChannelServerConnection pc = lobby.getNativeConn(partner);
                        byte[] cp = BotClass.nativePacketBytes(0x2734, new byte[17]);
                        sendRawBytes(cp);
                        if (pc != null) lobby.relayRaw(pc, cp);
                    }
                    break;
                }

                case 0x3727:
                {
                    // 0x2737 Trade Chat
                    Lobby.NativeTradeSession tr = lobby.getNativeTrade(bot.getName());
                    if (tr == null || packet.length() <= 4) break;
                    String msg = packet.substring(4);
                    int nul = msg.indexOf(0);
                    if (nul >= 0) msg = msg.substring(0, nul);
                    if (msg.isEmpty()) break;
                    String line = "[" + bot.getName() + "] " + msg + "\0";
                    byte[] cp = BotClass.nativePacketBytes(0x2737, line);
                    ChannelServerConnection c1 = lobby.getNativeConn(tr.p1);
                    ChannelServerConnection c2 = lobby.getNativeConn(tr.p2);
                    if (c1 != null) lobby.relayRaw(c1, cp);
                    if (c2 != null) lobby.relayRaw(c2, cp);
                    break;
                }

                case 0x602B:
                case 0x612B:
                case 0x632B:
                case 0x642B:
                {
                    if (cmd == 0x602B) {
                        sendRawBytes(bot.nativeGuildStatePacket());
                        if (bot.getGuildId() > 0) sendRawBytes(bot.nativeGuildInfoPacket(0));
                    } else if (cmd == 0x612B) {
                        sendRawBytes(bot.nativeGuildStatePacket());
                    } else if (cmd == 0x632B) {
                        sendRawBytes(bot.nativeGuildMembersPacket(0));
                    } else {
                        sendRawBytes(bot.nativeGuildRequestsPacket(0));
                    }
                    break;
                }

                case 0x552B:
                {
                    // 0x2b55 Create Guild [u16][myName 15B][guildName 21B] -> 0x2f3a
                    if (packet.length() < 4 + 38) break;
                    byte[] gb = packet.substring(4).getBytes("ISO8859-1");
                    String gName = BotClass.nativeCString(gb, 17, 21);
                    int err = bot.createNativeGuild(gName);
                    if (err == 0) {
                        sendRawBytes(BotClass.nativePacketBytes(0x2F3A, new byte[]{1, 0}));
                        sendRawBytes(bot.nativeGuildStatePacket());
                        sendRawBytes(bot.nativeGuildInfoPacket(0));
                        sendRawBytes(bot.nativeGuildMembersPacket(0));
                    } else {
                        sendRawBytes(BotClass.nativePacketBytes(0x2F3A, new byte[]{0, (byte) err}));
                    }
                    break;
                }

                case 0x562B:
                {
                    // 0x2b56 Apply to Guild [u16][myName 15B][guildName 21B] -> 0x2f3c
                    if (packet.length() < 4 + 38) break;
                    byte[] gb = packet.substring(4).getBytes("ISO8859-1");
                    String gName = BotClass.nativeCString(gb, 17, 21);
                    int err = bot.applyNativeGuild(gName);
                    sendRawBytes(BotClass.nativePacketBytes(0x2F3C, err == 0 ? new byte[]{1, 0} : new byte[]{0, (byte) err}));
                    if (err == 0) sendRawBytes(bot.nativeGuildStatePacket());
                    break;
                }

                case 0x572B:
                {
                    // 0x2b57 Cancel Guild Application -> 0x2f3e
                    boolean ok = bot.cancelNativeGuildApplication();
                    sendRawBytes(BotClass.nativePacketBytes(0x2F3E, new byte[]{(byte)(ok?1:0), 0}));
                    if (ok) sendRawBytes(bot.nativeGuildStatePacket());
                    break;
                }

                case 0x622B:
                {
                    // 0x2b62 Guild Invite [u16][myName 15B][targetName 15B]
                    if (packet.length() < 4 + 32) break;
                    byte[] gb = packet.substring(4).getBytes("ISO8859-1");
                    String tTarget = BotClass.nativeCString(gb, 17, 15);
                    ChannelServerConnection tc = lobby.getNativeConn(tTarget);
                    int[] st = bot.readGuildMembership();
                    if (st[1] != 2 || st[2] != 1 || tc == null || !lobby.isOnlineInLobby(tTarget) || tc.getNativeBot().readGuildMembership()[1] != 0) {
                        byte[] rej = new byte[34]; rej[0] = 0; rej[1] = 0;
                        BotClass.putNativeCString(rej, 4, 15, tTarget);
                        sendRawBytes(BotClass.nativePacketBytes(0x2F47, rej));
                    } else {
                        lobby.setPendingGuildInvite(tTarget, bot.getName());
                        byte[] fwd = new byte[32];
                        BotClass.putNativeCString(fwd, 2, 15, bot.getName());
                        BotClass.putNativeCString(fwd, 17, 15, tTarget);
                        lobby.relayRaw(tc, BotClass.nativePacketBytes(0x2B62, fwd));
                    }
                    break;
                }

                case 0x472F:
                {
                    // 0x2f47 Guild Invite Reply [u8 acc][u8 reason][u16][myName 15B][inviter 15B]
                    if (packet.length() < 4 + 34) break;
                    byte[] rb = packet.substring(4).getBytes("ISO8859-1");
                    String expectedInviter = lobby.consumePendingGuildInvite(bot.getName());
                    String inviter = expectedInviter != null ? expectedInviter : BotClass.nativeCString(rb, 19, 15);
                    ChannelServerConnection ic = lobby.getNativeConn(inviter);
                    if (ic != null) {
                        byte[] res = new byte[34]; res[0] = rb[0]; res[1] = rb[1];
                        BotClass.putNativeCString(res, 4, 15, bot.getName());
                        BotClass.putNativeCString(res, 19, 15, inviter);
                        lobby.relayRaw(ic, BotClass.nativePacketBytes(0x2F47, res));
                    }
                    break;
                }

                case 0x582B:
                {
                    // 0x2b58 Commit Guild Invite Join [u16][u32 gid][myName 15B][targetName 15B] -> 0x2f3d / target 0x2f41
                    if (packet.length() < 4 + 36) break;
                    byte[] gb = packet.substring(4).getBytes("ISO8859-1");
                    String tName = BotClass.nativeCString(gb, 21, 15);
                    int err = bot.addNativeGuildMemberDirect(tName);
                    sendRawBytes(BotClass.nativePacketBytes(0x2F3D, err == 0 ? new byte[]{1, 0} : new byte[]{0, (byte) err}));
                    if (err == 0) {
                        int gid = bot.getGuildId();
                        lobby.broadcastNativeGuildRoster(gid, bot);
                        ChannelServerConnection tc = lobby.getNativeConn(tName);
                        if (tc != null && tc.getNativeBot() != null) {
                            lobby.relayRaw(tc, BotClass.nativePacketBytes(0x2F41, new byte[]{1, 0}));
                            lobby.relayRaw(tc, tc.getNativeBot().nativeGuildStatePacket());
                        }
                    }
                    break;
                }

                case 0x592B:
                {
                    // 0x2b59 Kick Member -> 0x2f3f
                    if (packet.length() < 4 + 36) break;
                    byte[] gb = packet.substring(4).getBytes("ISO8859-1");
                    String tName = BotClass.nativeCString(gb, 21, 15);
                    int gid = bot.getGuildId();
                    int err = bot.kickNativeGuildMember(tName);
                    sendRawBytes(BotClass.nativePacketBytes(0x2F3F, err == 0 ? new byte[]{1, 0} : new byte[]{0, (byte) err}));
                    if (err == 0) {
                        lobby.broadcastNativeGuildRoster(gid, bot);
                        ChannelServerConnection tc = lobby.getNativeConn(tName);
                        if (tc != null && tc.getNativeBot() != null) {
                            lobby.relayRaw(tc, tc.getNativeBot().nativeGuildStatePacket());
                            lobby.relayRaw(tc, BotClass.nativePacketBytes(0x2F49, new byte[]{2, 0}));
                        }
                    }
                    break;
                }

                case 0x5A2B:
                case 0x5B2B:
                {
                    // 0x2b5a Accept Application / 0x2b5b Refuse Application -> 0x2f49
                    if (packet.length() < 4 + 36) break;
                    byte[] gb = packet.substring(4).getBytes("ISO8859-1");
                    String appName = BotClass.nativeCString(gb, 21, 15);
                    boolean acc = (cmd == 0x5A2B);
                    int gid = bot.getGuildId();
                    bot.handleNativeGuildRequestDecision(appName, acc);
                    sendRawBytes(bot.nativeGuildRequestsPacket(gid));
                    if (acc) lobby.broadcastNativeGuildRoster(gid, bot);
                    ChannelServerConnection ac = lobby.getNativeConn(appName);
                    if (ac != null && ac.getNativeBot() != null) {
                        lobby.relayRaw(ac, ac.getNativeBot().nativeGuildStatePacket());
                        lobby.relayRaw(ac, BotClass.nativePacketBytes(0x2F49, new byte[]{(byte)(acc?1:3), 0}));
                    }
                    break;
                }

                case 0x5C2B:
                {
                    // 0x2b5c Expand Guild -> 0x2f40
                    if (packet.length() != 4 + 25) break;
                    // Native 0x50f1c0 zero-fills this tail. The browser bridge supplies its quoted fee.
                    int quote = nativeSectorWord(packet, 4 + 21) | nativeSectorWord(packet, 4 + 23) << 16;
                    int gid = bot.getGuildId();
                    int err = bot.expandNativeGuild(quote);
                    sendRawBytes(BotClass.nativePacketBytes(0x2F40, err == 0 ? new byte[]{1, 0} : new byte[]{0, (byte) err}));
                    if (err == 0) {
                        lobby.broadcastNativeGuildRoster(gid, bot);
                        try { this.rawOut.write(packetBytes(bot.getInventPacket(0xEB))); this.rawOut.flush(); } catch (Exception e) {}
                    }
                    break;
                }

                case 0x5D2B:
                {
                    // 0x2b5d Withdraw Guild -> 0x2f42
                    int gid = bot.getGuildId();
                    int err = bot.withdrawNativeGuild();
                    sendRawBytes(BotClass.nativePacketBytes(0x2F42, err == 0 ? new byte[]{1, 0} : new byte[]{0, (byte) err}));
                    if (err == 0) {
                        sendRawBytes(bot.nativeGuildStatePacket());
                        if (gid > 0) lobby.broadcastNativeGuildRoster(gid, bot);
                    }
                    break;
                }

                case 0x732B:
                {
                    // 0x2b73 Set Guild Notice -> 0x2f58
                    if (packet.length() < 4 + 22) break;
                    byte[] gb = packet.substring(4).getBytes("ISO8859-1");
                    String notice = BotClass.nativeCString(gb, 21, gb.length - 21);
                    int gid = bot.getGuildId();
                    int err = bot.setNativeGuildNotice(notice);
                    sendRawBytes(BotClass.nativePacketBytes(0x2F58, err == 0 ? new byte[]{1, 0} : new byte[]{0, (byte) err}));
                    if (err == 0) {
                        lobby.broadcastNativeGuildRoster(gid, bot);
                        lobby.broadcastNativeGuildNotice(gid, notice);
                    }
                    break;
                }

                case 0x282B:
                {
                    // 0x2b28 RequestMemoList -> 0x2f10 + 0x2f14 unread badge
                    sendRawBytes(bot.nativeMemoListPacket());
                    sendRawBytes(bot.nativeUnreadMemoCountPacket());
                    break;
                }

                case 0x292B:
                {
                    // 0x2b29 SendMemo (133B) -> 0x2f11 ([1, 0, 1, 0] sender; [1, 0, 2, 0] + 0x2f14 online recipient)
                    if (packet.length() < 4 + 133) break;
                    byte[] mb = packet.substring(4).getBytes("ISO8859-1");
                    String rec = BotClass.nativeCString(mb, 17, 15);
                    String msg = BotClass.nativeCString(mb, 32, 101);
                    int err = bot.sendNativeMemo(rec, msg);
                    if (err == 0) {
                        sendRawBytes(BotClass.nativePacketBytes(0x2F11, new byte[]{1, 0, 1, 0}));
                        ChannelServerConnection rc = lobby.getNativeConn(rec);
                        if (rc != null && rc.getNativeBot() != null) {
                            lobby.relayRaw(rc, BotClass.nativePacketBytes(0x2F11, new byte[]{1, 0, 2, 0}));
                            lobby.relayRaw(rc, rc.getNativeBot().nativeUnreadMemoCountPacket());
                        }
                    } else {
                        sendRawBytes(BotClass.nativePacketBytes(0x2F11, new byte[]{0, (byte) err, 0, 0}));
                    }
                    break;
                }

                case 0x2A2B:
                {
                    // 0x2b2a RequestReceiveMemo (21B) -> 0x2f12 + updated 0x2f14
                    if (packet.length() < 4 + 21) break;
                    int memoId = (int) (nativeSectorWord(packet, 4 + 17) | ((long) nativeSectorWord(packet, 4 + 19) << 16));
                    sendRawBytes(bot.nativeReceiveMemoPacket(memoId));
                    sendRawBytes(bot.nativeUnreadMemoCountPacket());
                    break;
                }

                case 0x2B2B:
                {
                    // 0x2b2b RequestMemoDelete (21B) -> 0x2f13 + updated 0x2f14
                    if (packet.length() < 4 + 21) break;
                    int memoId = (int) (nativeSectorWord(packet, 4 + 17) | ((long) nativeSectorWord(packet, 4 + 19) << 16));
                    sendRawBytes(bot.nativeDeleteMemoPacket(memoId));
                    sendRawBytes(bot.nativeUnreadMemoCountPacket());
                    break;
                }

                case 0x2D2B:
                {
                    // 0x2b2d RequestPostList -> 0x2f15
                    sendRawBytes(bot.nativeGiftListPacket());
                    break;
                }

                case 0x2E2B:
                {
                    // 0x2b2e SendGift (88B) -> 0x2f16 (+ notify online recipient 0x2f15)
                    if (packet.length() < 4 + 88) break;
                    byte[] gb = packet.substring(4).getBytes("ISO8859-1");
                    int gType = (gb[2] & 0xFF) | ((gb[3] & 0xFF) << 8);
                    String rec = BotClass.nativeCString(gb, 19, 15);
                    String title = BotClass.nativeCString(gb, 34, 30);
                    int iSlot = (gb[64] & 0xFF) | ((gb[65] & 0xFF) << 8) | ((gb[66] & 0xFF) << 16) | ((gb[67] & 0xFF) << 24);
                    int gigAmt = (gb[68] & 0xFF) | ((gb[69] & 0xFF) << 8) | ((gb[70] & 0xFF) << 16) | ((gb[71] & 0xFF) << 24);
                    int bstAmt = (gb[72] & 0xFF) | ((gb[73] & 0xFF) << 8) | ((gb[74] & 0xFF) << 16) | ((gb[75] & 0xFF) << 24);
                    int err = bot.sendNativeGift(gType, rec, title, iSlot, gigAmt, bstAmt);
                    if (err == 0) {
                        sendRawBytes(bot.nativeGiftBalancePacket(0x2F16));
                        ChannelServerConnection rc = lobby.getNativeConn(rec);
                        if (rc != null && rc.getNativeBot() != null) {
                            lobby.relayRaw(rc, rc.getNativeBot().nativeGiftListPacket());
                        }
                    } else {
                        sendRawBytes(BotClass.nativePacketBytes(0x2F16, new byte[]{0, (byte) err}));
                    }
                    break;
                }

                case 0x302B:
                {
                    // 0x2b30 RequestPostDelete (21B) -> 0x2f17 + 0x2f15
                    if (packet.length() < 4 + 21) break;
                    int listIdx = (int) (nativeSectorWord(packet, 4 + 17) | ((long) nativeSectorWord(packet, 4 + 19) << 16));
                    int err = bot.deleteNativeGift(listIdx);
                    sendRawBytes(BotClass.nativePacketBytes(0x2F17, err == 0 ? new byte[]{1, 0} : new byte[]{0, (byte) err}));
                    if (err == 0) sendRawBytes(bot.nativeGiftListPacket());
                    break;
                }

                case 0x312B:
                {
                    // 0x2b31 RequestPostGetItem (23B) -> 0x2f18 + 0x2f15
                    if (packet.length() < 4 + 23) break;
                    int listIdx = (int) (nativeSectorWord(packet, 4 + 4) | ((long) nativeSectorWord(packet, 4 + 6) << 16));
                    int err = bot.claimNativeGift(listIdx);
                    if (err == 0) {
                        sendRawBytes(concatLoja(new byte[][]{bot.nativeGiftBalancePacket(0x2F18), bot.nativeGiftListPacket()}));
                    } else {
                        sendRawBytes(BotClass.nativePacketBytes(0x2F18, new byte[]{0, (byte) err}));
                    }
                    break;
                }

                case 0x662B:
                {
                    // 0x2b66 CShop::RequestGift (74B) -> 0x2f4b + updated shop balance (EB2E / 372F)
                    if (packet.length() < 4 + 74) break;
                    byte[] gb = packet.substring(4).getBytes("ISO8859-1");
                    String rec = BotClass.nativeCString(gb, 25, 15);
                    String title = BotClass.nativeCString(gb, 40, 30);
                    int itemId = (gb[70] & 0xFF) | ((gb[71] & 0xFF) << 8) | ((gb[72] & 0xFF) << 16) | ((gb[73] & 0xFF) << 24);
                    int err = bot.sendNativeShopGift(item, rec, title, itemId);
                    sendRawBytes(BotClass.nativePacketBytes(0x2F4B, err == 0 ? new byte[]{1, 0} : new byte[]{0, (byte) err}));
                    if (err == 0) {
                        try { this.rawOut.write(packetBytes(bot.getInventPacket(0xEB))); this.rawOut.write(nativeCoin372F()); this.rawOut.flush(); } catch (Exception se) {}
                        ChannelServerConnection rc = lobby.getNativeConn(rec);
                        if (rc != null && rc.getNativeBot() != null) {
                            lobby.relayRaw(rc, rc.getNativeBot().nativeGiftListPacket());
                        }
                    }
                    break;
                }

                case 0x6B2B:
                {
                    // 0x2b6b RequestBlockAdd (17B) -> 0x2f50 (+ updated 0x2f4f)
                    if (packet.length() < 4 + 17) break;
                    byte[] bb = packet.substring(4).getBytes("ISO8859-1");
                    String target = BotClass.nativeCString(bb, 2, 15);
                    Object[] res = bot.addNativeBlock(target);
                    int err = ((Integer) res[0]).intValue();
                    String canon = (String) res[1];
                    if (err == 0) {
                        byte[] body = new byte[17];
                        body[0] = 1;
                        BotClass.putNativeCString(body, 2, 15, canon);
                        sendRawBytes(BotClass.nativePacketBytes(0x2F50, body));
                        sendRawBytes(bot.nativeBlockListPacket());
                    } else {
                        sendRawBytes(BotClass.nativePacketBytes(0x2F50, new byte[]{0, (byte) err}));
                    }
                    break;
                }

                case 0x6C2B:
                {
                    // 0x2b6c RequestBlockDelete (17B) -> 0x2f51 (+ updated 0x2f4f)
                    if (packet.length() < 4 + 17) break;
                    byte[] bb = packet.substring(4).getBytes("ISO8859-1");
                    String target = BotClass.nativeCString(bb, 2, 15);
                    if (bot.removeNativeBlock(target)) {
                        byte[] body = new byte[17];
                        body[0] = 1;
                        BotClass.putNativeCString(body, 2, 15, target);
                        sendRawBytes(BotClass.nativePacketBytes(0x2F51, body));
                        sendRawBytes(bot.nativeBlockListPacket());
                    } else {
                        sendRawBytes(BotClass.nativePacketBytes(0x2F51, new byte[]{0, 1}));
                    }
                    break;
                }

                case 0x752B:
                {
                    // 0x2b75 Ranking local bridge (replaces external http://bots.acclaim.com/game/ranking.jsp) -> 0x2f59
                    if (packet.length() < 4 + 19) break;
                    byte[] rb = packet.substring(4).getBytes("ISO8859-1");
                    int tab = rb[2] & 0xFF;
                    String q = BotClass.nativeCString(rb, 3, 16);
                    sendRawBytes(bot.nativeRankListPacket(tab, q));
                    break;
                }

                case 0x762B:
                {
                    // 0x2b76 Local Dev Debug Menu adjust (level / gigas / coins) -> 0x2f5a
                    // Must come through the authenticated web gateway (same gate as 0x2b77).
                    if (gatewayAuth == null || charname.isEmpty() || bot == null) break;
                    if (packet.length() < 4 + 22) break;
                    byte[] ab = packet.substring(4).getBytes("ISO8859-1");
                    int op = ab[17] & 0xFF;
                    int val = (ab[18] & 0xFF) | ((ab[19] & 0xFF) << 8) | ((ab[20] & 0xFF) << 16) | ((ab[21] & 0xFF) << 24);
                    sendRawBytes(bot.applyDebugAdjust(op, val));
                    try { this.rawOut.write(nativeCoin372F()); this.rawOut.flush(); } catch (Exception se) {}
                    break;
                }

                case 0x772B:
                {
                    // Off-shop test grants come from the authenticated web gateway.
                    if (gatewayAuth == null) break;
                    if (packet.length() != 8 || charname.isEmpty() || bot.getRoom()[0] != -1) {
                        sendRawBytes(BotClass.nativePacketBytes(0x2F5B, new byte[]{0, 0x42}));
                        break;
                    }
                    int id = (packet.charAt(4) & 0xFF) | ((packet.charAt(5) & 0xFF) << 8)
                            | ((packet.charAt(6) & 0xFF) << 16) | ((packet.charAt(7) & 0xFF) << 24);
                    bot.purgeExpiredNativeDurations();
                    int slot = bot.grantNativeSectorItem(id);
                    if (slot < 0) {
                        sendRawBytes(BotClass.nativePacketBytes(0x2F5B, new byte[]{0, (byte)(slot == -1 ? 0x44 : 0x42)}));
                        break;
                    }
                    byte[] inventory = build402E138();
                    byte[] body = new byte[2 + inventory.length - 4];
                    body[0] = 1;
                    body[1] = (byte)slot;
                    System.arraycopy(inventory, 4, body, 2, inventory.length - 4);
                    sendRawBytes(BotClass.nativePacketBytes(0x2F5B, body));
                    break;
                }

                case 0x4D2B:
                    break;

                case 0x512B:''')
    if name=='ChannelServerConnection.java':
        start=text.index('    protected String read()')
        end=text.index('    public void run()',start)
        text=text[:start]+'''    protected String read() throws IOException {
        char[] header = new char[4];
        for (int i = 0; i < header.length; i++) {
            int octet = socketIn.read();
            if (octet < 0) return null;
            header[i] = (char) octet;
        }
        int length = header[2] | (header[3] << 8);
        char[] frame = java.util.Arrays.copyOf(header, header.length + length);
        for (int offset = header.length; offset < frame.length;) {
            int count = socketIn.read(frame, offset, frame.length - offset);
            if (count < 0) return null;
            offset += count;
        }
        return new String(frame);
    }

'''+text[end:]
        text=replace_once(text,'    public void sendRawBytes(byte[] raw) {','''    static void writeFrame(PrintWriter writer, String frame) {
        if (writer == null) return;
        Object lock = WRITE_LOCKS.get(writer);
        if (lock == null) lock = writer;
        synchronized (lock) {
            writer.write(frame);
            writer.flush();
        }
    }

    public void sendRawBytes(byte[] raw) {''')
        text=replace_once(text,'''                synchronized (writeLock) {
                    // ACK que o servidor real manda ao receber cada comando (pacote vazio id=0)
                    try { rawOut.write(new byte[]{0,0,0,0}); rawOut.flush(); } catch (Exception e) {}
                    prasecmd(func.getcmd(packet), packet);
                }''','''                sendRawBytes(K0000);
                prasecmd(func.getcmd(packet), packet);''')
        for header,body,width in (('CLIENT_NUMBER_HEADER','new String(spacketb)',20),('CHARACTER_INFORMATION_HEADER','cinfopack',24)):
            indent=' '*width
            text=replace_once(text,f'{indent}socketOut.write(new String(ChannelServer.{header}));\n{indent}socketOut.flush();\n','')
            text=replace_once(text,f'socketOut.write({body});',f'socketOut.write(new String(ChannelServer.{header}) + {body});')
        text=replace_once(text,'''this.rawOut.write(ChannelServer.BOT_CREATION_HEADER);
                        this.rawOut.write(loginhack);
                        this.rawOut.flush();''','''sendRawBytes(concatLoja(new byte[][]{ChannelServer.BOT_CREATION_HEADER, loginhack}));''')
        text=replace_once(text,'''this.rawOut.write(bot.nativeBuyStashReply(newCount, buyCode));
                        if (buyCode == 0) this.rawOut.write(nativeCoin372F());
                        this.rawOut.flush();''','''byte[] reply = bot.nativeBuyStashReply(newCount, buyCode);
                        sendRawBytes(buyCode == 0 ? concatLoja(new byte[][]{reply, nativeCoin372F()}) : reply);''')
        text=replace_once(text,'''try { this.rawOut.write(packetBytes(bot.getInventPacket(0xEB))); this.rawOut.write(nativeCoin372F()); this.rawOut.flush(); } catch (Exception se) {}''',
                          '''sendRawBytes(concatLoja(new byte[][]{packetBytes(bot.getInventPacket(0xEB)), nativeCoin372F()}));''')
        text,count=re.subn(r'(?:this\.)?socketOut\.write\(([^\n]+)\);\n[ ]+(?:this\.)?socketOut\.flush\(\);',r'writeFrame(socketOut, \1);',text)
        if count!=11:raise RuntimeError(f'Channel text packet writers changed: {count}')
        text,count=re.subn(r'try \{ this\.rawOut\.write\(([^\n]+)\); this\.rawOut\.flush\(\); \} catch \(Exception \w+\) \{\}',r'sendRawBytes(\1);',text)
        if count!=7:raise RuntimeError(f'Channel raw packet writers changed: {count}')
        text=replace_once(text,'''this.rawOut.write(new byte[]{ (byte)0x40, (byte)0x08, (byte)0x01, (byte)0x00, (byte)0x6F });
                    this.rawOut.flush();''','''sendRawBytes(new byte[]{ (byte)0x40, (byte)0x08, (byte)0x01, (byte)0x00, (byte)0x6F });''')
        text=replace_once(text,'''        if (!cleanupStarted.compareAndSet(false,true)) return;
        if (charname != null && !charname.isEmpty()) lobby.onNativeDisconnect(charname);
        if (roomPeers != null) roomPeers.remove(clientNumber);
        try
        {
            stopHeartbeat();''','''        if (!cleanupStarted.compareAndSet(false,true)) return;
        try
        {
            stopHeartbeat();
            if (charname != null && !charname.isEmpty()) lobby.onNativeDisconnect(charname);
            if (roomPeers != null) roomPeers.remove(clientNumber);''')
        text=replace_once(text,'''            WRITE_LOCKS.remove(this.socketOut);
            this.socketIn.close();
            this.socketOut.close();
            this.socket.close();
        } catch (Exception e)
        {
            debug("Exception (finalize): " + e.getMessage());
        }''','''        } catch (Exception e)
        {
            debug("Exception (finalize): " + e.getMessage());
        } finally {
            // Closing the socket first releases any blocked writer before taking its lock.
            try { socket.close(); } catch (IOException error) { debug(error.getMessage()); }
            if (socketOut != null) {
                synchronized (writeLock) {
                    socketOut.close();
                    WRITE_LOCKS.remove(socketOut);
                }
            }
            if (socketIn != null) {
                try { socketIn.close(); } catch (IOException error) { debug(error.getMessage()); }
            }
        }''')
    return text
