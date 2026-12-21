// Configuración guardada en un JSON (en %APPDATA%\Lucero\lucero.json).
//
// Hay dos copias:
//   data   lo que está en uso ahora (los cambios se ven en vivo en las luces)
//   saved  lo que está escrito en el disco
// Los cambios del usuario sólo tocan "data" hasta que aprieta Guardar (commit).
// Los cambios del sistema (un dispositivo nuevo, la importación de SyncLight) se guardan solos (persist).
const fs = require('fs');
const path = require('path');

const clone = (v) => (v === undefined ? undefined : structuredClone(v));

function getAt(obj, keys) {
  return keys.reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

function setAt(obj, keys, value) {
  let o = obj;
  for (const k of keys.slice(0, -1)) {
    if (!isObject(o[k])) o[k] = {};
    o = o[k];
  }
  if (value === undefined) delete o[keys[keys.length - 1]];
  else o[keys[keys.length - 1]] = value;
}

class Store {
  constructor(file, defaults) {
    this.file = file;
    this.data = structuredClone(defaults);
    try {
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
      this.data = deepMerge(this.data, saved);
      this.isNew = false;
    } catch {
      this.isNew = true;
    }
    this.saved = clone(this.data);
  }

  get(key) {
    return key ? this.data[key] : this.data;
  }

  // Cambio en uso, todavía sin guardar.
  set(keys, value) {
    setAt(this.data, keys, clone(value));
  }

  // Cambio que se guarda en el acto (en uso y en disco).
  persist(keys, value) {
    setAt(this.data, keys, clone(value));
    setAt(this.saved, keys, clone(value));
    this.flush();
  }

  isDirty(keys) {
    return JSON.stringify(getAt(this.data, keys)) !== JSON.stringify(getAt(this.saved, keys));
  }

  // Guarda en disco lo que está en uso (sólo esa parte de la configuración).
  commit(keys) {
    setAt(this.saved, keys, clone(getAt(this.data, keys)));
    this.flush();
  }

  // Descarta lo que está en uso y vuelve a lo guardado.
  revert(keys) {
    setAt(this.data, keys, clone(getAt(this.saved, keys)));
  }

  flush() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.saved, null, 2));
    fs.renameSync(tmp, this.file);
  }
}

const isObject = (v) => v && typeof v === 'object' && !Array.isArray(v);

function deepMerge(base, patch) {
  if (!isObject(base) || !isObject(patch)) return patch === undefined ? base : patch;
  const out = { ...base };
  for (const [k, v] of Object.entries(patch)) out[k] = isObject(v) && isObject(base[k]) ? deepMerge(base[k], v) : v;
  return out;
}

module.exports = { Store, deepMerge };
