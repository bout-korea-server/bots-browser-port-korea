export function selectTerminalMatchState(current,next,run){
  const latest=current.game?.sector;
  const reply=next.game?.sector;
  if(latest?.run!==run)return current;
  if(reply?.run!==run)return next;
  if(latest.phase==='result'&&reply.phase!=='result')return current;
  if(!reply.outcome&&(latest.outcome||latest.deathReadyAt>reply.deathReadyAt))return current;
  return next;
}

export function selectNewerClientState(current,next){
  if(!next||!current?.game||!next.game)return next;
  const curId=current.game.sessionId,nextId=next.game.sessionId;
  const curVer=current.game.stateVersion,nextVer=next.game.stateVersion;
  if(curId!=null&&nextId!=null&&curId===nextId&&typeof curVer==='number'&&typeof nextVer==='number'&&nextVer<curVer){
    return current;
  }
  return next;
}

export function createMatchSocket({openSocket,onState,onPatch,onPacket,onRecovery,onPresence,onSignal,retryMs=1000,pingIntervalMs=4000}){
  let enabled=false,socket=null,retry=null,welcomed=false,pingTimer=null,lastRttMs=null;

  function sendPing(){
    if(!welcomed||socket?.readyState!==1)return;
    try{socket.send(JSON.stringify({type:'ping',t:Date.now(),...(lastRttMs!=null?{rttMs:lastRttMs}:{})}));}catch{}
  }

  function clearPing(){
    if(pingTimer!==null){clearInterval(pingTimer);pingTimer=null;}
  }

  function startPing(){
    clearPing();
    if(pingIntervalMs>0){
      pingTimer=setInterval(sendPing,pingIntervalMs);
      pingTimer.unref?.();
    }
    sendPing();
  }

  function scheduleReconnect(){
    if(enabled&&retry===null)retry=setTimeout(()=>{
      retry=null;
      connect();
    },retryMs);
  }

  function connect(){
    enabled=true;
    if(socket||retry!==null)return;
    try{socket=openSocket();}catch{scheduleReconnect();return;}
    const current=socket;
    current.binaryType='arraybuffer';
    current.addEventListener('message',event=>{
      if(current!==socket)return;
      if(typeof event.data!=='string'){
        if(welcomed)onPacket(event.data);
        return;
      }
      let message;
      try{message=JSON.parse(event.data);}catch{return;}
      if(message?.type==='pong'&&typeof message.t==='number'&&Number.isFinite(message.t)){
        lastRttMs=Math.max(0,Date.now()-message.t);
        return;
      }
      if(welcomed&&message?.type==='peer-presence'&&Array.isArray(message.connectedSlots)){
        onPresence?.(message.connectedSlots,message.slotRttMs??null);
        return;
      }
      if(welcomed&&(message?.type==='webrtc-answer'||message?.type==='webrtc-ice'||message?.type==='webrtc-unavailable')){
        onSignal?.(message);
        return;
      }
      if(welcomed&&message?.type==='match-state-patch'){
        if(Array.isArray(message.connectedSlots))onPresence?.(message.connectedSlots,message.slotRttMs??null);
        onPatch?.(message);
        return;
      }
      if(!message?.state)return;
      if(message.type==='welcome'){
        welcomed=true;
        startPing();
        if(Array.isArray(message.connectedSlots))onPresence?.(message.connectedSlots,message.slotRttMs??null);
        onState(message.state,true);
      }else if(welcomed&&message.type==='state-event'){
        if(Array.isArray(message.connectedSlots))onPresence?.(message.connectedSlots,message.slotRttMs??null);
        onState(message.state,false);
      }
      else if(welcomed&&message.type==='sector-recovery')onRecovery?.(message);
    });
    current.addEventListener('close',()=>{
      if(current!==socket)return;
      clearPing();
      socket=null;
      welcomed=false;
      lastRttMs=null;
      onPresence?.(null,null);
      scheduleReconnect();
    });
  }

  return {
    connect,
    disconnect(){
      enabled=false;
      clearPing();
      clearTimeout(retry);
      retry=null;
      const current=socket;
      socket=null;
      welcomed=false;
      lastRttMs=null;
      onPresence?.(null,null);
      current?.close();
    },
    send(packet){
      if(!welcomed||socket?.readyState!==1)return false;
      try{socket.send(packet);return true;}catch{return false;}
    },
    isWelcomed(){
      return Boolean(welcomed&&socket?.readyState===1);
    },
    getRttMs(){
      return lastRttMs;
    }
  };
}
