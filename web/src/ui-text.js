export function createUiText({className='',color='#ffffff',align='left',valign='top',lineHeight=0}={}){
  const root=document.createElement('span');
  root.className=('ui-text '+className).trimEnd();
  if(lineHeight)root.classList.add('ui-text-wrap');
  const text=document.createElement('span');
  root.append(text);
  if(lineHeight)root.style.lineHeight=lineHeight+'px';
  root.style.textAlign=align;

  let lastKey='',lastText=null;
  function draw(value,x,y,width=0,height=0,tint=color){
    const ix=Math.trunc(x),iy=Math.trunc(y),iw=width?Math.trunc(width):0,ih=height?Math.trunc(height):0;
    const tx=iw||align==='left'?'':align==='center'?'translateX(-50%)':'translateX(-100%)';
    const key=`${ix}|${iy}|${iw}|${ih}|${tx}|${tint}`;
    if(key!==lastKey){
      lastKey=key;
      Object.assign(root.style,{
        left:ix+'px',
        top:iy+'px',
        width:iw?iw+'px':'',
        height:ih?ih+'px':'',
        transform:tx,
        alignContent:valign==='center'?'center':'',
        color:tint
      });
    }
    const nextText=(String(value??'').trim()==='Click here to see list of available items.'?'구매 가능한 아이템 목록을 보려면 여기를 클릭하세요.':String(value??'')).replace(/\\n/g,'\n');
    if((/[가-힣]/u.test(nextText)||className.includes('sector-result-name'))&&iw&&!lineHeight){const units=[...nextText].reduce((n,c)=>n+(/[가-힣]/u.test(c)?1:0.58),0);root.style.fontSize=Math.min(11,Math.max(className.includes('sector-result-name')?5:8,Math.floor((iw-4)/Math.max(1,units))))+'px';}else root.style.fontSize='';
    if(iw&&ih&&(className.includes('sector-plate-name')||className.includes('room-aligned-text'))){
      const plate=className.includes('sector-plate-name');
      const maxSize=plate?13:11;
      const units=[...nextText].reduce((n,c)=>n+(/[\\u0000-\\u00ff]/u.test(c)?0.78:1.12),0);
      root.style.fontSize=Math.max(1,Math.min(maxSize,ih-1,Math.floor((iw-3)/Math.max(1,units))))+'px';
    }
    if(nextText!==lastText){
      lastText=nextText;
      text.textContent=nextText;
    }
  }
  return {root,draw};
}

export function wrapUiText(text,width,measure){
  return text.replace(/\\n|\r\n?/g,'\n').split('\n').flatMap(value=>{
    const rows=[];
    let row='';
    for(const word of value.match(/\s+|\S+/gu)??[]){
      if(row&&!/^\s/u.test(word)&&measure(row+word)>width){rows.push(row.trimEnd());row='';}
      for(const char of word){
        if(row&&measure(row+char)>width){rows.push(row.trimEnd());row='';}
        if(row||!/^\s/u.test(char))row+=char;
      }
    }
    rows.push(row.trimEnd());
    return rows;
  });
}
