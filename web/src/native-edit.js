// 4152d0 draws the yellow ui_carat sprite at the measured edit position.
// The HTML input still handles selection, clipboard, IME and keyboard editing.
export function attachNativeEditCaret(input,parent){
  const clip=document.createElement('span'),caret=document.createElement('span');
  clip.className='native-edit-caret-clip';clip.hidden=true;
  clip.setAttribute('aria-hidden','true');caret.className='native-edit-caret';
  clip.append(caret);parent.append(clip);
  let context;
  function update(){
    clip.hidden=input.hidden||document.activeElement!==input||input.selectionStart!==input.selectionEnd;
    if(clip.hidden)return;
    context??=document.createElement('canvas').getContext?.('2d');
    if(!context){clip.hidden=true;return;}
    input.style.caretColor='transparent';
    const style=getComputedStyle(input);
    context.font=style.font;
    context.letterSpacing=style.letterSpacing;
    const prefix=input.type==='password'?'•'.repeat(input.selectionEnd):input.value.slice(0,input.selectionEnd);
    const inset=(parseFloat(style.paddingLeft)||0)+input.clientLeft;
    const x=inset+context.measureText(prefix).width-input.scrollLeft;
    Object.assign(clip.style,{left:input.offsetLeft+'px',top:input.offsetTop+'px',width:input.offsetWidth+'px'});
    caret.style.left=Math.max(0,Math.min(input.clientWidth-9,x-3))+'px';
  }
  input.addEventListener('blur',()=>{clip.hidden=true;});
  for(const event of ['focus','input','keyup','click','select','selectionchange','scroll'])input.addEventListener(event,update);
  return update;
}

export function focusNativeEdit(input){
  input.focus({preventScroll:true});
  input.setSelectionRange?.(input.value.length,input.value.length);
}
