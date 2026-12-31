import * as THREE from 'three';
import {decodeDdsRgba} from './dds-uncompressed.js';
export class SafeDDSLoader {
 async loadAsync(url){
  const response=await fetch(url);
  if(!response.ok)throw Error('DDS load failed');
  const {data,width,height}=decodeDdsRgba(await response.arrayBuffer());
  const texture=new THREE.DataTexture(data,width,height,THREE.RGBAFormat,THREE.UnsignedByteType);
  texture.minFilter=THREE.LinearMipmapLinearFilter;texture.magFilter=THREE.LinearFilter;
  texture.generateMipmaps=true;texture.flipY=false;texture.needsUpdate=true;
  return texture;
 }
}
