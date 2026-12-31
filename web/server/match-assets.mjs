import fs from 'node:fs/promises';
import path from 'node:path';
import { MESHES_DIR } from './paths.mjs';
import {
  baseMercenarySpawns,
  makeWorld,
  nativeDynamicMapObjectDescriptors,
  sectorModelFile,
  sectorMercenarySpawn,
  sectorMonsterSpawns,
  sectorSpawnUnused,
} from '../src/sector-simulation.js';
import { decodeCombatMotion } from '../src/sector-combat.js';
import { sectorTransformCharacter, nativeTransformedModelDescriptor } from '../src/sector-transformation.js';
import { nativeFieldGunLoadout, FIELD_GUN_MUZZLE } from '../src/sector-field-gun.js';
import { roomGearRecord } from '../src/sector-gear.js';
import { nativeLocalRunStopAbility, nativeLocalWingRunAbility } from '../src/sector-run-stop.js';
import { nativeLocalQuickRecoveryAbility } from '../src/sector-recovery.js';
import { resolveSectorMapSpec, validateSectorMapRecord } from '../src/sector.js';

const MAPS_URL = new URL('../assets/ui/maps.json', import.meta.url);

const jsonCache = new Map();
const decodedModelCache = new Map();
let mapCatalogPromise = null;
let sharedGlobalsPromise = null;

async function readJsonCached(fileName) {
  if (!jsonCache.has(fileName)) {
    const promise = fs.readFile(path.join(MESHES_DIR, fileName), 'utf8').then(JSON.parse);
    jsonCache.set(fileName, promise);
  }
  return jsonCache.get(fileName);
}

async function readJsonOptional(fileName) {
  try {
    return await readJsonCached(fileName);
  } catch {
    return null;
  }
}

export async function getMapCatalog() {
  if (!mapCatalogPromise) {
    mapCatalogPromise = fs.readFile(MAPS_URL, 'utf8').then(JSON.parse);
  }
  return mapCatalogPromise;
}

export async function getSharedCombatGlobals() {
  if (!sharedGlobalsPromise) {
    sharedGlobalsPromise = Promise.all([
      readJsonCached('combat-labels.json'),
      readJsonCached('player-transformation.json'),
      readJsonCached('sector-field-guns.json'),
      readJsonCached('sector-bullet-effects.json'),
      readJsonOptional('transformed-models-catalogue.json'),
      readJsonOptional('sector-mercenaries.json'),
      readJsonOptional('sector-items.json'),
    ]).then(([labelContract, transformRules, fieldGunAssets, bulletEffectAssets, transformCatalogue, mercenaryAssets, itemModels]) => ({
      labelContract,
      transformRules,
      fieldGunAssets,
      bulletEffectAssets,
      transformCatalogue,
      mercenaryAssets,
      itemModels,
    }));
  }
  return sharedGlobalsPromise;
}

async function loadDecodedModel(fileName) {
  if (!fileName) return null;
  if (!decodedModelCache.has(fileName)) {
    const promise = readJsonOptional(fileName).then(data => (data ? decodeCombatMotion(data) : null));
    decodedModelCache.set(fileName, promise);
  }
  return decodedModelCache.get(fileName);
}

const mapBundleCache = new Map();

export async function loadMapBundle(rule, mapWireId) {
  const key = `${rule}:${mapWireId}`;
  if (mapBundleCache.has(key)) return mapBundleCache.get(key);

  const promise = (async () => {
    const catalog = await getMapCatalog();
    const tableKey = rule === 2 ? 'planet' : rule === 3 ? 'base' : 'battle';
    const records = catalog.tables?.[tableKey]?.records ?? [];
    const mapRecord = records.find(r => r.wireId === mapWireId) ?? records[0];
    if (!mapRecord) throw new Error(`Unknown map ${mapWireId} for rule ${rule}`);

    const { mapAssetPrefix, mapAssetId } = resolveSectorMapSpec(rule, mapRecord);
    const sectorData = await readJsonCached(`${mapAssetPrefix}-${mapAssetId}.json`);
    validateSectorMapRecord(rule, mapRecord, sectorData);

    const mapGeometry = [];
    if (sectorData.geometry?.length) {
      for (const entry of sectorData.geometry) {
        mapGeometry[entry.resource] = await readJsonCached(entry.file);
      }
    } else {
      mapGeometry[0] = await readJsonCached('data--maps--planet01_dun01--0000.json');
    }

    const valGeometry = [];
    for (const entry of sectorData.valGeometry ?? []) {
      valGeometry[entry.resource] = await readJsonCached(entry.file);
    }

    const fluidGeometry = sectorData.scene?.instances?.some(i => i.kind === 2)
      ? await readJsonCached(`${mapAssetPrefix}-fluids-${mapAssetId}.json`)
      : [];

    const dynamicDescriptors = nativeDynamicMapObjectDescriptors(sectorData, rule);
    const dynamicModels = (await Promise.all(dynamicDescriptors.map(async desc => ({
      ...desc,
      model: await readJsonOptional(desc.file),
    })))).filter(entry => entry.model);

    const monsterModels = new Map();
    const ids = [...new Set((sectorData.dungeon?.blocks ?? []).flatMap(b => b.valid ?? []))].filter(id => !sectorSpawnUnused(sectorData, id));
    const images = new Set();
    for (const id of ids) {
      const placement = sectorData.monsterPlacements?.find(p => p.id === id);
      const def = sectorData.monsterDefinitions?.records?.find(d => d.id === placement?.monster);
      if (def?.image) images.add(def.image);
    }
    for (const rec of sectorData.monsterDefinitions?.records ?? []) {
      if (rec?.image) images.add(rec.image);
    }

    await Promise.all([...images].map(async image => {
      const model = await loadDecodedModel(sectorModelFile(image));
      if (model) monsterModels.set(image, model);
    }));

    return {
      rule,
      mapWireId,
      mapRecord,
      sectorData,
      mapGeometry,
      valGeometry,
      fluidGeometry,
      dynamicModels,
      monsterModels,
    };
  })();

  mapBundleCache.set(key, promise);
  return promise;
}

export function createHeadlessWorld(bundle) {
  return makeWorld(
    bundle.sectorData,
    bundle.mapGeometry,
    bundle.valGeometry,
    bundle.dynamicModels,
    bundle.fluidGeometry,
  );
}

export function computeHeadlessSpawns(bundle, world, rule) {
  if (rule !== 2 && rule !== 3) return [];
  const allIds = [...new Set((bundle.sectorData.dungeon?.blocks ?? []).flatMap(b => b.valid ?? []))];
  return sectorMonsterSpawns(bundle.sectorData, world, allIds).filter(spawn => bundle.monsterModels.has(spawn.image));
}

export async function loadHeadlessMercenaries(catalogue,players,models) {
  const spawns = await Promise.all(players.map(async player => {
    const spawn = sectorMercenarySpawn(catalogue, player.character.equipment?.[15], player.slot, player.sim.spawn);
    if (!spawn) return null;
    const model = await loadDecodedModel(sectorModelFile(spawn.image));
    if (!model) return null;
    models.set(spawn.image, model);
    return spawn;
  }));
  return spawns.filter(Boolean);
}

export async function loadHeadlessBaseMercenaries(catalogue, sectorData, world, players, models) {
  const rawSpawns = baseMercenarySpawns(catalogue, sectorData, world, players);
  const loaded = await Promise.all(rawSpawns.map(async spawn => {
    const model = await loadDecodedModel(sectorModelFile(spawn.image));
    if (!model) return null;
    models.set(spawn.image, model);
    return spawn;
  }));
  return loaded.filter(Boolean);
}

export async function loadPlayerCombatBundle(character, roomPlayer) {
  const globals = await getSharedCombatGlobals();
  const botType = character.type ?? roomPlayer?.type ?? 1;
  const stem = ['hs', 'az', 'gr'][botType - 1] ?? 'hs';
  const equipment = roomPlayer?.equipment ?? character.equipment ?? Array(19).fill(0);
  const attackMin = character.attackMin ?? 40;
  const attackMax = character.attackMax ?? 60;
  const normalizedChar = {
    ...character,
    type: botType,
    equipment,
    attackMin,
    attackMax,
    defense: character.defense ?? 10,
    rangeAttack: character.rangeAttack ?? 0,
    transSpeed: character.transSpeed ?? 0,
    transformEfficiencyAbility: character.transformEfficiencyAbility ?? 0,
    preparationSpeed: character.preparationSpeed ?? 1000,
    alternateChance: character.alternateChance ?? 0,
    transformedAttackMin: character.transformedAttackMin ?? attackMin * 2,
    transformedAttackMax: character.transformedAttackMax ?? attackMax * 2,
    guardReduction: character.guardReduction ?? 0,
    criticalChance: character.criticalChance ?? 0,
    evade: character.evade ?? 0,
    transformGaugeCapacity: character.transformGaugeCapacity ?? 0,
    transDefense: character.transDefense ?? 0,
    transBotAttack: character.transBotAttack ?? 1000,
    activeSkill: character.activeSkill ?? 0,
    counterGuardAbility: character.counterGuardAbility ?? 0,
    guardTurnAbility: character.guardTurnAbility ?? 0,
    runStopAbility: character.runStopAbility ?? (Array.isArray(equipment) && equipment.length === 19 ? nativeLocalRunStopAbility(equipment) : 0),
    wingRunAbility: character.wingRunAbility ?? (Array.isArray(equipment) && equipment.length === 19 ? nativeLocalWingRunAbility(equipment) : 0),
    quickRecoveryAbility: character.quickRecoveryAbility ?? (Array.isArray(equipment) && equipment.length === 19 ? nativeLocalQuickRecoveryAbility(equipment) : 0),
    passiveA8: Boolean(character.passiveA8 ?? [0x3d3014, 0x3d302f, 0x3d3032].includes(equipment?.[11])),
    passiveB0: Boolean(character.passiveB0 ?? equipment?.[11] === 0x3d3016),
  };
  const resolvedChar = sectorTransformCharacter(normalizedChar, { ...roomPlayer, equipment, type: botType }, globals.transformRules, {
    catalogue: globals.transformCatalogue,
  });

  const normalModel = await loadDecodedModel(`sector-${stem}.json`);
  const defaultTransformed = await loadDecodedModel(`sector-${stem}-transformed.json`);

  const primaryDesc = resolvedChar.transformDescriptor ?? nativeTransformedModelDescriptor({ botType, equipment, alternateModel: 0, specialMode: 0 });
  const altDesc = resolvedChar.alternateTransformDescriptor ?? nativeTransformedModelDescriptor({ botType, equipment, alternateModel: 1, specialMode: 0 });

  const primaryTransformed = (resolvedChar.transformSupport && primaryDesc?.file && primaryDesc.file !== `sector-${stem}-transformed.json`)
    ? ((await loadDecodedModel(primaryDesc.file)) ?? defaultTransformed)
    : defaultTransformed;
  const altTransformed = (resolvedChar.transformSupport && resolvedChar.alternateChance > 0 && altDesc?.file)
    ? await loadDecodedModel(altDesc.file)
    : null;

  const transformedModels = new Map();
  if (primaryDesc?.key && primaryTransformed) transformedModels.set(primaryDesc.key, primaryTransformed);
  if (altDesc?.key && altTransformed) transformedModels.set(altDesc.key, altTransformed);

  const gunId = roomGearRecord(equipment)?.gear?.gun ?? 0;
  const fieldGun = gunId && globals.fieldGunAssets
    ? nativeFieldGunLoadout(globals.fieldGunAssets, gunId, resolvedChar.rangeAttack ?? 0, normalModel.motion.decoded.has(FIELD_GUN_MUZZLE))
    : null;

  return {
    character: resolvedChar,
    normalModel,
    transformedModel: primaryTransformed,
    alternateTransformedModel: altTransformed,
    transformedModels,
    fieldGun,
    globals,
  };
}
