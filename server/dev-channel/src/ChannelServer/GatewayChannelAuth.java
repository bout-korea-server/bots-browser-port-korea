package ChannelServer;

import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Arrays;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/** Authenticates the gateway hello against a challenge unique to this TCP connection. */
final class GatewayChannelAuth {
    static final int PORT = 11003;
    static final int HELLO_LENGTH = 92;
    private static final int PROOF_LENGTH = 32;
    private static final SecureRandom RANDOM = new SecureRandom();

    private final byte[] challenge = new byte[PROOF_LENGTH];
    private final SecretKeySpec key;

    GatewayChannelAuth(String keyHex) {
        if (keyHex == null || !keyHex.matches("[0-9a-fA-F]{64}")) {
            throw new IllegalArgumentException("Invalid gateway channel key");
        }
        byte[] bytes = new byte[PROOF_LENGTH];
        for (int i = 0; i < bytes.length; i++) {
            bytes[i] = (byte) Integer.parseInt(keyHex.substring(2 * i, 2 * i + 2), 16);
        }
        key = new SecretKeySpec(bytes, "HmacSHA256");
        RANDOM.nextBytes(challenge);
    }

    byte[] challengeFrame() {
        byte[] frame = new byte[4 + PROOF_LENGTH];
        frame[0] = 0x01;
        frame[1] = (byte) 0xf0; // Gateway-only challenge opcode 0xf001.
        frame[2] = PROOF_LENGTH;
        System.arraycopy(challenge, 0, frame, 4, PROOF_LENGTH);
        return frame;
    }

    byte[] verifyHello(byte[] payload) throws GeneralSecurityException {
        if (payload.length != HELLO_LENGTH + PROOF_LENGTH) return null;
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(key);
        mac.update(challenge);
        mac.update(payload, 0, HELLO_LENGTH);
        byte[] proof = Arrays.copyOfRange(payload, HELLO_LENGTH, payload.length);
        return MessageDigest.isEqual(mac.doFinal(), proof) ? Arrays.copyOf(payload, HELLO_LENGTH) : null;
    }
}
