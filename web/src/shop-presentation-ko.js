// Display-only Korean terms. The legacy protocol's "days" field is a quantity,
// and unknown55 (catalogue) / flag (owned instance) determines its actual unit.
const quantity=value=>Number.isFinite(Number(value))?Math.max(0,Math.trunc(Number(value))):0;
export function koShopTerm(item){
  if(!item)return '';
  const n=quantity(item.days),unit=Number(item.unknown55??0);
  if(unit===0)return '영구';
  if(unit===1)return n>0&&n%365===0?`${n/365}년`:`${n}일`;
  if(unit===2)return `${n}회`;
  if(unit===3)return `${n}판`;
  return '확인 필요';
}
export function koOwnedTerm(meta,item){
  if(!meta)return item&&Number(item.unknown55??0)===0?'영구':'';
  const n=quantity(meta.days),flag=Number(meta.flag);
  if(flag===0)return item&&Number(item.unknown55??0)===0?'영구':'';
  if(flag===1){
    const d=Math.floor(n/24);
    return d===0?`${n}시간`:d%365===0?`${d/365}년`:`${d}일`;
  }
  if(flag===2)return `${n}회`;
  if(flag===3)return `${n}판`;
  if(flag===4)return '미사용';
  return '';
}
// Keep the DOM button mounted through both clicks; only the double click commits.
export function bindOwnedSlot(button,select,activate){
  button.onclick=()=>{if(!button.disabled)select();};
  button.ondblclick=event=>{
    if(button.disabled||!activate)return;
    event.preventDefault();
    event.stopPropagation();
    activate();
  };
  return button;
}
