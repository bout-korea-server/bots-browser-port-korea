// Decode original BC1/BC3 textures to RGBA when source files have no safe GPU mip chain.
export function decodeDdsRgba(buffer){
 const b=buffer instanceof Uint8Array?buffer:new Uint8Array(buffer),v=new DataView(b.buffer,b.byteOffset,b.byteLength);
 if(b.length<128||v.getUint32(0,true)!==0x20534444||v.getUint32(4,true)!==124)throw Error('Invalid DDS');
 const h=v.getUint32(12,true),w=v.getUint32(16,true),fourcc=String.fromCharCode(...b.subarray(84,88));
 if(!w||!h||w>4096||h>4096||!['DXT1','DXT3','DXT5'].includes(fourcc))throw Error('Unsupported DDS');
 const blockSize=fourcc==='DXT1'?8:16,cols=Math.ceil(w/4),rows=Math.ceil(h/4);
 if(b.length<128+cols*rows*blockSize)throw Error('Truncated DDS');
 const data=new Uint8Array(w*h*4);
 const rgb=n=>[Math.round((n>>11)*255/31),Math.round(((n>>5)&63)*255/63),Math.round((n&31)*255/31),255];
 for(let by=0;by<rows;by++)for(let bx=0;bx<cols;bx++){
  const p=128+(by*cols+bx)*blockSize,c=p+(blockSize===16?8:0),a=v.getUint16(c,true),d=v.getUint16(c+2,true),palette=[rgb(a),rgb(d)];
  const mix=(x,y,f,g)=>x.map((n,i)=>Math.round((n*f+y[i]*g)/(f+g)));
  if(a>d||fourcc!=='DXT1')palette.push(mix(palette[0],palette[1],2,1),mix(palette[0],palette[1],1,2));
  else palette.push(mix(palette[0],palette[1],1,1),[0,0,0,0]);
  const bits=v.getUint32(c+4,true);
  let alphas=null,alphaBits=0;
  if(fourcc==='DXT5'){
   const a0=b[p],a1=b[p+1];alphas=[a0,a1];
   if(a0>a1)for(let i=1;i<=6;i++)alphas.push(Math.floor(((7-i)*a0+i*a1)/7));
   else{for(let i=1;i<=4;i++)alphas.push(Math.floor(((5-i)*a0+i*a1)/5));alphas.push(0,255);}
   for(let i=0;i<6;i++)alphaBits+=b[p+2+i]*2**(8*i);
  }
  for(let i=0;i<16;i++){
   const x=bx*4+(i%4),y=by*4+(i>>2);if(x>=w||y>=h)continue;
   const rgba=palette[(bits>>>(2*i))&3],j=(y*w+x)*4;data.set(rgba,j);
   if(fourcc==='DXT5')data[j+3]=alphas[Math.floor(alphaBits/2**(3*i))%8];
   else if(fourcc==='DXT3')data[j+3]=((b[p+(i>>1)]>>((i&1)*4))&15)*17;
  }
 }
 return {data,width:w,height:h};
}
