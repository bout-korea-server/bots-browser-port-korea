import * as THREE from 'three';
import {resolveAssetUrl} from './asset-cache.js';
import {SETTINGS} from './sector-simulation.js';
import {sectorObjectSounds} from './sector-motion-audio.js';
import {nativeEnemyBulletPosition} from './sector-enemy-ranged.js';
import {interpolateEffSettings,interpolateTrackMatrix} from './native-animation.js';

// Native598510/45843b drive each live bullet's 4 OBJ groups (0=flight, 1=hit,
// 2=terrain, 3=expire) and emit authored OBJ EFF events per (group, frame).
// The projectile group is already under Sector's reflected world root.
export function projectileWorldPosition(projectile){return projectile.position.slice(0,3);}
export function projectileWorldYaw([directionX,directionZ]){return Math.atan2(-directionX,-directionZ);}
function projectileEventPosition(projectile,group,frame){
  if(group===0&&projectile.origin&&Number.isFinite(projectile.speed)){
    return nativeEnemyBulletPosition(projectile.origin,projectile.direction,projectile.speed,frame);
  }
  return projectileWorldPosition(projectile);
}
export function projectileEffectFrame(projectile,frameCount){
  if(!Number.isFinite(frameCount)||frameCount<=0)return 0;
  const frame=(projectile.frame??0)+(projectile.state==='impact'?(projectile.impactAge??0):0);
  return Math.max(0,Math.floor(frame))%frameCount;
}
function projectileEffectFrameFloat(projectile,frameCount){
  if(!Number.isFinite(frameCount)||frameCount<=0)return 0;
  const base=Number.isFinite(projectile.age)?projectile.age:(projectile.frame??0);
  const imp=projectile.state==='impact'?(projectile.impactAgeFloat??projectile.impactAge??0):0;
  return ((base+imp)%frameCount+frameCount)%frameCount;
}
const DECODED_BULLET_TRACKS=new WeakMap();
export function bulletGroupFrame(def,group,localFrame){
  const groups=def?.groups??[];
  let offset=0;
  for(let i=0;i<group;i++)offset+=groups[i]??0;
  const len=groups[group]??1;
  return offset+Math.max(0,Math.min(len-1,Math.floor(localFrame??0)));
}
function decodeBase64Float32(value){
  if(typeof atob==='function'){
    const bytes=Uint8Array.from(atob(value),c=>c.charCodeAt(0));
    return new Float32Array(bytes.buffer);
  }
  const bytes=Uint8Array.from(Buffer.from(value,'base64'));
  return new Float32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4);
}
export function bulletEventBoneMatrix(def,event,group,localFrame){
  if(!def?.tracks||!event?.flags?.[2]||!event?.bone)return null;
  let tracks=DECODED_BULLET_TRACKS.get(def);
  if(!tracks){
    tracks=new Map(Object.entries(def.tracks).map(([name,encoded])=>[name,decodeBase64Float32(encoded)]));
    DECODED_BULLET_TRACKS.set(def,tracks);
  }
  const track=tracks.get(event.bone);
  if(!track)return null;
  const offset=bulletGroupFrame(def,group,localFrame)*16;
  return offset+16<=track.length?track.subarray(offset,offset+16):null;
}

export class ProjectileEffectTimeline{
  constructor(assets){this.assets=assets;this.reset();}
  reset(){this.nextId=0;this.seen=new Map();this.instances=[];}
  bulletDefinition(projectile){
    const row=String(projectile?.model??'').replace(/^fgun_bullet_/,'');
    return this.assets?.bullets?.[row]??null;
  }
  step(dt,projectiles,onSound,quality=0){
    const live=new Map();
    for(const projectile of projectiles??[])live.set(projectile.id,projectile);
    for(const id of this.seen.keys())if(!live.has(id))this.seen.delete(id);
    for(const projectile of live.values()){
      const def=this.bulletDefinition(projectile);
      if(!def)continue;
      const group=projectile.nativeState??(projectile.state==='impact'?1:0);
      const frame=group===0?Math.max(0,Math.floor(projectile.frame??0)):Math.max(0,Math.floor(projectile.impactAge??0));
      const limit=def.groups?.[group]??Infinity;
      const previous=this.seen.get(projectile.id);
      const from=previous&&previous.group===group&&frame>=previous.frame?previous.frame:-1;
      this.seen.set(projectile.id,{group,frame});
      for(let advanced=from+1;advanced<=frame&&advanced<limit;advanced++){
        for(const sound of sectorObjectSounds(def,group,advanced))onSound?.(sound,projectile);
      }
      if(quality===2)continue;
      for(const ev of def.events??[]){
        if(ev.group!==group||ev.frame<=from||ev.frame>frame||ev.frame>=limit||ev.flags[1])continue;
        if(quality===1&&ev.quality)continue;
        if(ev.linked&&this.instances.some(i=>i.projectileId===projectile.id&&i.group===group&&i.eventIndex===ev.index))continue;
        const effect=this.assets.effects?.[String(ev.effectId)];
        if(!effect)continue;
        const capturedBone=!ev.flags[3]&&ev.flags[2]&&ev.bone?bulletEventBoneMatrix(def,ev,group,ev.frame):null;
        this.instances.push({id:++this.nextId,projectileId:projectile.id,group,eventIndex:ev.index,event:ev,effect,age:0,frame:0,frameFloat:0,
          captured:{position:projectileEventPosition(projectile,group,ev.frame),yaw:projectileWorldYaw(projectile.direction),
            ...(capturedBone?{bone:Float32Array.from(capturedBone)}:{})}});
      }
    }
    if(quality===2){this.instances=[];return;}
    this.instances=this.instances.filter(instance=>{
      const owner=live.get(instance.projectileId);
      const ownerGroup=owner?(owner.nativeState??(owner.state==='impact'?1:0)):null;
      if(instance.event.linked&&(!owner||ownerGroup!==instance.group))return false;
      const end=Math.max(1,instance.effect.frameCount-1);
      instance.frameFloat=instance.age*SETTINGS.updatesPerSecond;
      instance.frame=Math.floor((instance.age+1e-9)*SETTINGS.updatesPerSecond);
      if(instance.frame>=end){
        if(instance.event.linked){instance.age%=end/SETTINGS.updatesPerSecond;instance.frameFloat=instance.age*SETTINGS.updatesPerSecond;instance.frame%=end;}
        else return false;
      }
      instance.age+=dt;
      return true;
    });
  }
}

export async function createEnemyProjectileView({assets,bulletMeshes={},world,camera=null,geometries,materials,textures,isDisposed,loadTexture,onSound}){
  const loader=new THREE.TextureLoader(),templates=new Map(),imageCache=new Map();
  const timeline=new ProjectileEffectTimeline(assets);
  const effectNodes=new Map(),fallbackNodes=new Map(),meshNodes=new Map();
  async function image(info){
    if(!info)return null;
    const url=resolveAssetUrl(info.url);
    if(!imageCache.has(url))imageCache.set(url,loader.loadAsync(url).then(async map=>{
      if(isDisposed()){map.dispose();throw Error('Sector closed');}
      if(typeof map.image?.decode==='function')await map.image.decode().catch(()=>{});
      map.colorSpace=THREE.NoColorSpace;map.flipY=false;map.needsUpdate=true;textures.add(map);return map;
    }));
    return imageCache.get(url);
  }
  for(const [id,effect] of Object.entries(assets.effects??{})){
    const maps=await Promise.all(effect.images.map(image));
    const geometry=effect.meshes.map(mesh=>{
      const value=new THREE.BufferGeometry();
      value.setAttribute('position',new THREE.Float32BufferAttribute(mesh.positions,3));
      value.setAttribute('uv',new THREE.Float32BufferAttribute(mesh.uvs,2));
      value.setIndex(mesh.indices);geometries.add(value);return value;
    });
    const tracks=effect.meshes.map(mesh=>{
      const bytes=Uint8Array.from(atob(mesh.track),c=>c.charCodeAt(0));return new Float32Array(bytes.buffer);
    });
    templates.set(id,{effect,maps,geometry,tracks});
  }
  const meshTemplates=new Map();
  for(const [name,model] of Object.entries(bulletMeshes??{})){
    if(!model?.meshes?.length)continue;
    const parts=[];
    for(const mesh of model.meshes){
      const geometry=new THREE.BufferGeometry();
      geometry.setAttribute('position',new THREE.Float32BufferAttribute(mesh.positions,3));
      if(mesh.normals)geometry.setAttribute('normal',new THREE.Float32BufferAttribute(mesh.normals,3));
      if(mesh.uvs)geometry.setAttribute('uv',new THREE.Float32BufferAttribute(mesh.uvs,2));
      geometry.setIndex(mesh.indices);geometries.add(geometry);
      const map=mesh.texture?await loadTexture(mesh.texture):null;
      const material=new THREE.MeshBasicMaterial({map,side:THREE.DoubleSide,toneMapped:false});
      materials.add(material);parts.push({geometry,material});
    }
    meshTemplates.set(name,parts);
  }
  const fallback=templates.get('202')??templates.values().next().value??null;
  const eventMatrix=new THREE.Matrix4(),boneMatrix=new THREE.Matrix4(),anchor=new THREE.Matrix4(),rotationMatrix=new THREE.Matrix4(),point=new THREE.Vector3();
  const quaternion=new THREE.Quaternion(),billboard=new THREE.Quaternion(),axisY=new THREE.Vector3(0,1,0),billboardDir=new THREE.Vector3(),unit=new THREE.Vector3(1,1,1);
  const effSettingScratch=[1,1,1,1,0,0],effMatrixScratch=new Float32Array(16);
  function remove(map,id,node){
    world.remove(node.root);
    node.material.dispose();materials.delete(node.material);map.delete(id);
  }
  function drawTemplate(node,template,framePos,pos,yaw,event=null,bone=null){
    const scalar=event?.scale??1;
    if(event?.matrix){
      quaternion.setFromAxisAngle(axisY,yaw);
      anchor.compose(point.set(pos[0],pos[1],pos[2]),quaternion,unit.setScalar(1));
      if(bone)anchor.multiply(boneMatrix.fromArray(bone));
      eventMatrix.fromArray(event.matrix);anchor.multiply(eventMatrix);
      point.setFromMatrixPosition(anchor);node.root.position.copy(point);
      node.root.quaternion.setFromRotationMatrix(rotationMatrix.extractRotation(anchor));
    }else{
      node.root.position.set(pos[0],pos[1],pos[2]);
      node.root.rotation.set(0,yaw,0);
    }
    const maxFrame=Math.max(0,template.effect.frameCount-1);
    const u=Number.isFinite(framePos)?Math.max(0,Math.min(maxFrame,framePos)):0;
    const f0=Math.floor(u+1e-9),f1=Math.min(maxFrame,f0+1);
    const interpAlpha=f0===f1||f0>u?0:Math.max(0,Math.min(1,u-f0));
    const setting=interpolateEffSettings(template.effect.settings,f0,f1,interpAlpha,effSettingScratch);
    const alpha=Math.max(0,Math.min(1,Math.trunc(setting[0]*255)/255));
    node.material.opacity=alpha;
    node.material.color.setRGB(alpha,alpha,alpha);
    const map=template.maps[setting[5]]??null;
    if(node.material.map!==map){node.material.map=map;node.material.needsUpdate=true;}
    node.root.scale.set(setting[1]*scalar,setting[2]*scalar,setting[3]*scalar);
    if(event?.flags?.[6]&&camera){
      const toward=camera.getWorldDirection(billboardDir).negate();toward.z=-toward.z;
      billboard.setFromUnitVectors(axisY,toward);node.root.quaternion.premultiply(billboard);
    }
    node.root.rotateY(setting[4]*Math.PI/180);
    for(let i=0;i<node.root.children.length;i++){
      const mesh=node.root.children[i];
      if(template.effect.matrixAnimated){
        interpolateTrackMatrix(template.tracks[i],f0,f1,interpAlpha,effMatrixScratch);
        mesh.matrix.fromArray(effMatrixScratch);
      }else mesh.matrix.identity();
      mesh.matrixWorldNeedsUpdate=true;
    }
  }
  function createNode(map,id,template){
    const material=new THREE.MeshBasicMaterial({map:template.maps[0]??null,side:THREE.DoubleSide,transparent:true,depthWrite:false,
      blending:template.effect.additive?THREE.AdditiveBlending:THREE.NormalBlending,toneMapped:false});
    materials.add(material);
    const root=new THREE.Group();
    for(const geometry of template.geometry){const mesh=new THREE.Mesh(geometry,material);mesh.matrixAutoUpdate=false;mesh.renderOrder=20;root.add(mesh);}
    world.add(root);const node={root,material};map.set(id,node);return node;
  }
  let lastQuality=0;
  function step(dt,projectiles,quality=0){lastQuality=quality;timeline.step(dt,projectiles,onSound,quality);}
  function sync(projectiles,{subTickSec=0,positionOverrides=null,quality=lastQuality}={}){
    const subTickFrames=subTickSec>0?subTickSec*SETTINGS.updatesPerSecond:0;
    const byId=new Map((projectiles??[]).map(p=>[p.id,p]));
    const activeInstanceIds=new Set(timeline.instances.map(i=>i.id));
    for(const [id,node]of effectNodes)if(!activeInstanceIds.has(id))remove(effectNodes,id,node);
    for(const instance of timeline.instances){
      const template=templates.get(String(instance.event.effectId));
      if(!template)continue;
      const node=effectNodes.get(instance.id)??createNode(effectNodes,instance.id,template);
      const owner=byId.get(instance.projectileId),follow=!!instance.event.flags[3]&&owner;
      const pos=follow?(positionOverrides?.get(owner.id)??projectileWorldPosition(owner)):instance.captured.position;
      const yaw=follow?projectileWorldYaw(owner.direction):instance.captured.yaw;
      let bone=instance.captured.bone??null;
      if(follow&&instance.event.flags?.[2]&&instance.event.bone){
        const ownerGroup=owner.nativeState??(owner.state==='impact'?1:0);
        const ownerFrame=ownerGroup===0?Math.max(0,Math.floor(owner.frame??0)):Math.max(0,Math.floor(owner.impactAge??0));
        bone=bulletEventBoneMatrix(timeline.bulletDefinition(owner),instance.event,ownerGroup,ownerFrame);
      }
      const end=Math.max(1,template.effect.frameCount-1);
      const rawFrame=(instance.frameFloat??instance.frame)+subTickFrames;
      const drawFrame=instance.event.linked?(((rawFrame%end)+end)%end):Math.min(end,rawFrame);
      drawTemplate(node,template,drawFrame,pos,yaw,instance.event,bone);
    }
    const fallbackProjectiles=quality===2?[]:(projectiles??[]).filter(p=>!timeline.bulletDefinition(p)&&!meshTemplates.has(p.model));
    const liveFallback=new Set(fallbackProjectiles.map(p=>p.id));
    for(const [id,node]of fallbackNodes)if(!liveFallback.has(id))remove(fallbackNodes,id,node);
    if(fallback)for(const projectile of fallbackProjectiles){
      const template=templates.get(String(projectile.effectId??'202'))??fallback;
      const node=fallbackNodes.get(projectile.id)??createNode(fallbackNodes,projectile.id,template);
      const drawFrame=(projectileEffectFrameFloat(projectile,template.effect.frameCount)+subTickFrames)%Math.max(1,template.effect.frameCount);
      drawTemplate(node,template,drawFrame,
        positionOverrides?.get(projectile.id)??projectileWorldPosition(projectile),projectileWorldYaw(projectile.direction));
    }
    const meshProjectiles=(projectiles??[]).filter(p=>(p.nativeState??(p.state==='impact'?1:0))===0&&meshTemplates.has(p.model));
    const liveMeshes=new Set(meshProjectiles.map(p=>p.id));
    for(const [id,node]of meshNodes)if(!liveMeshes.has(id)){world.remove(node.root);meshNodes.delete(id);}
    for(const projectile of meshProjectiles){
      let node=meshNodes.get(projectile.id);
      if(!node){
        const root=new THREE.Group();
        for(const {geometry,material} of meshTemplates.get(projectile.model)){const mesh=new THREE.Mesh(geometry,material);mesh.renderOrder=15;root.add(mesh);}
        world.add(root);node={root};meshNodes.set(projectile.id,node);
      }
      const [x,y,z]=positionOverrides?.get(projectile.id)??projectileWorldPosition(projectile);
      node.root.position.set(x,y,z);
      node.root.rotation.set(0,projectileWorldYaw(projectile.direction),0);
    }
  }
  return {
    timeline,step,sync,
    dispose(){
      timeline.reset();
      for(const [id,node]of effectNodes)remove(effectNodes,id,node);
      for(const [id,node]of fallbackNodes)remove(fallbackNodes,id,node);
      for(const [id,node]of meshNodes){world.remove(node.root);meshNodes.delete(id);}
    },
  };
}
