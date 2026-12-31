package ChannelServer;

import java.io.IOException;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** UDP 11011 for the staged channel. Room endpoints live with their TCP connections. */
final class NativeRoomPeers extends Thread {
    private static final byte[] PROBE_REPLY = {(byte) 0xc8, 0, 1, 0, 1};

    private static final class Client {
        final ChannelServerConnection connection;
        final InetAddress address;
        Room room;
        BotClass bot;
        int slot;
        int port;

        Client(ChannelServerConnection connection, InetAddress address) {
            this.connection = connection;
            this.address = address;
        }
    }

    private final DatagramSocket socket;
    private final Map<Integer, Client> clients = new HashMap<>();
    private final Set<Room> pending = new HashSet<>();
    private final ExecutorService publisher = Executors.newSingleThreadExecutor(task -> {
        Thread worker = new Thread(task, "room-port-publisher");
        worker.setDaemon(true);
        return worker;
    });
    private int nextNumber = 1;

    NativeRoomPeers(DatagramSocket socket) {
        super("room-udp");
        this.socket = socket;
        setDaemon(true);
    }

    synchronized int add(ChannelServerConnection connection, InetAddress address) {
        for (int count = 0; count < 0xfffe; count++) {
            int number = nextNumber;
            nextNumber = number == 0xfffe ? 1 : number + 1;
            if (!clients.containsKey(number)) {
                clients.put(number, new Client(connection, address));
                return number;
            }
        }
        throw new IllegalStateException("Channel client numbers exhausted");
    }

    synchronized void join(int number, Room room, int slot, BotClass bot) {
        Client client = clients.get(number);
        if (client == null || room == null || slot < 0 || slot >= 8) return;
        leave(number);
        client.room = room;
        client.bot = bot;
        client.slot = slot;
        for (Client peer : clients.values()) {
            if (peer.room == room && peer.port != 0) {
                publish(room);
                break;
            }
        }
    }

    synchronized void leave(int number) {
        Client client = clients.get(number);
        if (client == null || client.room == null) return;
        Room room = client.room;
        client.bot.nativeRoomPort = 0;
        client.bot = null;
        client.room = null;
        if (client.port != 0) {
            client.port = 0;
            publish(room);
        }
    }

    synchronized void remove(int number) {
        leave(number);
        clients.remove(number);
    }

    private synchronized void register(int number, InetAddress address, int port) {
        Client client = clients.get(number);
        if (client == null || client.room == null || !client.address.equals(address) || port == client.port) return;
        client.port = port;
        client.bot.nativeRoomPort = port;
        publish(client.room);
    }

    // Each writer reads the current list after taking its TCP write lock.
    private void publish(Room room) {
        if (pending.add(room)) publisher.execute(() -> publishCurrent(room));
    }

    private void publishCurrent(Room room) {
        ArrayList<ChannelServerConnection> recipients = new ArrayList<>();
        synchronized (this) {
            pending.remove(room);
            for (Client client : clients.values()) {
                if (client.room == room) recipients.add(client.connection);
            }
        }
        for (ChannelServerConnection recipient : recipients) recipient.publishRoomPorts(room);
    }

    synchronized Packet portList(int number, Room room) {
        Client recipient = clients.get(number);
        if (recipient == null || recipient.room != room) return null;
        int[] ports = new int[8];
        for (Client peer : clients.values()) {
            if (peer.room == room) ports[peer.slot] = peer.port;
        }
        Packet packet = new Packet();
        packet.addHeader((byte) 0x39, (byte) 0x27);
        for (int port : ports) packet.addInt(port, 2, true);
        return packet;
    }

    @Override
    public void run() {
        byte[] bytes = new byte[9]; // Extra byte detects oversized probes.
        DatagramPacket packet = new DatagramPacket(bytes, bytes.length);
        try {
            while (!socket.isClosed()) {
                packet.setLength(bytes.length);
                socket.receive(packet);
                if (packet.getLength() < 4 || bytes[1] != 0 || bytes[3] != 0) continue;
                if (bytes[0] == (byte) 0xc8 && bytes[2] == 4 && packet.getLength() == 8) {
                    socket.send(new DatagramPacket(PROBE_REPLY, PROBE_REPLY.length, packet.getSocketAddress()));
                } else if (bytes[0] == (byte) 0xc9 && bytes[2] == 2 && packet.getLength() == 6) {
                    int number = (bytes[4] & 255) | ((bytes[5] & 255) << 8);
                    register(number, packet.getAddress(), packet.getPort());
                }
            }
        } catch (IOException error) {
            if (!socket.isClosed()) Main.debug("UDP", "UDP/11011 stopped: " + error.getMessage());
        } finally {
            socket.close();
        }
    }
}
