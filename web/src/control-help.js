// Korean text guide replaces the English display, without modifying the original asset.
export const CONTROL_HELP_IMAGE = '/assets/ui/ui_help.png';
// The English chat keywords remain literal because the game uses them as commands.
export const CONTROL_HELP_KO=Object.freeze([
  {title:'이동',rows:[['걷기','← ↑ ↓ →'],['달리기','방향키 빠르게 두 번']]},
  {title:'기본 동작',rows:[['공격','V'],['점프','C'],['방어','X'],['변신 (게이지 최대)','Z']]},
  {title:'특수 동작',rows:[['총 발사','X + V'],['스킬 아이템 사용','X + C']]},
  {title:'용병 명령 (기지전 전용)',rows:[['공격 지시','G'],['방어 지시','B']]},
  {title:'관전 조작 (사망 시)',rows:[['순서대로 시점 변경','Space'],['방향별 시점 변경','← ↑ ↓ →']]},
  {title:'채팅 및 감정 표현',rows:[['채팅','Enter'],['매크로','F5 ~ F8'],['도발',"C'mon"],['미안함','sorry'],['준비','ready'],['지루함','bored'],['부끄러움','shy'],['웃음','lol'],['울기','cry'],['놀리기','nyah']]},
  {title:'기타',rows:[['도움말','F1'],['스크린샷','Print Screen']]},
]);
const guides = new WeakMap();

export function handleControlHelpKey(event, toggle) {
  if(event.key!=='F1'||event.ctrlKey||event.altKey||event.metaKey||event.defaultPrevented)return false;
  event.preventDefault();
  if(!event.repeat)toggle();
  return true;
}

export function isControlHelpOpen(parent) {
  return Boolean(guides.get(parent)?.dialog.isConnected);
}

export function toggleControlHelp(parent, options) {
  if(isControlHelpOpen(parent)){
    guides.get(parent).close();
    return null;
  }
  return openControlHelp(parent,options);
}

export function openControlHelp(parent, { onClose } = {}) {
  const document = parent.ownerDocument;
  const previousFocus = document.activeElement;
  previousFocus?.resetNativeHover?.();
  const dialog = document.createElement('div');
  dialog.className = 'ui-modal control-help';
  dialog.tabIndex = -1;
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-label', '게임 조작키 안내');

  const guide = document.createElement('section');
  guide.className='control-help-ko';
  const add=(parent,tag,text,className='')=>{
    const el=document.createElement(tag);el.className=className;el.textContent=text;parent.append(el);return el;
  };
  add(guide,'h2','게임 조작키 안내');
  add(guide,'p','기본 키 설정 기준','control-help-subtitle');
  for(const group of CONTROL_HELP_KO){
    add(guide,'h3',group.title);
    const grid=add(guide,'div','','control-help-grid');
    for(const [label,key] of group.rows){
      const item=add(grid,'div','','control-help-item');
      add(item,'span',label,'control-help-label');add(item,'span',key,'control-help-key');
    }
  }
  add(guide,'p','F1 또는 Esc를 누르거나 화면을 클릭하면 닫힙니다.','control-help-close-note');

  const close = () => {
    guides.delete(parent);
    dialog.remove();
    if (previousFocus?.isConnected) {
      previousFocus.focus();
      previousFocus.resetNativeHover?.();
    }
    onClose?.();
  };
  dialog.addEventListener('click', close);
  dialog.addEventListener('keydown', event => {
    if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Escape' && !event.repeat) close();
    }
  });
  dialog.append(guide);
  parent.append(dialog);
  guides.set(parent,{dialog,close});
  dialog.focus();
  return dialog;
}
