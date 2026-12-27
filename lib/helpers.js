const { splitKeyPath } = require("./key-path");

function isPlainObject(value) {
  if (value === null || typeof value !== "object") return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === null || prototype.constructor === Object;
}

// A property or selector named "__proto__" is data, including on objects
// returned to consumers that expect a normal Object prototype.
function setOwn(target, key, value) {
  if (key === "__proto__") {
    Object.defineProperty(target, key, {
      value,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  } else {
    target[key] = value;
  }
}

// A missing key allows fallback. A primitive (including null or undefined)
// along the path explicitly masks any descendants from a lower-priority source.
function checkValueAtKeyPath(object, keyPath) {
  return checkValueAtKeys(object, splitKeyPath(keyPath));
}

function checkValueAtKeys(object, keys) {
  for (const key of keys) {
    if (!isPlainObject(object)) return [undefined, true];
    if (!Object.hasOwn(object, key)) return [undefined, false];
    object = object[key];
  }
  return [object, true];
}

function deepClone(value, flattenInstances = false) {
  if (Array.isArray(value)) {
    // Scoped key paths can shadow both map and constructor. Copy only the
    // indexed entries, preserving holes and the original array length.
    const copy = new Array(value.length);
    for (let i = 0; i < copy.length; i++) {
      if (Object.hasOwn(value, i)) copy[i] = deepClone(value[i], flattenInstances);
    }
    return copy;
  }
  if (flattenInstances ? isRecord(value) : isPlainObject(value)) {
    const result = {};
    for (const key of Object.keys(value))
      setOwn(result, key, deepClone(value[key], flattenInstances));
    return result;
  }
  return value;
}

// The first matching value is cloned. A complete default branch can be
// shared until a later source actually adds something to that branch.
function deepDefaults(target, defaults) {
  mergeDefaults(target, defaults, false);
}

function mergeDefaults(target, defaults, copyOnWrite) {
  if (!isPlainObject(target) || !isPlainObject(defaults)) return target;
  let result = target;
  for (const key of Object.keys(defaults)) {
    let value = defaults[key];
    if (Object.hasOwn(result, key)) {
      const current = result[key];
      value = mergeDefaults(current, value, true);
      if (Object.is(value, current)) continue;
    }
    if (copyOnWrite && result === target) result = { ...target };
    setOwn(result, key, value);
  }
  return result;
}

function isRecord(value) {
  // Functions are leaves. Merging fields into a caller's function would
  // modify it in place, even when building a fresh property export.
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// Exact-selector exports historically copy class instances as records, while
// scope queries above preserve them by identity. Fold a whole group without
// copying the growing result after every registration. Lower-priority keys
// appear first, but the highest-priority value decides whether to recurse.
function mergeProperties(values) {
  const winner = values.at(-1);
  if (values.length === 1 || !isRecord(winner)) return deepClone(winner, true);
  const fields = new Map();
  for (const value of values) {
    if (!isRecord(value)) continue;
    for (const key of Object.keys(value)) {
      let group = fields.get(key);
      if (!group) fields.set(key, (group = []));
      group.push(value[key]);
    }
  }
  const result = {};
  for (const [key, group] of fields) setOwn(result, key, mergeProperties(group));
  return result;
}

module.exports = {
  isPlainObject,
  setOwn,
  checkValueAtKeyPath,
  checkValueAtKeys,
  deepClone,
  deepDefaults,
  mergeProperties,
};
