import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';

export const EVENT_PAGE_LIMIT = 64 * 1024;
export const EVENT_PAGE_CSP = "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'";
const defaultFile = fileURLToPath(new URL('../../runtime/state/events.html',import.meta.url));
const defaultMarketFile = fileURLToPath(new URL('../../runtime/state/market.html',import.meta.url));
export const DEFAULT_EVENT_PAGE = `<main>
  <h1>BOTS Events</h1>
  <p>No events are currently posted.</p>
</main>
`;
export const DEFAULT_MARKET_PAGE = `<main style="font-family:Arial,sans-serif;padding:16px 20px;color:#1b1522;line-height:1.5">
  <h1 style="margin:0 0 10px;font-size:18px;color:#2b1b44">마켓</h1>
  <p>아래 버튼에서 현재 서버의 상점, 플레이어 거래, 선물함을 열 수 있습니다.</p>
  <p>외부 거래 게시판과 자동 판매 등록은 지원하지 않습니다.</p>
</main>`;
 
export async function readMarketPage(file=defaultMarketFile) {
  try { return await fs.readFile(file,'utf8'); }
  catch(error) {
    if(error.code==='ENOENT')return DEFAULT_MARKET_PAGE;
    throw error;
  }
}

export async function saveMarketPage(html,file=defaultMarketFile) {
  return saveEventPage(html,file);
}

export async function readEventPage(file=defaultFile) {
  try { return await fs.readFile(file,'utf8'); }
  catch(error) {
    if(error.code==='ENOENT')return DEFAULT_EVENT_PAGE;
    throw error;
  }
}

export async function saveEventPage(html,file=defaultFile) {
  if(typeof html!=='string'||Buffer.byteLength(html,'utf8')>EVENT_PAGE_LIMIT)
    throw new RangeError('Enter HTML up to 64 KiB.');
  await fs.mkdir(path.dirname(file),{recursive:true});
  const temporary=file+'.'+randomUUID()+'.tmp';
  try {
    await fs.writeFile(temporary,html,{flag:'wx'});
    await fs.rename(temporary,file);
  } finally {
    await fs.rm(temporary,{force:true});
  }
  return html;
}
