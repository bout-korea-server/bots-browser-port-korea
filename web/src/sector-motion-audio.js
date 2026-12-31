import {clipFrame} from './sector-combat.js';
import {SETTINGS} from './sector-simulation.js';

const LOOPING_AUDIO_GROUPS=new Set([0,1,2,28,31,75]);

function bonSoundTable(table,model){
  const source=model?.source??model?.provenance?.source;
  const name=(typeof source==='string'?source:source?.path)?.replace(/\.bsc$/i,'.bon');
  return name?table?.[name]??null:null;
}

export function sectorMotionSounds(table,model,actor,contact=false){
  const frames=bonSoundTable(table,model)?.[actor.group];
  if(!frames)return [];
  const frame=clipFrame(model,actor)-model.motion.groups[actor.group].first;
  return (frames[frame]??[]).filter(([,onContact])=>onContact===contact).map(([id])=>id);
}

// Authoritative hit events can arrive 1-2 ticks after the contact frame; match exact
// frame first, then nearest authored contact frame within the same attack group.
export function sectorMotionContactSounds(table,model,actor){
  const frames=bonSoundTable(table,model)?.[actor.group];
  if(!frames)return [];
  const clip=model?.motion?.groups?.[actor.group];
  if(!clip)return [];
  const frame=clipFrame(model,actor)-clip.first;
  const exact=(frames[frame]??[]).filter(([,onContact])=>onContact).map(([id])=>id);
  if(exact.length)return exact;
  let bestDist=Infinity,bestIds=[];
  for(const [rawFrame,entries] of Object.entries(frames)){
    const ids=entries.filter(([,onContact])=>onContact).map(([id])=>id);
    if(!ids.length)continue;
    const dist=Math.abs(Number(rawFrame)-frame);
    if(dist<bestDist){bestDist=dist;bestIds=ids;}
  }
  return bestIds;
}

// Jump landing sounds live on post-hold clip frames (e.g. frame 22/26) that
// SectorSimulation skips when transitioning straight to group 0 on touchdown.
export function sectorMotionLandingSounds(table,model,group){
  const frames=bonSoundTable(table,model)?.[group];
  if(!frames)return [];
  const seen=new Set(),ids=[];
  for(const [rawFrame,entries] of Object.entries(frames)){
    if(Number(rawFrame)<10)continue;
    for(const [id,onContact] of entries){
      if(onContact||seen.has(id))continue;
      seen.add(id);
      ids.push(id);
    }
  }
  return ids;
}

export function sectorObjectSounds(model,group,frame,ordinaryOnly=true){
  return (model?.sounds?.[group]?.[frame]??[])
    .filter(([,onContact])=>!ordinaryOnly||!onContact).map(([id])=>id);
}

export class SectorMotionAudio {
  constructor(){this.poses=new Map();}
  step(key,table,model,actor,serial){
    const clip=model?.motion?.groups?.[actor.group];
    if(!clip)return [];
    // 60ae3b skips the NPC hold scan. Sector plays the group 28 cue from
    // the guard receive instead, so a passive hold stays quiet.
    if(actor.group===28){this.remove(key);return [];}
    const tick=Math.floor((actor.frameTime+1e-9)*SETTINGS.updatesPerSecond);
    const frame=clipFrame(model,actor)-clip.first;
    const previous=this.poses.get(key);
    const same=previous?.model===model&&previous.group===actor.group&&previous.serial===serial;
    this.poses.set(key,{model,group:actor.group,serial,tick,frame});
    if(same&&previous.tick<=tick&&previous.frame===frame)return [];
    const samples=[];
    if(!same){
      if(frame>0&&frame<=3){for(let f=0;f<=frame;f++)samples.push(f);}
      else samples.push(frame);
    }else if(tick<previous.tick){
      if(frame>0&&frame<=3){for(let f=0;f<=frame;f++)samples.push(f);}
      else samples.push(frame);
    }else if(frame>previous.frame&&frame-previous.frame<=6){
      for(let f=previous.frame+1;f<=frame;f++)samples.push(f);
    }else if(LOOPING_AUDIO_GROUPS.has(actor.group)&&frame<previous.frame&&clip.length>0){
      const wrapped=(clip.length-1-previous.frame)+1+frame;
      if(wrapped<=6){
        for(let f=previous.frame+1;f<clip.length;f++)samples.push(f);
        for(let f=0;f<=frame;f++)samples.push(f);
      }else samples.push(frame);
    }else{
      samples.push(frame);
    }
    return samples.flatMap(f=>sectorMotionSounds(table,model,{group:actor.group,frame:f}));
  }
  remove(key){this.poses.delete(key);}
}
