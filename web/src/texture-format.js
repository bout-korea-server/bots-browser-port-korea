// Auto chooses High on the web. Low selects the shipped 2/3 variants.
export function nativeTextureQualityPath(path, graphicTexture=0){
  if(Number(graphicTexture)!==2||!/\.[bovf][a-z0-9][01]$/i.test(path))return path;
  return path.slice(0,-1)+(path.endsWith('0')?'2':'3');
}

export async function fetchNativeTexture(path, graphicTexture, {fetcher=fetch,signal}={}){
  const selected=nativeTextureQualityPath(path,graphicTexture);
  const fetchPath=asset=>fetcher('/asset?path='+encodeURIComponent(asset),{signal});
  const response=await fetchPath(selected);
  return response.status===404&&selected!==path?fetchPath(path):response;
}

/** Identify original client image containers independently of material/quality suffixes. */
export function detectTextureFormat(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'JPEG';
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length >= png.length && png.every((value, i) => bytes[i] === value)) return 'PNG';
  if (bytes.length >= 4 && bytes[0] === 0x44 && bytes[1] === 0x44 && bytes[2] === 0x53 && bytes[3] === 0x20) return 'DDS';
  if (bytes.length >= 18 && [1, 2, 3, 9, 10, 11].includes(bytes[2]) && [8, 16, 24, 32].includes(bytes[16]) && (bytes[12] || bytes[13]) && (bytes[14] || bytes[15])) return 'TGA';
  throw new Error('Unsupported or invalid texture header');
}
