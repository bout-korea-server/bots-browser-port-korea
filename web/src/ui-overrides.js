// Validated overrides are presentation-only, shared by the local editor and client.
export const UI_SCREENS=['login','world','channels','create','lobby','room','shop','myinfo','trade','sector'];
export const uiKey=(layout,section,index)=>JSON.stringify([layout,section,index]);
export function applyUiOverrides(manifest,profile={}){
  for(const [id,change] of Object.entries(profile.positions??{})){
    try{
      const [layout,section,index]=JSON.parse(id);
      const row=manifest.layouts[layout]?.sections[section]?.[index];
      if(!row?.rect||!Array.isArray(row.rect)||row.rect.length!==4)continue;
      const dx=change.x-row.rect[0],dy=change.y-row.rect[1];
      row.rect=row.rect.map((n,i)=>n+(i%2?dy:dx));
      if(change.w&&change.h){row.rect[2]=row.rect[0]+change.w;row.rect[3]=row.rect[1]+change.h;row.uiResize=true;}
      if(Array.isArray(row.draw))row.draw=row.draw.map((n,i)=>n+(i%2?dy:dx));
      if(change.texture&&manifest.images[change.texture])row.texture=change.texture;if(change.textureData)row.uiImage=change.textureData;
    }catch{}
  }
  return manifest;
}
export function validateUiProfile(input,manifest){
  const out={serverName:'',positions:{},backgrounds:{},strings:{},extras:[],fontSize:11};
  if(Number.isFinite(input?.fontSize))out.fontSize=Math.min(14,Math.max(9,Math.round(input.fontSize)));
  if(!input||typeof input!=='object')throw new Error('잘못된 설정');
  if(typeof input.serverName==='string')out.serverName=input.serverName.slice(0,60);
  let imageBudget=0;
  for(const [key,val] of Object.entries(input.positions??{})){
    if(Object.keys(out.positions).length>=5000)throw Error('항목이 너무 많습니다.');
    let ids;try{ids=JSON.parse(key);}catch{continue;}
    if(!Array.isArray(ids)||ids.length!==3)continue;
    const [l,s,i]=ids;
    if(typeof l!=='string'||typeof s!=='string'||!Number.isInteger(i)||!Object.hasOwn(manifest.layouts,l))continue;
    const sections=manifest.layouts[l].sections;
    if(!Object.hasOwn(sections,s))continue;
    const row=sections[s]?.[i];if(!Array.isArray(row?.rect)||row.rect.length!==4)continue;
    if(!Number.isFinite(val?.x)||!Number.isFinite(val?.y))continue;
    const x=Math.round(val.x),y=Math.round(val.y);
    if(x< -400||x>1200||y< -200||y>800)continue;
    const entry={x,y};
    if(Number.isFinite(val.w)&&Number.isFinite(val.h)){entry.w=Math.min(800,Math.max(4,Math.round(val.w)));entry.h=Math.min(600,Math.max(4,Math.round(val.h)));}
    if(typeof val.texture==='string'&&Object.hasOwn(manifest.images,val.texture))entry.texture=val.texture;
    if(typeof val.textureData==='string'&&/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(val.textureData)&&val.textureData.length<=240000&&imageBudget+val.textureData.length<=600000){entry.textureData=val.textureData;imageBudget+=val.textureData.length;}
    out.positions[key]=entry;
  }
  for(const screen of UI_SCREENS){const key=input.backgrounds?.[screen];if(typeof key==='string'&&Object.hasOwn(manifest.images,key))out.backgrounds[screen]=key;}
  for(const [id,value] of Object.entries(input.strings??{})){
    if(Object.hasOwn(manifest.strings,id)&&typeof value==='string')out.strings[id]=value.slice(0,1000);
  }
  for(const item of Array.isArray(input.extras)?input.extras.slice(0,40):[]){
    if(!UI_SCREENS.includes(item?.screen))continue;
    if(![item.x,item.y,item.w,item.h].every(Number.isFinite))continue;
    const entry={screen:item.screen,x:Math.max(0,Math.min(795,Math.round(item.x))),y:Math.max(0,Math.min(595,Math.round(item.y))),w:Math.max(5,Math.min(800,Math.round(item.w))),h:Math.max(5,Math.min(600,Math.round(item.h))),label:String(item.label??'').slice(0,80),action:UI_EXTRA_ACTIONS.includes(item.action)?item.action:'none'};
    entry.w=Math.min(entry.w,800-entry.x);entry.h=Math.min(entry.h,600-entry.y);
    if(entry.screen==='sector'&&entry.action!=='fullscreen')entry.action='none';
    if(typeof item.map==='string'&&/^([0-3]):[0-9]{1,5}$/.test(item.map))entry.map=item.map;
    if(typeof item.image==='string'&&Object.hasOwn(manifest.images,item.image))entry.image=item.image;
    if(typeof item.image==='string'&&/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(item.image)&&item.image.length<=240000&&imageBudget+item.image.length<=600000){entry.image=item.image;imageBudget+=item.image.length;}
    out.extras.push(entry);
  }
  return out;
}

export const UI_SCREEN_LAYOUT={login:'login',world:'mainserver',channels:'serverselect',create:'login',lobby:'lobby',room:'battleroom',shop:'shop',myinfo:'myinfo',trade:'trade',sector:'playtext_01'};
export const UI_SCREEN_LABEL={login:'로그인',world:'서버 선택',channels:'채널 선택',create:'캐릭터 생성',lobby:'로비',room:'게임방',shop:'상점',myinfo:'캐릭터 정보',trade:'거래',sector:'인게임 / 맵'};
export const UI_SCREEN_BACKGROUND={login:'data/ui/ui_100.tga',world:'data/ui/ui_130.tga',channels:'data/ui/ui_130.tga',create:'data/ui/ui_130.tga',lobby:'data/ui/ui_200.tga',room:'data/ui/ui_300.tga',shop:'data/ui/ui_400.tga',myinfo:'data/ui/ui_700.tga'};
export const UI_EXTRA_ACTIONS=['none','fullscreen','options','channels','lobby','shop','myinfo'];
export function knownUiAction(layout,name){
 if(layout==='login'&&name==='Connection')return '로그인 인증 → 서버 선택';
 if(layout==='mainserver'&&name==='Server1')return '서버 선택 → 채널 목록';
 if(layout==='serverselect'&&/^Server\d+$/.test(name))return '채널 접속 → 캐릭터 생성 또는 로비';
 if(/CreateGame/.test(name))return '방 생성 창 → 서버 방 생성';
 if(/QuickJoin/.test(name))return '랜덤 방 입장 요청';
 if(layout==='battleroom'&&name==='StartGame')return '게임 시작 요청 → 인게임';
 if(layout==='battleroom'&&name==='Ready')return '서버 준비 상태 변경';
 return ({Shop:'상점 이동',MyInfo:'캐릭터 정보 이동',Option:'설정 대화상자',Exit:'현재 화면 나가기',Team:'팀 변경 요청',Buy:'구매 확인',Gift:'선물 창',Trade:'거래 창',Memo:'메모 창',Sell:'판매 요청'})[name]??'기존 코드에 연결된 동작 (직접 변경하지 않음)';
}
