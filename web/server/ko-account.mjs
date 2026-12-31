// The legacy account protocol and SQL tables use ASCII account identifiers.
// Keep the native identifier stable; expose Korean IDs at the browser gateway.
import {createHash} from 'node:crypto';
import {ProtocolError} from './legacy-protocol.mjs';
const fail=message=>{throw new ProtocolError('INVALID_INPUT',message);};
const aliasPrefix='k0_';
const aliasPattern=/^k0_[a-f0-9]{17}$/i;
export function koreanAccountCredentials(username,password,{register=false}={}){
 if(typeof username!=='string'||typeof password!=='string')return fail('아이디와 비밀번호를 입력해 주세요.');
 const displayUsername=username.trim().normalize('NFC');
 const hangul=/[가-힣]/u.test(displayUsername);
 if(hangul){
  if(!/^[A-Za-z0-9_가-힣]{3,20}$/u.test(displayUsername))return fail('아이디는 한글, 영문, 숫자, 밑줄 3~20글자입니다.');
  username=aliasPrefix+createHash('sha256').update('bots-ko-id-v1\0').update(displayUsername.toLowerCase()).digest('hex').slice(0,17);
 }else{
  username=displayUsername;
  if(register&&aliasPattern.test(username))return fail('사용할 수 없는 아이디 형식입니다.');
 }
 if(/[가-힣]/u.test(password)){
  if(password.length<(register?3:1)||password.length>32||!/^[\x20-\x7e가-힣]+$/u.test(password))return fail('비밀번호는 한글, 영문, 숫자, 기호 3~32글자입니다.');
  // Password derivation is only a wire encoding. The normal server password hash remains active.
  password=createHash('sha256').update('bots-ko-password-v1\0').update(password,'utf8').digest('hex').slice(0,32);
 }
 return {username,password,displayUsername};
}
