const pixelImages=new Map();

export function loadPixelImage(url){
  if(!pixelImages.has(url)){
    const image=new Image();
    image.src=url;
    pixelImages.set(url,image.decode().then(()=>image).catch(error=>{
      pixelImages.delete(url);
      throw error;
    }));
  }
  return pixelImages.get(url);
}

export function paintSpriteFrame(canvas,image,width,height,columns,rows,frame){
  canvas.width=width;
  canvas.height=height;
  const sourceWidth=image.naturalWidth/columns,sourceHeight=image.naturalHeight/rows;
  const ctx=canvas.getContext('2d');
  ctx.imageSmoothingEnabled=true;
  ctx.drawImage(image,frame%columns*sourceWidth,Math.floor(frame/columns)*sourceHeight,
    sourceWidth,sourceHeight,0,0,width,height);
}

