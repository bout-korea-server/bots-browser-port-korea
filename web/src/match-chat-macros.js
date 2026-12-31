export const MATCH_CHAT_MACRO_KEYS = Object.freeze(['F5','F6','F7','F8']);
export const MATCH_CHAT_MACRO_MAX_LENGTH = 38;

// CPlayChat dispatches F5–F8 separately from typed chat.
export function handleMatchChatMacro(event, readMacro, send) {
  if(!MATCH_CHAT_MACRO_KEYS.includes(event.code)||event.isComposing||
    event.ctrlKey||event.altKey||event.metaKey||event.defaultPrevented)return false;
  event.preventDefault();
  if(!event.repeat){
    const value=readMacro(event.code);
    const message=typeof value==='string'?value.trim():'';
    if(message)send(message,event.code);
  }
  return true;
}
