// Equipped parts inside the Sector.
//
// 422950 builds the preview/part record from the character sheet and 4a2350
// loads data/models/<bot>_<model %03d>_<part>.bsc for head, body and arm
// (REA1833-1836). The same part record drives the in-match body, so the Sector
// player draws the equipped part meshes on the starter skeleton instead of the
// default _000_ parts. Part BSC meshes are named after the bone they ride on.
// Stats need no client work: the supplied server folds item scripts into the
// 2ee1 character sheet (BotClass hp+hpb, attmin+attminb ...), which 47ddc0
// reads for local combat, and the sheet is reloaded after every equip.
import {previewParts} from './native-inventory-view.js';

export const SECTOR_PART_KEYS=Object.freeze(['head','body','arm']);

// Returns {head:'hs_010_head',...} for the parts that differ from the starter
// _000_ model, or an empty object when nothing non-default is equipped.
export function sectorEquippedParts(equipment,botType){
  if(!equipment)return {};
  const parts=previewParts(equipment,botType),changed={};
  for(const key of SECTOR_PART_KEYS)if(parts[key]&&!/_000_/.test(parts[key]))changed[key]=parts[key];
  return changed;
}

export function sectorPartFile(name){return `data--models--${name}.json`;}

// base: the exported Sector body (meshes tagged with part and boneName and the
// packed motion). partModels: {head:exportedPartModel,...}. A part whose meshes
// name a bone missing from the starter skeleton keeps the default meshes.
export function sectorEquippedModel(base,partModels){
  const decoded=base?.motion?.decoded instanceof Map?base.motion.decoded:null;
  const tracks=base?.motion?.tracks??{};
  const hasBone=boneName=>decoded?decoded.has(boneName):Object.hasOwn(tracks,boneName);
  const replaced=new Map();
  for(const [part,model] of Object.entries(partModels??{})){
    if(!SECTOR_PART_KEYS.includes(part)||!Array.isArray(model?.meshes)||!model.meshes.length)continue;
    const meshes=model.meshes.map(mesh=>({...mesh,part,boneName:mesh.boneName??mesh.name}));
    if(meshes.every(mesh=>hasBone(mesh.boneName)))replaced.set(part,meshes);
  }
  if(!replaced.size)return base;
  const meshes=[];
  for(const mesh of base.meshes){if(!replaced.has(mesh.part))meshes.push(mesh);}
  for(const list of replaced.values())meshes.push(...list);
  return {...base,meshes,equippedParts:[...replaced.keys()]};
}
