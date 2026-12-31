import {randomBytes} from 'node:crypto';

// The two standard SEED substitution boxes. SS2/SS3 rotate SS0/SS1 by 16 bits.
const s0=Buffer.from(
  'qYXW01QdrCVdQxgeUfzKYyhEIJ3g4sgXpY8De7sT0u5wjD+oMt32dOyVC1dcW70BJBxzmBDM8tks53KDm9GGyWBQo+sNtp5Pt1rGeKYSr9Vhw7RBUn2NCB+ZABkEU/fh/XYvJ7CLDquibpNNaXwJCr/v88WHFP5k3i5LGgYha2YC9ZKKDLN+0HpHluUmgK3foTA3rjYVIjj0p0VMgemElzXLzjxxEceJdfva+JRZgsT/STlnwM/XuA+OQiORbNukNPFIwm89LUC+PrzBqrpOVTvcaH+c2EpWd6DtRrUrZfrjubGfXvnmsjHqbV/k8M2IFjpY1GIpBzPoGwV5kGoqmg==','base64');
const s1=Buffer.from(
  'OOgtps/es7ivYFXHRG9rW8NiM7UpoOKn05ERBhy8NkvviGyoF8QW9MJF4dY/PY6YKE72PqX5Dd/YK2Z6Jy/xckLUQcBzZ6yL962AH8osqjTSC+7pXZQY+FeuCMUTzYa5/33BMfWKarHRINcCIgRocQfbnZlhvuZZ3VGQ3Jqjq9CBD0ca4+yNv5Z7XKKhYyNNyJ6cOgwuum6fWvKS80l4zBX7cHV/NRADZG3GdNW06gl2Gf5AEuC9BfoB8CpeqVZDhRSJm7DlSHmX/B6CIYwbX3dUsh0lTwBG7VhS637ayf0wlWU8tuS7fA5QOSYyhGmTN+ckpMtTCofZTIOPzjtKtw==','base64');
const ss0=Uint32Array.from(s0,s=>((s&0x3f)<<24)|((s&0xcf)<<16)|((s&0xf3)<<8)|(s&0xfc));
const ss1=Uint32Array.from(s1,s=>((s&0xfc)<<24)|((s&0x3f)<<16)|((s&0xcf)<<8)|(s&0xf3));
const rotate16=word=>(word<<16)|(word>>>16);
const ss2=Uint32Array.from(ss0,rotate16);
const ss3=Uint32Array.from(ss1,rotate16);

function substitute(word){
  return (ss0[word&255]^ss1[(word>>>8)&255]^ss2[(word>>>16)&255]^ss3[word>>>24])>>>0;
}

function expandKey(key){
  let a=key.readUInt32BE(0),b=key.readUInt32BE(4),c=key.readUInt32BE(8),d=key.readUInt32BE(12);
  let constant=0x9e3779b9;
  const keys=new Uint32Array(32);
  for(let round=0;round<16;round++){
    keys[round*2]=substitute(a+c-constant);
    keys[round*2+1]=substitute(b-d+constant);
    if(round%2===0){
      const rotatedA=(a>>>8)|(b<<24);
      b=((b>>>8)|(a<<24))>>>0;
      a=rotatedA>>>0;
    }else{
      const rotatedC=(c<<8)|(d>>>24);
      d=((d<<8)|(c>>>24))>>>0;
      c=rotatedC>>>0;
    }
    constant=((constant<<1)|(constant>>>31))>>>0;
  }
  return keys;
}

function transformBlocks(buffer,keys,reverse){
  for(let offset=0;offset<buffer.length;offset+=16){
    let left0=buffer.readUInt32BE(offset),left1=buffer.readUInt32BE(offset+4);
    let right0=buffer.readUInt32BE(offset+8),right1=buffer.readUInt32BE(offset+12);
    for(let round=0;round<16;round++){
      const keyIndex=(reverse?15-round:round)*2;
      const keyed0=right0^keys[keyIndex],keyed1=right1^keys[keyIndex+1];
      // 70da48 adds the second keyed word after the first substitution.
      const mixed=substitute(keyed0^keyed1);
      const upper=substitute(keyed1+mixed);
      const lower=substitute(upper+mixed);
      const next0=left0^lower,next1=left1^(upper+lower);
      left0=right0;left1=right1;
      right0=next0;right1=next1;
    }
    buffer.writeUInt32BE(right0>>>0,offset);
    buffer.writeUInt32BE(right1>>>0,offset+4);
    buffer.writeUInt32BE(left0>>>0,offset+8);
    buffer.writeUInt32BE(left1>>>0,offset+12);
  }
}

const crcTable=Uint32Array.from({length:256},(_,byte)=>{
  let crc=byte;
  for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);
  return crc;
});
function crc32(bytes){
  let crc=0xffffffff;
  for(const byte of bytes)crc=(crc>>>8)^crcTable[(crc^byte)&255];
  return (~crc)>>>0;
}

const BLOCK_SIZE=16,MARKER=0x56;
const paddingLength=length=>BLOCK_SIZE-(length%BLOCK_SIZE);

export function createNativePeerProtection(key){
  if(!(key instanceof Uint8Array)||key.length!==BLOCK_SIZE)throw new TypeError('Expected a 16-byte native peer key');
  const keys=expandKey(Buffer.from(key));
  return {
    // The sender passes the counter value that will be written in the trailer.
    protect(compressed,{counter,padding}={}){
      if(!Number.isInteger(counter)||counter<0||counter>0xffffffff)throw new RangeError('Invalid native peer counter');
      const padLength=paddingLength(compressed.length);
      const pad=padding??randomBytes(padLength);
      if(pad.length!==padLength)throw new RangeError('Invalid native peer padding length');
      const trailer=Buffer.alloc(BLOCK_SIZE);
      trailer.writeUInt32BE(counter,0);
      trailer.writeUInt32BE(compressed.length,8);
      trailer.writeUInt32BE(MARKER,12);
      const body=Buffer.concat([compressed,pad,trailer]);
      const footerOffset=compressed.length+padLength;
      body.writeUInt32BE(crc32(body.subarray(0,footerOffset+4)),footerOffset+4);
      transformBlocks(body,keys,false);
      return body;
    },
    unprotect(bytes){
      if(bytes.length<2*BLOCK_SIZE||bytes.length%BLOCK_SIZE!==0)throw new RangeError('Invalid native peer protected length');
      const body=Buffer.from(bytes);
      transformBlocks(body,keys,true);
      const footerOffset=body.length-BLOCK_SIZE;
      const length=body.readUInt32BE(footerOffset+8);
      if(body.readUInt32BE(footerOffset+12)!==MARKER||length+paddingLength(length)!==footerOffset)
        throw new RangeError('Invalid native peer trailer');
      if(crc32(body.subarray(0,footerOffset+4))!==body.readUInt32BE(footerOffset+4))
        throw new RangeError('Invalid native peer checksum');
      return {compressed:body.subarray(0,length),counter:body.readUInt32BE(footerOffset)};
    },
  };
}
