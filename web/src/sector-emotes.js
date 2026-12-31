const emoteWords=["c'mon",'sorry','ready','bored','shy','lol','cry','nya'];
const firstEmoteGroup=49;

export function isSectorEmoteGroup(group){
  return Number.isInteger(group)&&group>=firstEmoteGroup&&group<firstEmoteGroup+emoteWords.length;
}

export function sectorEmoteFromChat({text,color,whisper},players){
  if(whisper||(color!=null&&color!==0)||typeof text!=='string')return null;
  const end=text.indexOf('] ');
  if(!text.startsWith('[')||end<2)return null;
  const name=text.slice(1,end);
  const player=players.find(entry=>entry?.name===name);
  if(!player)return null;
  const body=text.slice(end+2);
  // The native receiver checks each table in order, with case-sensitive substring matching.
  // "nyah" from the guide already matches the final table's "nya" token.
  const index=emoteWords.findLastIndex(word=>body.includes(word));
  return index<0?null:{slot:player.slot,group:firstEmoteGroup+index};
}

export function canStartSectorEmote(actor,{transformed,motion},group){
  return !transformed&&isSectorEmoteGroup(group)&&Boolean(motion?.groups?.[group]?.length)&&
    ([0,1,2,75].includes(actor.group)||isSectorEmoteGroup(actor.group));
}
