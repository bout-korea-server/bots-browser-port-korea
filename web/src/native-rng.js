// MSVC CRT linear congruential generator used by Bots/bots.exe (_rand at 0x771460).
// Update rule: state = (state * 0x343fd + 0x269ec3) mod 2^32; result = (state >>> 16) & 0x7fff.
export const CRT_RAND_MULTIPLIER=0x343fd;
export const CRT_RAND_INCREMENT=0x269ec3;
export const CRT_RAND_MAX=0x7fff;

export function nativeCrtNextState(state){
  return (Math.imul(state>>>0,CRT_RAND_MULTIPLIER)+CRT_RAND_INCREMENT)>>>0;
}

export function createNativeCrtRng(initialSeed=1){
  let state=(initialSeed>>>0);
  const nextInt=()=>{
    state=nativeCrtNextState(state);
    return (state>>>16)&CRT_RAND_MAX;
  };
  const nextMod=modulus=>{
    if(!Number.isInteger(modulus)||modulus<=0)throw Error('Invalid CRT RNG modulus');
    return nextInt()%modulus;
  };
  const random=()=>nextInt()/(CRT_RAND_MAX+1);
  random.nextInt=nextInt;
  random.nextMod=nextMod;
  random.seed=value=>{state=(value>>>0);};
  Object.defineProperty(random,'state',{get:()=>state,set:value=>{state=(value>>>0);}});
  return random;
}

export function nativeRandMod(random,modulus){
  if(!Number.isInteger(modulus)||modulus<=0)throw Error('Invalid RNG modulus');
  if(typeof random?.nextMod==='function')return random.nextMod(modulus);
  if(typeof random?.nextInt==='function')return random.nextInt()%modulus;
  return Math.floor((typeof random==='function'?random():Math.random())*modulus);
}

export function nativeRandInt(random,max=CRT_RAND_MAX){
  if(typeof random?.nextInt==='function')return random.nextInt();
  return Math.floor((typeof random==='function'?random():Math.random())*(max+1));
}
