import {koMapMessage} from './ko-world-text.js';
import {koText,koSystemMessage} from './ko-text.js';
import {
  getNativeSectorChatModes,
} from './native-ui-layout.js';
import {attachNativeEditCaret} from './native-edit.js';
import {createUiText} from './ui-text.js';
import {handleMatchChatMacro} from './match-chat-macros.js';
import {
  createWhisperSession,
  parseChatCommand,
  formatWhisperDisplay,
  extractReplyTarget,
  extractBracketSender,
  eqCI,
} from './chat-whisper.js';

// All chat elements share one right-aligned logical 800x600 coordinate grid.
export const V10_SECTOR_CHAT_LAYOUT=Object.freeze({
  totalRect:[430,462,777,570], backgroundRect:[430,462,800,570],
  scrollUp:[779,462,800,483],scrollDown:[779,547,800,568],
  scrollBar:[781,483,798,500],scrollBarArea:[781,483,798,530],
  itemSize:[347,16],
});
const layout=V10_SECTOR_CHAT_LAYOUT;
const [,trackTop,,trackBottom]=layout.scrollBarArea;
const thumbTravel=trackBottom-trackTop;
const rowHeight=layout.itemSize[1];
export const SECTOR_CHAT_INPUT_RECT=Object.freeze([558,574,798,598]);
export const V10_CHAT_MODE_LAYOUT=Object.freeze({
  fieldRect:[430,574,534,598],
  arrow:{rect:[534,574,556,598],draw:[534,575]},
  listRect:[430,474,556,572],maxPage:5,listWidth:126,rowHeight:19,textInset:5
});
export const SECTOR_CHAT_MAX_LENGTH=23;

export function createSectorChat(mount,{onSend,onOpen,onClose,onError,onMessage,onWhisperReceived=null,ownName='',whisperSession=null,inGuild=false,getTargets=null,readMacro=()=>'',isBlockedMessage=null}){
  const session=whisperSession??createWhisperSession();
  const root=document.createElement('section');
  root.className='sector-chat';root.hidden=true;root.setAttribute('aria-label','Sector chat');
  const background=document.createElement('div');background.className='sector-chat-background';
  const history=document.createElement('div');history.className='sector-chat-history';history.id='sector-chat-history';history.setAttribute('role','log');
  const input=document.createElement('input');input.type='text';input.autocomplete='off';input.maxLength=SECTOR_CHAT_MAX_LENGTH;
  input.value='';
  input.className='sector-chat-input';input.hidden=true;input.setAttribute('aria-label','Type a Sector chat message');
  input.addEventListener('input',()=>{
    input.maxLength=input.value.trimStart().startsWith('/')?SECTOR_CHAT_MAX_LENGTH+20:SECTOR_CHAT_MAX_LENGTH;
  });
  function place(node,[left,top,right,bottom]){
    Object.assign(node.style,{left:left+'px',top:top+'px',width:(right-left)+'px',height:(bottom-top)+'px'});
  }
  place(history,layout.totalRect);
  place(background,layout.backgroundRect);
  const entryBackground=document.createElement('div');entryBackground.className='sector-chat-entry-background';place(entryBackground,[430,574,800,598]);
  place(input,SECTOR_CHAT_INPUT_RECT);

  // CPlayChat + 0x398 / + 0x854 ([22. InGame - Chat]): channel dropdown ("All" / "Whisper" / "Guild" + whisper targets)
  const modeLayout=V10_CHAT_MODE_LAYOUT;
  const listModes=()=>{
    const info=getTargets?.()??{};
    const guildActive=typeof info.inGuild==='boolean'?info.inGuild:inGuild;
    const base=getNativeSectorChatModes({inGuild:guildActive}).map(m=>({...m,label:({All:"전체",Whisper:"귓속말",Guild:"길드"})[m.label]??m.label}));
    const seen=new Set(base.map(m=>m.label.toLowerCase()));
    const ownKey=String(ownName??'').trim().toLowerCase();
    const peers=[];
    const addPeer=raw=>{
      const name=String(raw??'').trim(),key=name.toLowerCase();
      if(!name||key===ownKey||seen.has(key))return;
      seen.add(key);
      peers.push({
        id:`whisper:${name}`,
        label:name,
        color:'#4687ff',
        recipient:name,
      });
    };
    for(const partner of session.recentPartners)addPeer(partner);
    for(const name of info.names??[])addPeer(name);
    return [...base,...peers];
  };
  let modes=listModes();
  let selectedMode=modes[0],lastWhisperRecipient=session.lastTarget||null,chatFilter='all';
  const modeRoot=document.createElement('div');
  modeRoot.className='sector-chat-mode';
  const modeField=document.createElement('button');
  modeField.type='button';
  modeField.className='sector-chat-mode-field';
  modeField.setAttribute('aria-expanded','false');
  place(modeField,modeLayout.fieldRect);
  const modeFieldText=createUiText({color:selectedMode.color,valign:'center'});
  modeField.append(modeFieldText.root);

  const modeArrow=document.createElement('button');
  modeArrow.type='button';
  modeArrow.className='sector-chat-mode-arrow';
  modeArrow.setAttribute('aria-label','Choose Sector chat mode');
  place(modeArrow,modeLayout.arrow.rect);
  const modeArrowArt=document.createElement('span');
  place(modeArrowArt,[
    modeLayout.arrow.draw[0]-modeLayout.arrow.rect[0],
    modeLayout.arrow.draw[1]-modeLayout.arrow.rect[1],
    modeLayout.arrow.draw[0]-modeLayout.arrow.rect[0]+21,
    modeLayout.arrow.draw[1]-modeLayout.arrow.rect[1]+21,
  ]);
  modeArrowArt.style.backgroundImage='url(/assets/ui/ui_001.png)';
  modeArrow.append(modeArrowArt);

  const modeMenu=document.createElement('div');
  modeMenu.className='sector-chat-mode-menu';
  modeMenu.hidden=true;
  modeMenu.setAttribute('role','group');
  modeMenu.setAttribute('aria-label','Sector chat modes');

  let modeButtons=[];
  let readyScroll=false;
  const rowMatchesMode=(channel)=>{
    if(channel==='error')return true;
    if(chatFilter==='guild')return channel==='guild';
    if(chatFilter==='whisper')return channel==='whisper';
    return true;
  };
  const syncFilter=()=>{
    for(const row of history.children){
      if(!row.dataset)continue;
      row.hidden=!rowMatchesMode(row.dataset.channel??'all');
    }
    if(readyScroll)syncScrollbar();
  };
  function rebuildModeMenu(){
    modes=listModes();
    const [mLeft,mTop,mRight,mBottom]=modeLayout.listRect;
    const visibleModeRows=Math.min(modeLayout.maxPage,modes.length);
    const modeMenuTop=Math.max(mTop,mBottom-visibleModeRows*modeLayout.rowHeight);
    place(modeMenu,[mLeft,modeMenuTop,mRight,modeMenuTop+visibleModeRows*modeLayout.rowHeight]);
    if(typeof modeMenu.replaceChildren==='function')modeMenu.replaceChildren();
    else if(Array.isArray(modeMenu.children))modeMenu.children.length=0;
    modeButtons=[];
    for(const modeOption of modes){
      const button=document.createElement('button');
      button.type='button';
      button.setAttribute('aria-label',modeOption.label);
      button.style.height=modeLayout.rowHeight+'px';
      const optText=createUiText({color:modeOption.color,valign:'center'});
      optText.draw(modeOption.label,modeLayout.textInset,0,modeLayout.listWidth-modeLayout.textInset,modeLayout.rowHeight,modeOption.color);
      button.append(optText.root);
      button.classList?.toggle('selected',modeOption.id===selectedMode.id);
      button.onclick=()=>{
        if(modeOption.recipient){
          lastWhisperRecipient=modeOption.recipient;
          session.recordPartner(modeOption.recipient,ownName);
          if(chatFilter==='guild')chatFilter='all';
        }else{
          chatFilter=modeOption.id;
        }
        applyMode(modeOption);
        setModeMenuOpen(false);
        if(!input.hidden)input.focus({preventScroll:true});
        else modeField.focus({preventScroll:true});
      };
      modeMenu.append(button);
      modeButtons.push(button);
    }
  }
  function applyMode(next){
    selectedMode=next;
    const [fx,fy,fr,fb]=modeLayout.fieldRect;
    const activeTarget=next.id==='whisper'?(lastWhisperRecipient||session.lastTarget||null):null;
    const shownLabel=activeTarget??next.label;
    modeFieldText.draw(shownLabel,3,0,fr-fx-3,fb-fy,next.color);
    modeField.setAttribute('aria-label',activeTarget?`Chat mode, Whisper to ${activeTarget}`:`Chat mode, ${next.label}`);
    modeButtons.forEach((btn,index)=>btn.classList?.toggle('selected',modes[index]?.id===selectedMode.id));
    syncFilter();
  }
  function selectWhisperTarget(target,openInput=false){
    const clean=String(target??'').trim();
    if(!clean||(ownName&&eqCI(clean,ownName)))return false;
    lastWhisperRecipient=clean;
    session.recordPartner(clean,ownName);
    if(chatFilter==='guild')chatFilter='all';
    applyMode({id:`whisper:${clean}`,label:clean,color:'#4687ff',recipient:clean});
    if(openInput){
      if(input.hidden){onOpen();input.hidden=false;}
      input.focus();
    }
    return true;
  }
  function setModeMenuOpen(open){
    if(open)rebuildModeMenu();
    modeMenu.hidden=!open;
    modeField.setAttribute('aria-expanded',String(open));
    if(open){
      const activeButton=modeButtons[modes.findIndex(m=>m.id===selectedMode.id)]??modeButtons[0];
      activeButton?.focus({preventScroll:true});
    }
  }
  const toggleModeMenu=()=>setModeMenuOpen(modeMenu.hidden);
  modeField.onclick=toggleModeMenu;
  modeArrow.onclick=toggleModeMenu;
  rebuildModeMenu();
  modeRoot.addEventListener('focusout',event=>{
    if(!modeRoot.contains(event.relatedTarget))setModeMenuOpen(false);
  });
  modeRoot.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&!modeMenu.hidden){
      event.preventDefault();event.stopPropagation();
      setModeMenuOpen(false);
      modeField.focus({preventScroll:true});
    }
  });
  applyMode(selectedMode);
  modeRoot.append(modeField,modeArrow,modeMenu);

  root.append(background,history,entryBackground,modeRoot,input);
  attachNativeEditCaret(input,root);
  function scrollButton(rect,x,y,asset,size,label){
    const button=document.createElement('button');button.type='button';button.className='sector-chat-scroll';
    button.setAttribute('aria-label',label);
    place(button,rect);
    const art=document.createElement('span');
    place(art,[x-rect[0],y-rect[1],x-rect[0]+size,y-rect[1]+size]);
    art.style.backgroundImage=`url(/assets/ui/ui_${asset}.png)`;
    button.append(art);
    root.append(button);
    return button;
  }
  const up=scrollButton(layout.scrollUp,779,462,'001',21,'Older chat messages');
  const down=scrollButton(layout.scrollDown,779,547,'002',21,'Newer chat messages');
  const thumb=scrollButton(layout.scrollBar,781,483,'003',17,'Chat history');
  thumb.className+=' sector-chat-thumb';
  thumb.setAttribute('role','scrollbar');
  thumb.setAttribute('aria-controls',history.id);
  thumb.setAttribute('aria-orientation','vertical');
  thumb.setAttribute('aria-valuemin','0');

  const maxScroll=()=>Math.max(0,history.scrollHeight-history.clientHeight);
  function syncScrollbar(){
    const max=maxScroll(),position=Math.min(max,Math.max(0,history.scrollTop));
    // 4194d0 maps the first visible row to the script's thumb origin range.
    thumb.style.top=(max?Math.trunc(trackTop+thumbTravel*position/max):layout.scrollBar[1])+'px';
    thumb.setAttribute('aria-valuemax',String(max));
    thumb.setAttribute('aria-valuenow',String(Math.round(position)));
  }
  readyScroll=true;
  function scrollTo(top){
    history.scrollTop=Math.min(maxScroll(),Math.max(0,top));
    syncScrollbar();
  }
  up.onclick=()=>scrollTo(history.scrollTop-rowHeight);
  down.onclick=()=>scrollTo(history.scrollTop+rowHeight);
  history.addEventListener('scroll',syncScrollbar);
  let drag;
  thumb.addEventListener('pointerdown',event=>{
    if(event.button!==0||!maxScroll())return;
    const scale=thumb.getBoundingClientRect().height/(layout.scrollBar[3]-layout.scrollBar[1]);
    drag={id:event.pointerId,y:event.clientY,top:history.scrollTop,scale};
    thumb.setPointerCapture(event.pointerId);
  });
  thumb.addEventListener('pointermove',event=>{
    if(drag?.id!==event.pointerId||!drag?.scale)return;
    scrollTo(drag.top+(event.clientY-drag.y)*maxScroll()/(drag.scale*thumbTravel));
  });
  thumb.addEventListener('lostpointercapture',()=>{drag=null;});
  thumb.addEventListener('keydown',event=>{
    const top={ArrowUp:history.scrollTop-rowHeight,ArrowDown:history.scrollTop+rowHeight,
      PageUp:history.scrollTop-history.clientHeight,PageDown:history.scrollTop+history.clientHeight,
      Home:0,End:maxScroll()}[event.code];
    if(top==null)return;
    event.preventDefault();event.stopPropagation();
    scrollTo(top);
  });
  mount.append(root);
  let lastSequence=0;
  function append(text,className='',channel='all',replyTarget=null){
    const follow=history.scrollHeight-history.scrollTop<=history.clientHeight+1;
    const line=document.createElement('p');line.className=className;line.textContent=text;
    line.dataset.channel=channel;
    line.hidden=!rowMatchesMode(channel);
    if(replyTarget){
      line.style.cursor='pointer';
      line.onclick=()=>selectWhisperTarget(replyTarget,true);
    }
    history.append(line);
    if(history.children.length>100)history.children[0].remove();
    if(follow)history.scrollTop=history.scrollHeight;
    syncScrollbar();
  }
  function reportError(messageText,errObj=null){
    append(koText(messageText),'sector-chat-error-line','error');
    onError?.(errObj instanceof Error?errObj:new Error(messageText));
  }
  function update(messages=[],{historyOnly=false}={}){
    for(const message of messages){
      const {sequence,color,whisper,whisperError}=message;
      if(!(sequence>lastSequence))continue;
      lastSequence=sequence;
      // Native CPlayChat (0x5b1100) calls IsBlockedUser (0x40c220) before adding chat lines.
      if(isBlockedMessage?.(message))continue;
      const isError=Boolean(whisperError)||color===4;
      const isWhisper=!isError&&(Boolean(whisper)||color===3);
      const isGuild=!isError&&(color===5||color===8);
      const channel=isError?'error':isWhisper?'whisper':isGuild?'guild':'all';
      const cls=isError?'sector-chat-error-line':isGuild?'sector-chat-guild-line':isWhisper?'sector-chat-whisper-line':
        color==='item-award'?'sector-chat-item-award-line':color===2?'sector-chat-pickup-line':'';
      if(isWhisper&&!historyOnly){
        const sender=message.sender??extractBracketSender(message.text);
        if(sender&&ownName&&eqCI(sender,ownName)){
          if(message.recipient){
            lastWhisperRecipient=message.recipient;
            session.recordPartner(message.recipient,ownName);
          }
        }else if(sender){
          lastWhisperRecipient=sender;
          session.recordPartner(sender,ownName);
          onWhisperReceived?.(sender,message);
          if(selectedMode.id==='whisper')applyMode(selectedMode);
        }
      }
      const displayText=isError?koSystemMessage(message.text):(!isWhisper&&!isGuild&&(color===2||color===7||color==='item-award'))?koSystemMessage(formatWhisperDisplay(message,ownName)):formatWhisperDisplay(message,ownName);
      const replyTarget=extractReplyTarget(message,ownName);
      append(isError||(!isWhisper&&!isGuild&&(color===2||color===7||color==='item-award'))?koMapMessage(displayText):displayText,cls,channel,replyTarget);
      if(!historyOnly)onMessage?.(message);
    }
  }
  function announceBlock({message}){
    // 5ddbb0 and 5df370 pass the script string directly, skipping leading whitespace markers.
    if(message&&!/^[\n \r\t]/.test(message))append(koMapMessage(koText(message)),'sector-chat-map-line','all');
  }
  function close(){
    setModeMenuOpen(false);
    if(input.hidden)return;
    input.hidden=true;input.value='';input.maxLength=SECTOR_CHAT_MAX_LENGTH;onClose();
  }
  function sendMessage(rawMessage,macroKey=null){
    const info=getTargets?.()??{};
    const guildActive=typeof info.inGuild==='boolean'?info.inGuild:inGuild;
    if(macroKey===null){
      const parsed=parseChatCommand(rawMessage,{lastTarget:lastWhisperRecipient||session.lastTarget||'',inGuild:guildActive});
      if(parsed.kind==='error'){
        reportError(parsed.message);
        return;
      }
      if(parsed.kind==='target'){
        if(parsed.mode==='whisper'){
          if(ownName&&eqCI(parsed.recipient,ownName)){
            reportError('You cannot whisper to yourself!');
            return;
          }
          selectWhisperTarget(parsed.recipient,false);
        }else if(parsed.mode==='guild'){
          const gMode=listModes().find(m=>m.id==='guild');
          if(gMode){chatFilter='guild';applyMode(gMode);}
        }else{
          const aMode=listModes()[0];
          if(aMode){chatFilter='all';applyMode(aMode);}
        }
        return;
      }
      if(parsed.kind==='send'){
        if(parsed.message.length>SECTOR_CHAT_MAX_LENGTH){
          reportError(`채팅은 최대 ${SECTOR_CHAT_MAX_LENGTH}글자까지 입력할 수 있습니다.`);
          return;
        }
        if(parsed.mode==='whisper'){
          if(ownName&&eqCI(parsed.recipient,ownName)){
            reportError('You cannot whisper to yourself!');
            return;
          }
          lastWhisperRecipient=parsed.recipient;
          session.recordPartner(parsed.recipient,ownName);
          if(chatFilter==='guild'){chatFilter='all';syncFilter();}
        }
        void Promise.resolve().then(()=>onSend(parsed.message,parsed.mode,parsed.recipient,null))
          .catch(err=>reportError(err?.message??String(err),err));
        return;
      }
    }
    const message=rawMessage;
    const recipient=selectedMode.recipient??(selectedMode.id==='whisper'?(lastWhisperRecipient||session.lastTarget||null):null);
    const mode=selectedMode.id==='guild'?'guild':recipient||selectedMode.id==='whisper'?'whisper':'all';
    if(mode==='whisper'&&!recipient){
      reportError('This player is not logged in.');
      return;
    }
    if(mode==='whisper'&&ownName&&eqCI(recipient,ownName)){
      reportError('You cannot whisper to yourself!');
      return;
    }
    if(mode==='whisper'){
      lastWhisperRecipient=recipient;
      session.recordPartner(recipient,ownName);
      if(chatFilter==='guild'){chatFilter='all';syncFilter();}
    }
    void Promise.resolve().then(()=>onSend(message,mode,recipient,macroKey))
      .catch(err=>reportError(err?.message??String(err),err));
  }
  function keydown(event){
    if(event.isComposing||event.keyCode===229)return false;
    if(handleMatchChatMacro(event,readMacro,sendMessage))return true;
    if(event.code==='Enter'||event.code==='NumpadEnter'){
      event.preventDefault();
      if(event.repeat)return true;
      if(input.hidden){onOpen();input.hidden=false;input.focus();}
      else{
        const message=input.value.trim();
        close();
        if(message)sendMessage(message);
      }
      return true;
    }
    if(input.hidden)return false;
    if(event.code==='Escape'){event.preventDefault();close();}
    return true;
  }
  return {update,announceBlock,close,keydown,
    getMode:()=>selectedMode.id,
    // Bots/string.txt 271, sent in error/notification color category 2 by 5e8403.
    announceBotStract:()=>append('보트스트랙트를 획득했습니다!','sector-chat-pickup-line'),
    announcePickup:text=>{if(text)append(koText(text),'sector-chat-pickup-line');},
    show:()=>{root.hidden=false;syncScrollbar();}};
}
