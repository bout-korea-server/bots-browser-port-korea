import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  createNativePeerProtection, decodeAuxRelayBatch, encodeAuxRelayBatch, packNativeUdpBatch, unpackNativeUdpBatch,
} from '../server/native-wire.mjs';

const fixture=JSON.parse(readFileSync(new URL('./fixtures/native-peer-protection.json',import.meta.url)));
const key=Buffer.from(fixture.keyHex,'hex');
const protection=createNativePeerProtection(key);

test('protected UDP and auxiliary batches match native x86 fixtures',()=>{
  for(const sample of fixture.samples){
    const packets=sample.packets.map(hex=>Buffer.from(hex,'hex'));
    const compressed=Buffer.from(sample.compressedHex,'hex');
    const body=Buffer.from(sample.protectedHex,'hex');
    const padding=Buffer.from(sample.paddingHex,'hex');
    const options={protection,counter:sample.counter};
    assert.deepEqual(protection.unprotect(body),{compressed,counter:sample.counter});
    assert.deepEqual(protection.protect(compressed,{counter:sample.counter,padding}),body);
    const header=Buffer.alloc(4);
    header.writeUInt16LE(packets.length,0);
    header.writeUInt16LE(body.length,2);
    assert.deepEqual(unpackNativeUdpBatch(Buffer.concat([header,body]),options),packets);

    // zlib versions can produce different compressed streams for the same packets.
    const batch=packNativeUdpBatch(packets,options);
    assert.deepEqual(protection.unprotect(batch.subarray(4)).compressed,packNativeUdpBatch(packets).subarray(4));
    assert.deepEqual(unpackNativeUdpBatch(batch,options),packets);
    const aux=encodeAuxRelayBatch(packets,{...options,auxId:42,slot:1,roomKey:10001});
    assert.equal(aux.readUInt16LE(2),aux.length-4);
    assert.equal(aux.readUInt16LE(14),batch.length-4);
    assert.deepEqual(decodeAuxRelayBatch(aux,options).packets,packets);
  }
});

test('protected batches reject an incomplete block, corrupted ciphertext, and an incorrect key',()=>{
  const body=Buffer.from(fixture.samples.at(-1).protectedHex,'hex');
  assert.throws(()=>protection.unprotect(body.subarray(0,-1)),/protected length/);
  const corrupted=Buffer.from(body);
  corrupted[0]^=1;
  assert.throws(()=>protection.unprotect(corrupted),/checksum/);
  const otherKey=Buffer.from(key);
  otherKey[0]^=1;
  assert.throws(()=>createNativePeerProtection(otherKey).unprotect(body),/trailer/);
});
