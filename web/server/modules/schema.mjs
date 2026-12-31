export const MODULE_ID_RE = /^[a-z0-9][a-z0-9-]{1,39}$/;
const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/;
const SUPPORTED_FIELD_TYPES = new Set(['boolean', 'integer', 'number', 'string', 'enum']);
const ENTRY_EXT_RE = /\.(?:mjs|js)$/i;
const CLIENT_ENTRY_EXT_RE = /\.js$/i;

function isSafeRelativeModulePath(value, extRe) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 160) return false;
  if (trimmed.includes('\0') || trimmed.includes(':') || trimmed.startsWith('/') || trimmed.startsWith('\\')) {
    return false;
  }
  if (/(^|[\\/])\.\.([\\/]|$)/.test(trimmed)) return false;
  return extRe.test(trimmed);
}

export function validateConfigFieldSchema(key, field) {
  if (typeof key !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(key)) {
    throw new RangeError(`Invalid module config field key: ${String(key)}`);
  }
  if (!field || typeof field !== 'object' || Array.isArray(field)) {
    throw new RangeError(`Config schema for '${key}' must be an object`);
  }
  if (!SUPPORTED_FIELD_TYPES.has(field.type)) {
    throw new RangeError(`Config schema '${key}' has unsupported type '${String(field.type)}'`);
  }
  const label = typeof field.label === 'string' && field.label.trim() ? field.label.trim() : key;
  if (label.length > 100 || CONTROL_CHAR_RE.test(label)) {
    throw new RangeError(`Config schema '${key}' label must be 1-100 printable characters`);
  }
  const description = typeof field.description === 'string' ? field.description.trim() : '';
  if (description.length > 240 || CONTROL_CHAR_RE.test(description)) {
    throw new RangeError(`Config schema '${key}' description must be at most 240 printable characters`);
  }

  if (field.type === 'boolean') {
    if (typeof field.default !== 'boolean') {
      throw new RangeError(`Boolean config field '${key}' requires a boolean default`);
    }
    return { type: 'boolean', label, ...(description ? { description } : {}), default: field.default };
  }

  if (field.type === 'integer') {
    const min = Number.isInteger(field.min) ? field.min : 0;
    const max = Number.isInteger(field.max) ? field.max : 1_000_000;
    if (min > max) {
      throw new RangeError(`Integer config field '${key}' has min > max`);
    }
    if (!Number.isInteger(field.default) || field.default < min || field.default > max) {
      throw new RangeError(`Integer config field '${key}' default must be an integer between ${min} and ${max}`);
    }
    return { type: 'integer', label, ...(description ? { description } : {}), min, max, default: field.default };
  }

  if (field.type === 'number') {
    const min = typeof field.min === 'number' && Number.isFinite(field.min) ? field.min : 0;
    const max = typeof field.max === 'number' && Number.isFinite(field.max) ? field.max : 1_000_000;
    if (min > max) {
      throw new RangeError(`Number config field '${key}' has min > max`);
    }
    if (typeof field.default !== 'number' || !Number.isFinite(field.default) || field.default < min || field.default > max) {
      throw new RangeError(`Number config field '${key}' default must be a number between ${min} and ${max}`);
    }
    const step = typeof field.step === 'number' && Number.isFinite(field.step) && field.step > 0 ? field.step : undefined;
    return {
      type: 'number',
      label,
      ...(description ? { description } : {}),
      min,
      max,
      ...(step !== undefined ? { step } : {}),
      default: field.default,
    };
  }

  if (field.type === 'string') {
    const maxLength = Number.isInteger(field.maxLength) && field.maxLength > 0 ? Math.min(field.maxLength, 1024) : 120;
    if (typeof field.default !== 'string' || field.default.length > maxLength || CONTROL_CHAR_RE.test(field.default)) {
      throw new RangeError(`String config field '${key}' default must be at most ${maxLength} printable characters`);
    }
    return { type: 'string', label, ...(description ? { description } : {}), maxLength, default: field.default };
  }

  if (!Array.isArray(field.values) || field.values.length < 1 || !field.values.every((v) => typeof v === 'string' && v.length > 0 && !CONTROL_CHAR_RE.test(v))) {
    throw new RangeError(`Enum config field '${key}' requires a non-empty array of printable string values`);
  }
  if (!field.values.includes(field.default)) {
    throw new RangeError(`Enum config field '${key}' default must be one of: ${field.values.join(', ')}`);
  }
  return {
    type: 'enum',
    label,
    ...(description ? { description } : {}),
    values: [...field.values],
    default: field.default,
  };
}

export function validateConfigSchema(configSchema) {
  if (configSchema === undefined || configSchema === null) return {};
  if (typeof configSchema !== 'object' || Array.isArray(configSchema)) {
    throw new RangeError('configSchema must be an object');
  }
  const normalized = {};
  for (const [key, field] of Object.entries(configSchema)) {
    normalized[key] = validateConfigFieldSchema(key, field);
  }
  return normalized;
}

export function getModuleConfigDefaults(configSchema = {}) {
  const defaults = {};
  for (const [key, field] of Object.entries(configSchema ?? {})) {
    defaults[key] = field.default;
  }
  return defaults;
}

export function validateModuleConfig(configSchema = {}, input = {}) {
  if (input !== undefined && input !== null && (typeof input !== 'object' || Array.isArray(input))) {
    throw new RangeError('Module config must be an object');
  }
  const source = input && typeof input === 'object' ? input : {};
  const normalizedSchema = validateConfigSchema(configSchema);
  const out = {};
  for (const [key, field] of Object.entries(normalizedSchema)) {
    const raw = Object.hasOwn(source, key) ? source[key] : field.default;
    if (field.type === 'boolean') {
      if (typeof raw !== 'boolean') {
        throw new RangeError(`${key} must be a boolean`);
      }
      out[key] = raw;
    } else if (field.type === 'integer') {
      if (!Number.isInteger(raw) || raw < field.min || raw > field.max) {
        throw new RangeError(`${key} must be an integer between ${field.min} and ${field.max}`);
      }
      out[key] = raw;
    } else if (field.type === 'number') {
      if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < field.min || raw > field.max) {
        throw new RangeError(`${key} must be a number between ${field.min} and ${field.max}`);
      }
      out[key] = raw;
    } else if (field.type === 'string') {
      if (typeof raw !== 'string') {
        throw new RangeError(`${key} must be a string`);
      }
      const trimmed = raw.trim();
      if (trimmed.length > field.maxLength || CONTROL_CHAR_RE.test(trimmed)) {
        throw new RangeError(`${key} must be at most ${field.maxLength} printable characters`);
      }
      out[key] = trimmed;
    } else if (field.type === 'enum') {
      if (typeof raw !== 'string' || !field.values.includes(raw)) {
        throw new RangeError(`${key} must be one of: ${field.values.join(', ')}`);
      }
      out[key] = raw;
    }
  }
  return out;
}

export function validateModuleManifest(manifest, { requireEntry = false } = {}) {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    throw new RangeError('Module manifest must be an object');
  }
  const id = typeof manifest.id === 'string' ? manifest.id.trim() : '';
  if (!MODULE_ID_RE.test(id)) {
    throw new RangeError(`Invalid module id '${id}'. Must match ${MODULE_ID_RE}`);
  }
  const name = typeof manifest.name === 'string' ? manifest.name.trim() : '';
  if (!name || name.length > 80 || CONTROL_CHAR_RE.test(name)) {
    throw new RangeError(`Module '${id}' name must be 1-80 printable characters`);
  }
  const version = typeof manifest.version === 'string' ? manifest.version.trim() : '1.0.0';
  if (!version || version.length > 32 || CONTROL_CHAR_RE.test(version)) {
    throw new RangeError(`Module '${id}' version must be 1-32 printable characters`);
  }
  const description = typeof manifest.description === 'string' ? manifest.description.trim() : '';
  if (description.length > 400 || CONTROL_CHAR_RE.test(description)) {
    throw new RangeError(`Module '${id}' description must be at most 400 printable characters`);
  }
  const defaultEnabled = manifest.defaultEnabled === true;
  if (manifest.defaultEnabled !== undefined && typeof manifest.defaultEnabled !== 'boolean') {
    throw new RangeError(`Module '${id}' defaultEnabled must be a boolean`);
  }

  let entry = null;
  if (manifest.entry !== undefined && manifest.entry !== null && manifest.entry !== '') {
    if (!isSafeRelativeModulePath(manifest.entry, ENTRY_EXT_RE)) {
      throw new RangeError(`Module '${id}' entry must be a safe relative .mjs/.js path`);
    }
    entry = manifest.entry.trim().replace(/\\/g, '/');
  } else if (requireEntry) {
    throw new RangeError(`Module '${id}' requires an entry field`);
  }

  let clientEntry = null;
  if (manifest.clientEntry !== undefined && manifest.clientEntry !== null && manifest.clientEntry !== '') {
    if (!isSafeRelativeModulePath(manifest.clientEntry, CLIENT_ENTRY_EXT_RE)) {
      throw new RangeError(`Module '${id}' clientEntry must be a safe relative .js path`);
    }
    clientEntry = manifest.clientEntry.trim().replace(/\\/g, '/');
  }

  const configSchema = validateConfigSchema(manifest.configSchema);
  const adminActions = Array.isArray(manifest.adminActions)
    ? manifest.adminActions
        .filter((a) => a && typeof a === 'object' && typeof a.id === 'string' && typeof a.label === 'string' && typeof a.path === 'string')
        .map((a) => ({
          id: a.id.trim(),
          label: a.label.trim().slice(0, 80),
          method: typeof a.method === 'string' ? a.method.toUpperCase() : 'POST',
          path: a.path.trim(),
        }))
    : [];

  return {
    id,
    name,
    version,
    description,
    defaultEnabled,
    ...(entry ? { entry } : {}),
    ...(clientEntry ? { clientEntry } : {}),
    configSchema,
    ...(adminActions.length ? { adminActions } : {}),
  };
}
