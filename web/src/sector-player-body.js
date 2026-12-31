import * as THREE from 'three';
import {SETTINGS} from './sector-simulation.js';
import {sampleClipFrames,interpolateTrackMatrix} from './native-animation.js';
import {setNativeActorTint} from './native-geometry.js';
import {createPartFlashClock,FLASHING_PART_MODE,TINTED_PART_MODE,PART_FLASH_RGB,PART_TINT_RGB} from './native-part-material.js';

const BODY_SCRATCH_M=new Float32Array(16);
const PART_FLASH_COLOR=PART_FLASH_RGB.map(value=>value/255);
const PART_TINT_COLOR=PART_TINT_RGB.map(value=>value/255);

export function createEquippedPartMaterialUpdater(bodies) {
  const normal=bodies.get('normal');
  const sampleFlash=createPartFlashClock();
  const normalMaterials=[...new Set(normal.node.children.map(node=>node.material))];
  const hasFlashingParts=normalMaterials.some(material=>material.userData.partMaterialMode===FLASHING_PART_MODE);
  return (now,{transformPending,tint})=>{
    const showUpgrade=normal.node.visible&&!transformPending;
    const flashing=showUpgrade&&hasFlashingParts&&sampleFlash(now);
    for(const material of normalMaterials){
      const data=material.userData;
      const dark=showUpgrade&&data.partMaterialMode===TINTED_PART_MODE;
      const lit=flashing&&data.partMaterialMode===FLASHING_PART_MODE;
      // 470410 binds the equipped part's texture factor after the protection tint.
      if(data.nativeStyle){
        data.nativeStyle.value=dark?3:lit?1:0;
        if(dark||lit)data.nativeStyleColor.value=dark?PART_TINT_COLOR:PART_FLASH_COLOR;
      }
      setNativeActorTint(material,dark||lit?null:tint);
    }
  };
}

export function playerBodySample(model,pose){
  const clip=model.motion.groups[pose.group];
  if(!clip)throw Error('Missing original player animation '+pose.group);
  return sampleClipFrames(clip,pose.frameTime,SETTINGS.updatesPerSecond,[0,1,2,28,31,75].includes(pose.group));
}

function playerBodyFrame(model,pose){
  return playerBodySample(model,pose).f0;
}

// Apply the selected original BON directly to the preloaded original BSC body.
// No GPU/context is needed for this selection/matrix step, so Node can verify it.
export function updatePlayerBodyView(bodies,pose,transformed,model){
  const form=transformed?'transformed':'normal',body=bodies.get(form);
  if(!body||body.data!==model)throw Error('Active player body/model binding mismatch');
  for(const [key,entry]of bodies)entry.node.visible=key===form;
  const sample=playerBodySample(model,pose);
  for(const mesh of body.node.children){
    interpolateTrackMatrix(mesh.userData.track,sample.f0,sample.f1,sample.alpha,BODY_SCRATCH_M);
    mesh.matrix.fromArray(BODY_SCRATCH_M);
    mesh.matrixWorldNeedsUpdate=true;
  }
  body.frame=sample.f0;
  body.sample=sample;
  return body;
}

// 4874c0 shifts ten 24-byte pose records. 475e03 draws slots 1..9.
export class PlayerAfterimageHistory{
  constructor(){this.entries=Array(10).fill(null);this.accum=0;}
  step(pose,body,dt=1/SETTINGS.updatesPerSecond){
    const authoredStep=dt*SETTINGS.updatesPerSecond;
    if(Math.abs(authoredStep-1)<1e-6){
      const sample=body&&(pose?.group===59||pose?.group===63)
        ?{x:pose.x,y:pose.y,z:pose.z,facing:pose.facing,frame:playerBodyFrame(body.data,pose),clipSample:playerBodySample(body.data,pose)}
        :null;
      this.entries.shift();
      this.entries.push(sample);
      return;
    }
    this.accum+=authoredStep;
    while(this.accum+1e-9>=1){
      this.accum-=1;
      const sample=body&&(pose?.group===59||pose?.group===63)
        ?{x:pose.x,y:pose.y,z:pose.z,facing:pose.facing,frame:playerBodyFrame(body.data,pose),clipSample:playerBodySample(body.data,pose)}
        :null;
      this.entries.shift();
      this.entries.push(sample);
    }
  }
}

export function createPlayerAfterimageView(world,body,materials){
  const history=new PlayerAfterimageHistory(),ghosts=[];
  return {
    step:(pose,dt=1/SETTINGS.updatesPerSecond)=>history.step(pose,body,dt),
    draw(visible){
      for(let i=1;i<10;i++){
        const sample=visible?history.entries[i]:null;
        let ghost=ghosts[i];
        if(!ghost&&sample){
          ghost=ghosts[i]=new THREE.Group();
          ghost.renderOrder=1;
          const opacity=Math.trunc(i*255/10)/255;
          for(const source of body.node.children){
            const material=new THREE.MeshBasicMaterial({map:source.material.map,side:source.material.side,
              transparent:true,opacity,depthWrite:false,toneMapped:false});
            materials.add(material);
            const mesh=new THREE.Mesh(source.geometry,material);
            mesh.matrixAutoUpdate=false;
            mesh.renderOrder=1;
            mesh.userData.track=source.userData.track;
            ghost.add(mesh);
          }
          world.add(ghost);
        }
        if(!ghost)continue;
        ghost.visible=Boolean(sample);
        if(!sample)continue;
        ghost.position.set(sample.x,sample.y,sample.z);
        ghost.rotation.y=sample.facing;
        const clipSample=sample.clipSample;
        for(const mesh of ghost.children){
          if(clipSample){
            interpolateTrackMatrix(mesh.userData.track,clipSample.f0,clipSample.f1,clipSample.alpha,BODY_SCRATCH_M);
            mesh.matrix.fromArray(BODY_SCRATCH_M);
          }else{
            mesh.matrix.fromArray(mesh.userData.track,sample.frame*16);
          }
          mesh.matrixWorldNeedsUpdate=true;
        }
      }
    },
  };
}
