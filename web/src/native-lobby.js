import {NATIVE_GIFT_LAYOUT,NATIVE_MEMO_LAYOUT} from './native-ui-layout.js';

const MAILBOX_BADGES = [
  {kind:'gift',count:'unreadGifts',label:'Unread gifts',texture:NATIVE_GIFT_LAYOUT.unreadGiftTexture,rect:NATIVE_GIFT_LAYOUT.unreadBadgeRect},
  {kind:'memo',count:'unreadMemos',label:'Unread memos',texture:NATIVE_MEMO_LAYOUT.unreadMemoTexture,rect:NATIVE_MEMO_LAYOUT.unreadBadgeRect},
];

export function updateLobbyMailboxBadges(stage,game,source,onOpen){
  for(const {kind,count,label,texture,rect} of MAILBOX_BADGES){
    const id='lobby-unread-'+kind;
    const existing=stage.querySelector('#'+id);
    if(!(game?.[count]>0)){
      existing?.remove();
      continue;
    }
    if(existing)continue;
    const asset=source(texture);
    if(!asset)continue;
    const [left,top,right,bottom]=rect;
    const badge=stage.ownerDocument.createElement('button');
    badge.type='button';
    badge.id=id;
    badge.className='lobby-unread-badge';
    badge.setAttribute('aria-label',label);
    const frameWidth=asset.width/2;
    Object.assign(badge.style,{left:left+'px',top:top+'px',width:(right-left+1)+'px',height:(bottom-top+1)+'px',
      backgroundImage:`url("${asset.url}")`});
    badge.style.setProperty('--unread-second-frame',-frameWidth+'px');
    badge.onclick=()=>onOpen(kind);
    stage.append(badge);
  }
}

export function nativeChatRecipientTarget(value,everyone){
  const name=value?.trim();
  if(!name)return null;
  const label=name.toLowerCase();
  return label===everyone.toLowerCase()||label==='all'||label==='to everyone'?null:name;
}

const LOBBY_SELECTION_KEEP_SELECTOR='.player-item,.lobby-context-menu,#lobby-guild-buttons,.ui-modal,[data-preserve-player-selection],#chat-entry,#chat-recipient,.chat-recipient,.chat-recipient-menu';
export function shouldClearLobbyPlayerSelection(target){
  if(!target||typeof target.closest!=='function')return true;
  return !target.closest(LOBBY_SELECTION_KEEP_SELECTOR);
}

export function nativeListboxThumbTop(layout,scrollTop,maxScroll){
  const [,start,,end]=layout.scrollBarArea;
  return maxScroll>0?Math.trunc(start+(end-start)*Math.min(maxScroll,Math.max(0,scrollTop))/maxScroll):layout.scrollBar[1];
}

export function updateNativeListbox(list,entries,render,{stickToBottom=false,selectedKey=''}={}){
  const signature=JSON.stringify({entries,selectedKey});
  if(list.dataset.entries===signature)return;
  const previousTop=list.scrollTop;
  const atEnd=list.scrollHeight-list.clientHeight-previousTop<=2;
  list.replaceChildren(...entries.map(render));
  list.dataset.entries=signature;
  list.scrollTop=stickToBottom&&atEnd?list.scrollHeight:previousTop;
  list.syncScrollbar();
}

export function attachNativeListboxScrollbar(list,layout,createButton){
  function button(rect,texture,label,callback){
    return createButton({rect,draw:rect.slice(0,2),pieces:[4,1],texture:`data/ui/ui_${texture}.tga`},callback, label);
  }
  const rowHeight=layout.itemSize[1];
  const max=()=>Math.max(0,list.scrollHeight-list.clientHeight);
  const up=button(layout.scrollUp,'001','Scroll up',()=>scroll(-rowHeight));
  const down=button(layout.scrollDown,'002','Scroll down',()=>scroll(rowHeight));
  const thumb=button(layout.scrollBar,'003','Scroll position',null);
  thumb.classList.add('native-listbox-thumb');
  thumb.setAttribute('role','scrollbar');
  thumb.setAttribute('aria-controls',list.id);
  thumb.setAttribute('aria-orientation','vertical');
  thumb.setAttribute('aria-valuemin','0');
  const [,start,,end]=layout.scrollBarArea;
  list.syncScrollbar=()=>{
    const limit=max(),top=list.scrollTop;
    thumb.style.top=nativeListboxThumbTop(layout,top,limit)+'px';
    thumb.setAttribute('aria-valuemax',String(limit));
    thumb.setAttribute('aria-valuenow',String(Math.round(top)));
    up.setDisabled(top<=0);
    down.setDisabled(top>=limit);
  };
  function scroll(delta){
    list.scrollTop=Math.min(max(),Math.max(0,list.scrollTop+delta));
    list.syncScrollbar();
  }
  list.addEventListener('scroll',list.syncScrollbar);
  for(const control of [list,up,down,thumb])control.addEventListener('wheel',event=>{
    if(!event.deltaY)return;
    event.preventDefault();
    scroll(Math.sign(event.deltaY)*rowHeight);
  },{passive:false});
  let drag=null;
  thumb.addEventListener('pointerdown',event=>{
    if(event.button!==0||!max())return;
    drag={id:event.pointerId,y:event.clientY,top:list.scrollTop,scale:thumb.getBoundingClientRect().height/thumb.offsetHeight};
    thumb.setPointerCapture(event.pointerId);
  });
  thumb.addEventListener('pointermove',event=>{
    if(drag?.id!==event.pointerId||!drag.scale)return;
    scroll(drag.top+(event.clientY-drag.y)*max()/((end-start)*drag.scale)-list.scrollTop);
  });
  thumb.addEventListener('lostpointercapture',()=>{drag=null;});
  thumb.addEventListener('keydown',event=>{
    const delta={ArrowUp:-rowHeight,ArrowDown:rowHeight,PageUp:-list.clientHeight,PageDown:list.clientHeight,Home:-max(),End:max()}[event.key];
    if(delta===undefined)return;
    event.preventDefault();
    scroll(delta);
  });
}

