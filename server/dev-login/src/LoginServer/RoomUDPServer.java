package LoginServer;

import java.io.IOException;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;

public class RoomUDPServer extends Thread {
    @Override
    public void run() {
        try (DatagramSocket socket = new DatagramSocket(11011)) {
            byte[] buffer = new byte[1024];
            DatagramPacket packet = new DatagramPacket(buffer, buffer.length);
            while (true) {
                packet.setLength(buffer.length);
                socket.receive(packet);
                handlePacket(socket, packet);
            }
        } catch (IOException error) {
            Main.debug("UDP", "UDP/11011 stopped: " + error.getMessage());
        }
    }

    void handlePacket(DatagramSocket socket, DatagramPacket packet) throws IOException {
        InetAddress address = packet.getAddress();
        int port = packet.getPort();
        byte[] data = packet.getData();
        int offset = packet.getOffset();
        int length = packet.getLength();
        Dump.hex("<< UDP/11011 de " + address, data, offset, Math.min(length, 64));
        if (length < 2 || data[offset + 1] != 0) return;

        if (data[offset] == (byte) 0xc8 && length == 8 &&
                data[offset + 2] == 4 && data[offset + 3] == 0) {
            // The native pre-lobby receiver takes the status byte at offset 4.
            byte[] reply = {(byte) 0xc8, 0, 1, 0, 1};
            socket.send(new DatagramPacket(reply, reply.length, address, port));
        } else if (data[offset] == (byte) 0xc9) {
            String ip = address.getHostAddress();
            Main.debug("UDP", "Save port " + port + " of IP " + ip);
            Main.sql.doupdate("UPDATE `rooms` SET `port`=" + port + " WHERE `ip`='" + ip + "' AND `port`=0");
        }
    }
}
