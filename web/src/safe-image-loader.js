import * as THREE from 'three';
export class SafeImageLoader {
  async loadAsync(url){
    const image=await new THREE.ImageLoader().loadAsync(url);
    const canvas=document.createElement('canvas');
    canvas.width=image.naturalWidth||image.width;canvas.height=image.naturalHeight||image.height;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    if(!ctx)throw Error('Image decoding unavailable');
    ctx.drawImage(image,0,0);
    const {data}=ctx.getImageData(0,0,canvas.width,canvas.height);
    const texture=new THREE.DataTexture(new Uint8Array(data),canvas.width,canvas.height);
    texture.flipY=false;texture.magFilter=THREE.LinearFilter;texture.minFilter=THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps=true;texture.needsUpdate=true;
    return texture;
  }
}
