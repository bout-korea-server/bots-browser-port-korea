import {sectorEmoteFromChat} from './sector-emotes.js';

export class RoomPreviewEmotes {
  roomNumber=null;
  lastSequence=0;
  active=new Map();

  reset(){
    this.roomNumber=null;
    this.lastSequence=0;
    this.active.clear();
  }

  update(room,messages,now){
    const entering=this.roomNumber!==room.number;
    if(entering){
      this.reset();
      this.roomNumber=room.number;
    }
    for(const [slot,emote] of this.active){
      if(!room.players.some(player=>player.slot===slot&&player.name===emote.name))this.active.delete(slot);
    }
    for(const message of messages){
      if(!(message.roomChatSequence>this.lastSequence))continue;
      this.lastSequence=message.roomChatSequence;
      if(entering)continue;
      const emote=sectorEmoteFromChat(message,room.players);
      if(emote){
        const {name}=room.players.find(player=>player.slot===emote.slot);
        this.active.set(emote.slot,{name,group:emote.group,startedAt:now});
      }
    }
  }

  forPlayer({slot,name}){
    const emote=this.active.get(slot);
    return emote?.name===name?emote:null;
  }
}
