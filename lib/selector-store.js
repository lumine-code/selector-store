const { parse, Selector } = require("@lumine-code/selector-kit");
const { Disposable, CompositeDisposable } = require("@lumine-code/event-kit");
const PropertySet = require("./property-set");
const { splitKeyPath } = require("./key-path");
const { isPlainObject, checkValueAtKeys, deepDefaults, deepClone, setOwn } = require("./helpers");

const MAX_RESULTS = 1000;
const MAX_SCOPES = 128;
const MAX_MATCHES = 512;
const ALL_SOURCES = Symbol("all sources");
const WHOLE_RECORD = Symbol("whole record");
const ESCAPE = /[-!"#$%&'*+,/:;=?@|^~()<>{}[\]]/g;

function compare(a, b) {
  return a.compare(b);
}

function groupBySelector(sets, source, requested) {
  const groups = new Map();
  for (const set of sets) {
    if (source !== ALL_SOURCES && set.source !== source) continue;
    const selector = set.selector.toString() || "*";
    if (requested && !requested.has(selector)) continue;
    let group = groups.get(selector);
    if (!group) groups.set(selector, (group = []));
    group.push(set);
  }
  return groups;
}

// Group by source first, including its non-matching selectors. This keeps the
// source order of propertySets even if a later entry supplies the first hit.
function groupBySource(sets) {
  const sources = Map.groupBy(sets, (set) => set.source);
  for (const [source, entries] of sources) {
    sources.set(source, groupBySelector(entries, ALL_SOURCES));
  }
  return sources;
}

// A required class anywhere in a selector must occur somewhere in a matching
// scope chain. Index one class per set, preferring the smallest bucket. The
// selector itself still decides all matches, including combinators and :not.
function indexClasses(sets) {
  const classes = new Map();
  const fallback = [];
  for (let i = 0; i < sets.length; i++) {
    let bucket = fallback;
    for (const part of sets[i].selector.selector ?? []) {
      for (const name of part.classList ?? []) {
        let group = classes.get(name);
        if (!group) classes.set(name, (group = []));
        if (bucket === fallback || group.length < bucket.length) bucket = group;
      }
    }
    bucket.push(i);
  }
  return { classes, fallback };
}

module.exports = class SelectorStore {
  constructor() {
    this.propertySets = [];
    this.bustCache();
  }

  // Register selector-to-property mappings. The returned composite owns only
  // this call's sets, even if a source is removed and registered again.
  addProperties(source, propertiesBySelector, options) {
    const added = [];
    for (const text of Object.keys(propertiesBySelector ?? {})) {
      const properties = propertiesBySelector[text];
      for (const selector of Selector.create(text, options)) {
        added.push(new PropertySet(source, selector, properties));
      }
    }
    this.bustCache();
    if (!added.length) return new CompositeDisposable();

    // Keep the observable array in precedence order without re-sorting the
    // whole store for every small registration.
    const sets = this.propertySets;
    if (added.length < 8) {
      for (const set of added) {
        let low = 0;
        let high = sets.length;
        while (low < high) {
          const mid = Math.floor((low + high) / 2);
          if (sets[mid].compare(set) <= 0) low = mid + 1;
          else high = mid;
        }
        sets.splice(low, 0, set);
      }
    } else {
      for (const set of added) sets.push(set);
      sets.sort(compare);
    }
    return new CompositeDisposable(new Disposable(() => this.removeSets(added)));
  }

  addPropertySet(set) {
    this.bustCache();
    this.propertySets.push(set);
    return new Disposable(() => this.removeSets([set]));
  }

  removeSets(removed) {
    const sets = this.propertySets;
    if (removed.length === 1) {
      const index = sets.indexOf(removed[0]);
      if (index >= 0) sets.splice(index, 1);
    } else {
      const retired = new Set(removed);
      let keep = 0;
      for (const set of sets) {
        if (!retired.has(set)) sets[keep++] = set;
      }
      sets.length = keep;
    }
    this.bustCache();
  }

  // Each position is an index in propertySets, so combining buckets also
  // preserves the order of stores assembled by Config before bustCache().
  candidates(scopes) {
    const sets = this.propertySets;
    if (sets.length < 32) return sets;
    const { classes, fallback } = (this.classIndex ??= indexClasses(sets));
    if (!classes.size || fallback.length >= sets.length / 2) return sets;
    const seen = new Set();
    const positions = fallback.slice();
    for (const scope of scopes) {
      for (const name of scope.classList ?? []) {
        if (seen.has(name)) continue;
        seen.add(name);
        const bucket = classes.get(name);
        if (!bucket) continue;
        if (positions.length + bucket.length > sets.length / 2) return sets;
        for (const position of bucket) positions.push(position);
      }
    }
    positions.sort((a, b) => a - b);
    return positions.map((position) => sets[position]);
  }

  // Cache only complete traversals. A primitive property can stop at the
  // first hit, whereas getAll must retain every hit at every ancestor.
  *matchingSets(scopeChain) {
    const cache = this.matches;
    const cached = cache.get(scopeChain);
    if (cached) {
      yield* cached;
      return;
    }
    const scopes = this.parseScopeChain(scopeChain);
    const candidates = this.candidates(scopes);
    const matches = [];
    while (scopes.length) {
      for (const set of candidates) {
        if (set.matches(scopes)) {
          if (matches.length <= MAX_MATCHES) matches.push(set);
          yield set;
        }
      }
      scopes.pop();
    }
    if (matches.length <= MAX_MATCHES) {
      if (cache.size >= MAX_SCOPES) cache.delete(cache.keys().next().value);
      cache.set(scopeChain, matches);
    }
  }

  // Walk the scope chain from leaf to root. A dotted key path can escape
  // literal dots. A null or omitted path addresses the whole property set.
  getPropertyValue(scopeChain, keyPath, options) {
    return this.query(scopeChain, keyPath, options, false);
  }

  // Return each value with its selector in descending precedence order.
  getAll(scopeChain, keyPath, options) {
    return this.query(scopeChain, keyPath, options, true);
  }

  query(scopeChain, keyPath, options, all) {
    const { sources, excludeSources } = options ?? {};
    const filtered = sources != null || excludeSources != null;
    return this.withCaching(
      scopeChain,
      filtered,
      () => {
        const keys = splitKeyPath(keyPath);
        let merged;
        const values = all ? [] : null;
        for (const set of this.matchingSets(scopeChain)) {
          if (excludeSources?.includes(set.source) || (sources && !sources.includes(set.source)))
            continue;
          const [value, present] = checkValueAtKeys(set.properties, keys);
          if (!present) continue;
          if (all) {
            values.push({ scopeSelector: set.selector.toString(), value });
          } else if (merged === undefined) {
            merged = deepClone(value);
            if (!isPlainObject(merged)) return merged;
          } else {
            deepDefaults(merged, value);
          }
        }
        return all ? values : merged;
      },
      all ? "all" : "value",
      keyPath ?? WHOLE_RECORD,
    );
  }

  // Return properties grouped by normalized selector for a single source.
  propertiesForSource(source) {
    const result = {};
    const groups = this.bySource
      ? this.bySource.get(source)
      : groupBySelector(this.propertySets, source);
    for (const [name, group] of groups ?? []) setOwn(result, name, this.propertiesOf(group));
    return result;
  }

  propertiesOf(group) {
    return group.length === 1
      ? deepClone(group[0].properties)
      : PropertySet.mergeAll(group).properties;
  }

  propertiesForSourceAndSelector(source, scopeSelector) {
    const selectors = Selector.create(scopeSelector).map(String);
    // Config reads a single source immediately before writing it. Avoid
    // indexing unrelated packages just to discard the index on that write.
    const groups = this.bySource
      ? this.bySource.get(source)
      : groupBySelector(this.propertySets, source, new Set(selectors));
    return this.exactProperties(groups, selectors) ?? {};
  }

  // Return a fresh snapshot for each source declaring any of these exact
  // selectors. Cache the registrations only, never the editable results.
  propertiesBySourceForSelector(scopeSelector) {
    const selectors = Selector.create(scopeSelector).map(String);
    const sources = (this.bySource ??= groupBySource(this.propertySets));
    const result = new Map();
    for (const [source, groups] of sources) {
      const properties = this.exactProperties(groups, selectors);
      if (properties) result.set(source, properties);
    }
    return result;
  }

  propertiesForSelector(scopeSelector) {
    const groups = (this.bySelector ??= groupBySelector(this.propertySets, ALL_SOURCES));
    return this.exactProperties(groups, Selector.create(scopeSelector).map(String)) ?? {};
  }

  exactProperties(groups, selectors) {
    if (!groups) return;
    let result;
    for (const selector of selectors) {
      const group = groups.get(selector);
      if (!group) continue;
      // Comma-separated branches overlay one another shallowly, in requested
      // order. Only repeated occurrences of the same selector merge deeply.
      const properties = this.propertiesOf(group);
      for (const key of Object.keys(properties ?? {}))
        setOwn((result ??= {}), key, properties[key]);
    }
    return result;
  }

  removePropertiesForSource(source) {
    this.bustCache();
    return (this.propertySets = this.propertySets.filter((set) => set.source !== source));
  }

  removePropertiesForSourceAndSelector(source, scopeSelector) {
    this.bustCache();
    const selectors = new Set(Selector.create(scopeSelector).map(String));
    this.propertySets = this.propertySets.filter(
      (set) => set.source !== source || !selectors.has(set.selector.toString()),
    );
  }

  mergeMatchingPropertySets(propertySets) {
    const result = {};
    for (const [name, group] of groupBySelector(propertySets, ALL_SOURCES)) {
      setOwn(result, name, PropertySet.mergeAll(group));
    }
    return result;
  }

  bustCache() {
    this.classIndex = null;
    this.bySource = null;
    this.bySelector = null;
    this.matches = new Map();
    this.recent = [];
    this.nextSlot = 0;
    return (this.cache = Object.create(null));
  }

  // Keep the scope, method and path separate. Concatenation confuses literal
  // "null" with a whole-record query and allows colons to cross boundaries.
  withCaching(scope, skipCache, callback, method = "custom", key = null) {
    if (skipCache) return callback();
    const cache = this.cache;
    const existing = cache[scope]?.[method];
    if (existing && Object.hasOwn(existing, key)) return existing[key];
    const value = callback();
    if (this.cache !== cache) return value;
    // Evict one result at a time even when all requests share a scope.
    const oldest = this.recent[this.nextSlot];
    if (oldest) {
      delete oldest.table[oldest.key];
      if (--oldest.bucket.size === 0) delete cache[oldest.scope];
    }
    const bucket = (cache[scope] ??= { __proto__: null, size: 0 });
    const table = (bucket[method] ??= Object.create(null));
    table[key] = value;
    bucket.size++;
    this.recent[this.nextSlot] = { bucket, table, scope, key };
    this.nextSlot = (this.nextSlot + 1) % MAX_RESULTS;
    return value;
  }

  parseScopeChain(scopeChain) {
    const escaped = scopeChain.replace(ESCAPE, (match) => "\\" + match);
    return Array.from(parse(escaped)[0] ?? []);
  }
};
