// Keep native logical HUD coordinates; constrain physical GPU allocation.
export function safePixelRatio(renderer,width,height,requested){
  const gl=renderer.getContext?.();
  const max=gl?.getParameter?.(gl.MAX_RENDERBUFFER_SIZE)||4096;
  const budget=16777216;
  return Math.max(0.1,Math.min(Number.isFinite(requested)?requested:1,8,max/width,max/height,Math.sqrt(budget/(width*height))));
}
export function wideLogicalWidth(shellWidth,stageWidth){
  if(!(shellWidth>0&&stageWidth>0))return 800;
  return Math.max(800,Math.min(3200,Math.floor(800*shellWidth/stageWidth)));
}
export function trackWebGLResolution(renderer,width,height,{layout=null,maxRatio=null,deferToFrame=false}={}){
  const canvas=renderer.domElement;
  const stage=canvas.closest?.('.stage');
  const view=canvas.ownerDocument?.defaultView??globalThis.window;
  let signature='',pending=0,disposed=false,dirty=false,previousW=null,previousH=null,previousRatio=null;
  function resize(){
    pending=0;dirty=false;if(disposed||renderer.getContext?.()?.isContextLost?.())return;
    const bounds=canvas.getBoundingClientRect?.();
    if(!bounds?.width||!bounds?.height)return;
    const dimensions=layout?.()??{width,height};
    const w=dimensions.width,h=dimensions.height;
    const scale=stage?.getBoundingClientRect?.().height/600||bounds.height/height;
    const ratio=safePixelRatio(renderer,w,h,Math.min(scale*(view?.devicePixelRatio??1),maxRatio?.()??Infinity));
    const key=w+'|'+h+'|'+ratio;
    if(key===signature)return;
    signature=key;
    // setPixelRatio already reallocates the backing buffer at its current size.
    if(previousRatio!==ratio)renderer.setPixelRatio(ratio);
    if(previousW!==w||previousH!==h)renderer.setSize?.(w,h,false);
    previousW=w;previousH=h;previousRatio=ratio;
    renderer.setViewport?.(0,0,w,h);
    renderer.setScissorTest?.(false);
    dimensions.apply?.();
  }
  function schedule(){if(disposed)return;if(deferToFrame){dirty=true;return;}if(pending)return;if(view?.requestAnimationFrame)pending=view.requestAnimationFrame(resize);else resize();}
  function restore(){signature='';previousW=previousH=previousRatio=null;schedule();}
  resize();
  stage?.addEventListener('stage-fit',schedule);
  view?.addEventListener?.('resize',schedule);
  canvas.addEventListener?.('webglcontextrestored',restore);
  const dispose=()=>{disposed=true;if(pending)view?.cancelAnimationFrame?.(pending);stage?.removeEventListener('stage-fit',schedule);view?.removeEventListener?.('resize',schedule);canvas.removeEventListener?.('webglcontextrestored',restore);};
  dispose.flush=()=>{if(dirty&&!disposed)resize();};
  return dispose;
}

// Retain authored image data and improve filtering without inventing high-res assets.
// Compressed images can only sample a mip chain if every authored level exists.
export function configureModelTextureSampling(texture,renderer,filters){
  texture.magFilter=filters.LinearFilter;
  const width=Number(texture.image?.width??texture.mipmaps?.[0]?.width??0);
  const height=Number(texture.image?.height??texture.mipmaps?.[0]?.height??0);
  if(texture.isCompressedTexture){
    const required=width>0&&height>0?1+Math.floor(Math.log2(Math.max(width,height))):Infinity;
    texture.generateMipmaps=false;
    texture.minFilter=(texture.mipmaps?.length??0)>=required?filters.LinearMipmapLinearFilter:filters.LinearFilter;
  }else if(width>0&&height>0){
    texture.generateMipmaps=true;
    texture.minFilter=filters.LinearMipmapLinearFilter;
  }else{texture.minFilter=filters.LinearFilter;texture.generateMipmaps=false;}
  const supported=renderer?.capabilities?.getMaxAnisotropy?.()??1;
  texture.anisotropy=Math.max(1,Math.min(16,supported));
  texture.needsUpdate=true;
  return texture;
}
export function preferGraphicsAntialias(device=globalThis.navigator){
  return (device?.deviceMemory??4)>=4&&(device?.hardwareConcurrency??4)>=4;
}
