import * as THREE from 'three';
import {resolveAssetUrl} from './asset-cache.js';
import {effectBoneMatrix,SectorEffectTimeline} from './sector-effect-timeline.js';
import {clipFrame} from './sector-combat.js';
import {SETTINGS} from './sector-simulation.js';
import {sampleClipFrames,interpolateTrackMatrix,interpolateEffSettings} from './native-animation.js';

const RIBBON_STRIP_INDICES=[0,1,2,2,1,3,2,3,4,4,3,5,4,5,6,6,5,7,6,7,8,8,7,9];

// Native019/496 source records; native507/516 schedules, scales and draws them.
export async function createSectorEffects({assets,world,camera,geometries,materials,textures,isDisposed}){
  const timeline=new SectorEffectTimeline(assets),templates=new Map(),nodes=new Map(),imageCache=new Map();
  const loader=new THREE.TextureLoader();
  async function image(info){
    if(!info)return null;
    const url=resolveAssetUrl(info.url);
    if(!imageCache.has(url))imageCache.set(url,loader.loadAsync(url).then(async map=>{
      if(isDisposed()){map.dispose();throw Error('Sector closed');}
      if(typeof map.image?.decode==='function')await map.image.decode().catch(()=>{});
      map.colorSpace=THREE.NoColorSpace;map.flipY=false;map.needsUpdate=true;textures.add(map);return map;
    }));return imageCache.get(url);
  }
  const loadedEffects=await Promise.all(Object.entries(assets.effects).map(async ([id,effect])=>{
    const maps=await Promise.all(effect.images.map(image));
    const geometry=effect.meshes.map(mesh=>{
      const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(mesh.positions,3));
      g.setAttribute('uv',new THREE.Float32BufferAttribute(mesh.uvs,2));g.setIndex(mesh.indices);geometries.add(g);return g;
    });
    const tracks=effect.meshes.map(mesh=>{const bytes=Uint8Array.from(atob(mesh.track),c=>c.charCodeAt(0));return new Float32Array(bytes.buffer);});
    return [id,{effect,maps,geometry,tracks}];
  }));
  for(const [id,tpl]of loadedEffects)templates.set(id,tpl);
  const actorMatrix=new THREE.Matrix4(),eventMatrix=new THREE.Matrix4(),boneMatrix=new THREE.Matrix4(),anchor=new THREE.Matrix4(),rotMatrix=new THREE.Matrix4();
  const point=new THREE.Vector3(),unit=new THREE.Vector3(1,1,1),axisY=new THREE.Vector3(0,1,0),billboardDir=new THREE.Vector3(),quaternion=new THREE.Quaternion(),billboard=new THREE.Quaternion();
  const effSettingScratch=[1,1,1,1,0,0],effMatrixScratch=new Float32Array(16),effBoneScratch=new Float32Array(16);
  function matrix(pose,scale=1){quaternion.setFromAxisAngle(axisY,pose.facing);return actorMatrix.compose(point.set(pose.x,pose.y,pose.z),quaternion,unit.setScalar(scale));}
  function remove(id,node){world.remove(node.root);node.material.dispose();materials.delete(node.material);if(node.ribbonGeometry){node.ribbonGeometry.dispose();geometries.delete(node.ribbonGeometry);}nodes.delete(id);}
  function draw(poseOverrides=null,subTickSec=0){
    const ids=new Set(timeline.instances.map(i=>i.id));
    for(const [id,node]of nodes)if(!ids.has(id))remove(id,node);
    for(const instance of timeline.instances){
      const owner=timeline.owners.get(instance.key),event=instance.event;
      const template=templates.get(String(instance.event.effectId));
      let node=nodes.get(instance.id);
      if(!node){
        const material=new THREE.MeshBasicMaterial({side:THREE.DoubleSide,transparent:true,depthWrite:false,
          blending:template.effect.additive?THREE.AdditiveBlending:THREE.NormalBlending,toneMapped:false});materials.add(material);
        const root=new THREE.Group();
        let ribbonGeometry=null;
        if(instance.ribbonVertices){
          ribbonGeometry=new THREE.BufferGeometry();
          ribbonGeometry.setAttribute('position',new THREE.Float32BufferAttribute(instance.ribbonVertices,3));
          ribbonGeometry.setAttribute('uv',new THREE.Float32BufferAttribute(new Float32Array(20),2));
          ribbonGeometry.setIndex(RIBBON_STRIP_INDICES);
          geometries.add(ribbonGeometry);
          const mesh=new THREE.Mesh(ribbonGeometry,material);mesh.matrixAutoUpdate=false;mesh.matrix.identity();mesh.frustumCulled=false;mesh.renderOrder=20;root.add(mesh);
        }else{
          for(const geometry of template.geometry){const mesh=new THREE.Mesh(geometry,material);mesh.matrixAutoUpdate=false;mesh.renderOrder=20;root.add(mesh);}
        }
        world.add(root);node={root,material,ribbonGeometry};nodes.set(instance.id,node);
      }
      const end=Math.max(1,instance.effect.frameCount-1);
      const maxFrame=Math.max(0,instance.effect.frameCount-1);
      const looping=Boolean(instance.persistent||(event.linked&&owner?.active&&owner.group===event.group));
      const baseU=Number.isFinite(instance.frameFloat)?instance.frameFloat:instance.frame;
      const rawU=baseU+(subTickSec>0?subTickSec*SETTINGS.updatesPerSecond:0);
      const u=looping?(((rawU%end)+end)%end):Math.max(0,Math.min(maxFrame,rawU));
      const f0=Math.floor(u+1e-9),f1=looping&&f0+1>=end?0:Math.min(maxFrame,f0+1);
      const alpha=f0===f1||f0>u?0:Math.max(0,Math.min(1,u-f0));
      const setting=interpolateEffSettings(instance.effect.settings,f0,f1,alpha,effSettingScratch);
      // 516-native-effect-draw + 517: D3DRS_TEXTUREFACTOR sets (a,a,a,a) so COLOROP=MODULATE(TEXTURE,TFACTOR) scales RGB by alpha too.
      const texAlpha=Math.max(0,Math.min(255,Math.trunc(setting[0]*255)))/255;
      node.material.opacity=texAlpha;
      node.material.color.setRGB(texAlpha,texAlpha,texAlpha);
      const texture=template.maps[setting[5]]??null;
      if(node.material.map!==texture){node.material.map=texture;node.material.needsUpdate=true;}
      if(node.ribbonGeometry){
        node.root.position.set(0,0,0);node.root.scale.set(1,1,1);node.root.quaternion.identity();
        const fc=Math.max(1,instance.effect.frameCount);
        const u0=(fc-1-u)/fc,u1=(fc-u)/fc,du=u1-u0;
        const uv=node.ribbonGeometry.getAttribute('uv');
        for(let k=0;k<5;k++){
          const uvCoord=(k/4)*du+u0;
          uv.setXY(k*2,uvCoord,1);uv.setXY(k*2+1,uvCoord,0);
        }
        uv.needsUpdate=true;
        const mesh=node.root.children[0];
        if(mesh){mesh.matrix.identity();mesh.matrixWorldNeedsUpdate=true;}
        continue;
      }
      const follow=!!event.flags[3],overridePose=follow&&poseOverrides?.get(instance.key);
      const pose=overridePose||(follow&&owner?owner.pose:instance.captured);
      const actorScale=pose.scale??1;
      anchor.copy(matrix(pose));
      // D4/D0 select the native full bone binding used by Surge's Bone06 flame.
      if(follow&&event.flags[2]&&event.bone&&owner){
        const clip=owner.model?.motion?.groups?.[pose.group];
        const track=!owner.boneMatrixAt&&clip?owner.model?.motion?.decoded?.get(event.bone):null;
        if(track&&clip){
          const sample=sampleClipFrames(clip,pose.frameTime,SETTINGS.updatesPerSecond,[0,1,2,28,31,75].includes(pose.group));
          anchor.multiply(boneMatrix.fromArray(interpolateTrackMatrix(track,sample.f0,sample.f1,sample.alpha,effBoneScratch)));
        }else{
          const bMat=effectBoneMatrix(owner,event.bone,clipFrame(owner.model,pose));
          if(bMat)anchor.multiply(boneMatrix.fromArray(bMat));
        }
      }else if(instance.bone){
        anchor.multiply(boneMatrix.fromArray(instance.bone));
      }
      eventMatrix.fromArray(event.matrix);anchor.multiply(eventMatrix);
      point.setFromMatrixPosition(anchor);
      if(actorScale!==1){
        point.set(pose.x+(point.x-pose.x)*actorScale,pose.y+(point.y-pose.y)*actorScale,pose.z+(point.z-pose.z)*actorScale);
      }
      node.root.position.copy(point);
      const scalar=event.scale*actorScale;
      node.root.scale.set(setting[1]*scalar,setting[2]*scalar,setting[3]*scalar);
      rotMatrix.extractRotation(anchor);
      node.root.quaternion.setFromRotationMatrix(rotMatrix);
      if(event.flags[6]){
        // Native507 event E0 enables the camera-facing transform (e.g. smoke).
        // EFF header+5 is a separate mesh-animation flag, not a billboard flag.
        const toward=camera.getWorldDirection(billboardDir).negate();toward.z=-toward.z;
        billboard.setFromUnitVectors(axisY,toward);node.root.quaternion.premultiply(billboard);
      }
      node.root.rotateY(setting[4]*Math.PI/180);
      // Native530 assembly at454b53..454b7b selects this mesh's frame*64 matrix
      // as the left operand before multiplying by the instance transform.
      for(let i=0;i<node.root.children.length;i++){
        const mesh=node.root.children[i];
        if(instance.effect.matrixAnimated){
          interpolateTrackMatrix(template.tracks[i],f0,f1,alpha,effMatrixScratch);
          mesh.matrix.fromArray(effMatrixScratch);
        }else mesh.matrix.identity();
        mesh.matrixWorldNeedsUpdate=true;
      }
    }
  }
  return {timeline,step:(dt,entries,quality)=>timeline.step(dt,entries,quality),draw,
    reset(){timeline.reset();for(const [id,node]of nodes)remove(id,node);},
    dispose(){for(const [id,node]of nodes)remove(id,node);}};
}

export function actorShadow({world,map,radius,geometries,materials,monster=false}){
  // 47c944/47c95b place the player quad at +/- half the BON width.
  const span=monster?radius*2:radius;
  const geometry=new THREE.PlaneGeometry(span,span);geometry.rotateX(-Math.PI/2);geometries.add(geometry);
  const material=new THREE.MeshBasicMaterial({map,transparent:true,depthWrite:false,side:THREE.DoubleSide,
    toneMapped:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1});materials.add(material);
  const node=new THREE.Mesh(geometry,material);world.add(node);node.name='Original actor shadow';
  // Native 47c870 submits the blob before the actor and its attachments.
  node.renderOrder=-1;
  return {node,update(actor,ground,visible=true,activeRadius=radius){
    node.visible=visible&&Number.isFinite(ground);if(!node.visible)return;
    node.position.set(actor.x,ground+5,actor.z);
    const height=Math.max(0,actor.y-ground);
    material.opacity=Math.max(0,1-height/200);
    node.scale.setScalar((activeRadius/radius)*(actor.scale??1)*(monster?1+height/1000:1));
  }};
}
