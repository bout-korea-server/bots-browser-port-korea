import {SETTINGS} from './sector-simulation.js';

export const SECTOR_LUCKY_ASSET='ui_play_luckybanner.dds';
export const SECTOR_LUCKY_TICKS=65;
export const SECTOR_LUCKY_WINDOW_MS=SECTOR_LUCKY_TICKS*SETTINGS.tickMs;

export class SectorLuckyBanner {
  startedAt=null;
  tick=SECTOR_LUCKY_TICKS;

  update(startedAt,now){
    if(!Number.isFinite(startedAt)||startedAt<=(this.startedAt??-Infinity))return;
    this.startedAt=startedAt;
    this.tick=Math.min(SECTOR_LUCKY_TICKS,Math.floor(Math.max(0,now-startedAt)/SETTINGS.tickMs));
  }

  step(dt=1/SETTINGS.updatesPerSecond){
    if(this.tick<SECTOR_LUCKY_TICKS){
      const rawStep=dt*SETTINGS.updatesPerSecond;
      this.tick=Math.min(SECTOR_LUCKY_TICKS,this.tick+(Math.abs(rawStep-1)<1e-6?1:rawStep));
    }
  }
}

// 5d1a20 projects the player first, then scales the centered sprite quad.
export function sectorLuckyRect(point,tick){
  if(!point||tick<=0||tick>=64)return null;
  const scale=tick<6?0.2*tick:tick<10?1+0.05*(9-tick):tick<55?1:tick<59?1+0.05*(tick-55):0.2*(64-tick);
  return {
    left:point.x-78*scale-0.5,top:point.y-48*scale-0.5,
    width:155*scale,height:95*scale,opacity:tick<10?1:0.018*(64-tick),
  };
}
