export function sectorScreenshotFilename(date=new Date()){
  const pad=value=>String(value).padStart(2,'0');
  const timestamp=[date.getMonth()+1,date.getDate(),date.getHours(),date.getMinutes(),date.getSeconds()];
  return [date.getFullYear(),...timestamp.map(pad)].join('_')+'.jpg';
}

// The WebGL back buffer is only available here, before the browser composites the frame.
export async function captureSectorScreenshot(source,date=new Date(),doc=document,urls=URL){
  const canvas=doc.createElement('canvas');
  canvas.width=source.width;
  canvas.height=source.height;
  const context=canvas.getContext('2d');
  if(!context)throw Error('Screenshot unavailable.');
  context.drawImage(source,0,0);
  const image=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.92));
  if(!image)throw Error('Could not encode the screenshot.');
  const link=doc.createElement('a');
  link.download=sectorScreenshotFilename(date);
  const url=urls.createObjectURL(image);
  try{
    link.href=url;
    link.click();
  }finally{
    // Give the browser time to open the download before revoking the blob URL.
    setTimeout(()=>urls.revokeObjectURL(url),1000);
  }
}
