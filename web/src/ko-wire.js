// CP949 wire text, with ASCII unchanged. Java transports bytes in ISO-8859-1 strings.
import {encodeCp949,decodeCp949} from './native-name-validation.js';
function printableChatBytes(value){
  if(typeof value!=='string'||!value.trim()||/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(value))return null;
  try{return encodeCp949(value.normalize('NFC'));}catch{return null;}
}
export function isChatText(value,limit){
  const bytes=printableChatBytes(value);return bytes!==null&&bytes.length<=limit;
}
// Variable-size chat packets count visible characters, not legacy fixed-field bytes.
export function isChatMessageText(value,limit){
  const bytes=printableChatBytes(value);
  return bytes!==null&&[...value.normalize('NFC')].length<=limit&&bytes.length<=limit*2;
}
export function encodeChatText(value){return encodeCp949(String(value).normalize('NFC'));}
export function decodeChatText(bytes){
  const end=bytes.indexOf(0);return decodeCp949(end<0?bytes:bytes.subarray(0,end));
}
