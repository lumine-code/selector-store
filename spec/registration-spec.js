const { it } = require("node:test");
const assert = require("node:assert/strict");
const { CompositeDisposable, Disposable } = require("@lumine-code/event-kit");
const SelectorStore = require("../lib/selector-store");
const { deepDefaults } = require("../lib/helpers");

it("keeps literal null, undefined, empty and escaped keys separate from whole-record reads", () => {
  const store = new SelectorStore();
  const values = { null: 1, undefined: 2, "": 3, "a.b": 4, "suffix:key": 5 };
  store.addProperties("a", { ".tag": values, ".tag\\:suffix": { key: 6 } });
  for (const [scope, path, value] of [
    [".tag", null, values],
    [".tag", "null", 1],
    [".tag", "undefined", 2],
    [".tag", undefined, values],
    [".tag", "", 3],
    [".tag", "a\\.b", 4],
    [".tag", "suffix:key", 5],
    [".tag:suffix", "key", 6],
  ]) {
    assert.deepEqual(store.getPropertyValue(scope, path), value);
    assert.deepEqual(
      store.getAll(scope, path).map((entry) => entry.value),
      [value],
    );
  }
});

it("reads only own selectors and keys, including names shared with Object.prototype", () => {
  const store = new SelectorStore();
  const inherited = Object.create({ ".hidden": { secret: true } });
  inherited[".own"] = Object.assign(Object.create({ foreign: true }), { own: 1 });
  const special = JSON.parse('{"__proto__":{"marker":2},"constructor":{"a":3},"toString":4}');
  store.addProperties("low", inherited);
  store.addProperties("low", { ["__proto__"]: special, constructor: { key: 42 } });
  store.addProperties("high", {
    ["__proto__"]: { ["__proto__"]: { second: 5 }, constructor: { b: 4 } },
  });
  assert.equal(store.getPropertyValue(".hidden", "secret"), undefined);
  assert.equal(store.getPropertyValue(".own", "own"), 1);
  assert.equal(store.getPropertyValue(".own", "foreign"), undefined);
  assert.equal(
    store.propertySets.find((set) => set.source === "low" && set.has("own")).get("foreign"),
    undefined,
  );
  assert.equal(store.getPropertyValue("__proto__", "__proto__.marker"), 2);
  assert.equal(store.getPropertyValue("__proto__", "constructor.a"), 3);
  assert.equal(store.getPropertyValue("constructor", "key"), 42);
  for (const result of [
    store.getPropertyValue("__proto__"),
    store.propertiesForSelector("__proto__"),
  ]) {
    assert.equal(Object.getPrototypeOf(result), Object.prototype);
    assert.deepEqual(result, {
      ["__proto__"]: { marker: 2, second: 5 },
      constructor: { a: 3, b: 4 },
      toString: 4,
    });
  }
  const bySource = store.propertiesForSource("low");
  assert.ok(Object.hasOwn(bySource, "__proto__"));
  assert.equal(Object.getPrototypeOf(bySource), Object.prototype);
  assert.deepEqual(bySource.__proto__, special);
  assert.equal(Object.prototype.marker, undefined);
  assert.equal(Object.prototype.second, undefined);
});

for (const key of ["constructor", "map"]) {
  it(`clones scoped array entries when a setting shadows ${key}`, () => {
    const store = new SelectorStore();
    const rows = new Array(4);
    rows[0] = { active: true };
    rows[2] = undefined;
    rows[key] = 3;
    store.addProperties("user", { ".tag": { rows: Object.freeze(rows) } });

    for (const copy of [
      store.propertiesForSource("user")[".tag"].rows,
      store.propertiesForSourceAndSelector("user", ".tag").rows,
      store.getPropertyValue(".tag", "rows"),
    ]) {
      assert.equal(copy.length, 4);
      assert.deepEqual(Object.keys(copy), ["0", "2"]);
      assert.deepEqual(copy[0], { active: true });
      copy[0].active = false;
      assert.equal(rows[0].active, true);
    }
  });
}

it("handles null-prototype dictionaries, frozen defaults and explicitly masked descendants", () => {
  const store = new SelectorStore();
  const record = Object.assign(Object.create(null), {
    branch: { enabled: true },
    key: { lower: 1 },
  });
  const branch = Object.freeze({ other: 2 });
  const defaults = Object.freeze({ key: branch });
  store.addProperties("defaults", { ".a": defaults });
  store.addProperties("language", { ".a": record });
  store.addProperties("user", { ".a": { key: { high: 3 }, branch: undefined, nil: null } });
  assert.deepEqual(store.getPropertyValue(".a", "key"), { high: 3, lower: 1, other: 2 });
  assert.equal(store.getPropertyValue(".a", "branch.enabled"), undefined);
  assert.equal(store.getPropertyValue(".a", "nil"), null);
  assert.deepEqual(
    store.getAll(".a", "branch.enabled").map(({ value }) => value),
    [undefined, true],
  );
  assert.deepEqual(record.key, { lower: 1 });
  assert.deepEqual(branch, { other: 2 });
  const target = { key: branch };
  deepDefaults(target, { key: { new: 7 } });
  assert.deepEqual(target.key, { other: 2, new: 7 });
  assert.deepEqual(branch, { other: 2 });
});

it("preserves exact-merge order, typed values, arrays and shallow comma overlays", () => {
  class Setting {
    constructor() {
      this.x = 7;
    }
  }
  const store = new SelectorStore();
  const instance = new Setting();
  const date = new Date(42);
  const low = { first: 1, config: { a: 1 }, array: [{ ignored: true }] };
  const high = Object.freeze({
    config: Object.freeze({ b: 2 }),
    array: [{ active: true }],
    instance,
    date,
    last: 2,
  });
  store.addProperties("source", { ".a.b": low, ".other": { config: { replaced: 1 } } });
  store.addProperties("source", { ".b.a": { config: null, nil: undefined } });
  store.addProperties("source", { ".a.b": high }, { priority: 2 });
  assert.equal(store.getPropertyValue(".a.b", "instance"), instance);
  assert.equal(store.getPropertyValue(".a.b", "date"), date);
  for (const result of [
    store.propertiesForSource("source")[".a.b"],
    store.propertiesForSourceAndSelector("source", ".b.a"),
    store.propertiesForSelector(".a.b"),
  ]) {
    assert.deepEqual(Object.keys(result), [
      "first",
      "config",
      "array",
      "nil",
      "instance",
      "date",
      "last",
    ]);
    assert.deepEqual(result.config, { a: 1, b: 2 });
    assert.deepEqual(result.instance, { x: 7 });
    assert.deepEqual(result.date, {});
    assert.deepEqual(result.array, [{ active: true }]);
    result.array[0].active = false;
    result.config.b = 8;
    assert.equal(high.array[0].active, true);
    assert.equal(high.config.b, 2);
  }
  assert.deepEqual(store.propertiesForSelector(".a.b, .other").config, { replaced: 1 });
  const singleton = store.propertiesForSourceAndSelector("source", ".other");
  singleton.config.replaced = 9;
  assert.equal(store.getPropertyValue(".other", "config.replaced"), 1);
});

it("treats a function as a leaf in either merge position without writing to it", () => {
  const handler = Object.freeze(Object.assign(() => 42, { own: true }));
  const store = new SelectorStore();
  store.addProperties("low", { ".a": { handler, settings: { old: 1 } } });
  store.addProperties("high", { ".a": { handler: { new: 2 }, settings: handler } });
  for (const result of [store.getPropertyValue(".a"), store.propertiesForSelector(".a")]) {
    assert.deepEqual(result.handler, { new: 2 });
    assert.equal(result.settings, handler);
    assert.equal(result.settings(), 42);
  }
  assert.deepEqual(Object.keys(handler), ["own"]);
});

it("keeps priority and repeated ancestor hits when classes are indexed and sources filtered", () => {
  const store = new SelectorStore();
  const sources = [
    ["wild", "*", 0],
    ["outer", ".root", 0],
    ["inner", ".part", 0],
    ["descendant", ".root .part", 0],
    ["direct", ".root > .part", 5],
    ["exclude", ".part:not(.skip)", 0],
    ["tag", "div", 0],
    ["language", ".c\\+\\+", 0],
  ];
  for (const [source, selector, priority] of sources)
    store.addProperties(source, { [selector]: { key: source } }, { priority });
  const chain = ".root div.part .part.skip .c++";
  const expected = store.getAll(chain, "key");
  const noise = store.addProperties(
    "noise",
    Object.fromEntries(Array.from({ length: 200 }, (_, i) => [".unused" + i, { key: "wrong" }])),
  );
  assert.equal(store.getPropertyValue(chain, "key"), "language");
  assert.deepEqual(store.getAll(chain, "key"), expected);
  assert.equal(expected.filter(({ value }) => value === "wild").length, 4);
  assert.equal(expected.filter(({ value }) => value === "inner").length, 2);
  assert.equal(expected.filter(({ value }) => value === "exclude").length, 1);
  assert.equal(
    store.getPropertyValue(chain, "key", { sources: ["descendant", "direct"] }),
    "descendant",
  );
  assert.equal(store.getPropertyValue(".root .part", "key"), "direct");
  const options = { sources: ["direct", "descendant"], excludeSources: ["direct"] };
  assert.equal(store.getPropertyValue(".root .part", "key", options), "descendant");
  options.excludeSources.length = 0;
  assert.equal(store.getPropertyValue(".root .part", "key", options), "direct");
  assert.deepEqual(store.getAll(chain, "key", { sources: [] }), []);
  noise.dispose();
  assert.deepEqual(store.getAll(chain, "key"), expected);
});

it("retires only its own registration after source replacement and invalidates each index", () => {
  const store = new SelectorStore();
  const previous = store.addProperties("same", { ".x, .y": { n: 1 }, ".other": { n: 4 } });
  assert.ok(previous instanceof CompositeDisposable);
  let disposed = 0;
  previous.add(new Disposable(() => disposed++));
  store.removePropertiesForSourceAndSelector("same", ".x, .y");
  const current = store.addProperties("same", { ".x, .y": { n: 2 } });
  assert.equal(store.getPropertyValue(".x", "n"), 2);
  assert.equal(store.propertiesForSelector(".x").n, 2);
  previous.dispose();
  previous.dispose();
  assert.equal(disposed, 1);
  assert.equal(store.propertiesForSelector(".other").n, undefined);
  assert.equal(store.getPropertyValue(".y", "n"), 2);
  current.dispose();
  assert.deepEqual(store.getAll(".x", "n"), []);
  assert.deepEqual(store.propertiesForSelector(".x"), {});
});

it("reports exact declarations by source in store order with normalized and repeated selectors", () => {
  const store = new SelectorStore();
  store.addProperties("first", { ".source.js": { editor: { tab: 4, size: 12 } } });
  store.addProperties("first", { ".js.source": { editor: { tab: 2 } } }, { priority: 2 });
  store.addProperties("second", { ".js.source": { editor: { tab: null } } }, { priority: 3 });
  store.addProperties("empty", { ".source.js": {} });
  store.addProperties("missing", { ".source": { fallback: true } });
  store.addProperties("first", {
    ".unrelated.longer.selector": {},
    ".aux": { editor: { only: 1 } },
  });
  store.addProperties("__proto__", { ".source.js": { own: undefined } });

  const bySource = store.propertiesBySourceForSelector(".js.source, .aux, .source.js");
  assert.deepEqual(
    [...bySource],
    [
      ["first", { editor: { size: 12, tab: 2 } }],
      ["second", { editor: { tab: null } }],
      ["__proto__", { own: undefined }],
    ],
  );
  bySource.get("first").editor.size = 0;
  bySource.clear();
  assert.equal(store.propertiesBySourceForSelector(".js.source").get("first").editor.size, 12);
  assert.deepEqual(store.propertiesBySourceForSelector(".source.js, .aux").get("first"), {
    editor: { only: 1 },
  });
  assert.deepEqual(store.propertiesBySourceForSelector(".missing"), new Map());
});

it("invalidates grouped source lookups on every registration and removal path", () => {
  const store = new SelectorStore();
  const selector = ".scope, .alt";
  function check() {
    const expected = new Map();
    for (const source of new Set(store.propertySets.map((set) => set.source))) {
      const properties = store.propertiesForSourceAndSelector(source, selector);
      if (Object.keys(properties).length) expected.set(source, properties);
    }
    assert.deepEqual([...store.propertiesBySourceForSelector(selector)], [...expected]);
    for (const [source, properties] of expected)
      assert.deepEqual(store.propertiesForSourceAndSelector(source, selector), properties);
  }
  check();
  const original = store.addProperties("user", { ".scope": { x: 1 }, ".alt": { y: 2 } });
  check();
  store.addProperties("workspace", { ".scope": { x: 3 } });
  check();
  store.removePropertiesForSourceAndSelector("user", ".scope");
  check();
  store.removePropertiesForSource("workspace");
  check();
  original.dispose();
  check();
  const next = new SelectorStore();
  next.addProperties("next", { ".scope": { data: 4 } });
  store.propertySets = next.propertySets.slice();
  store.bustCache();
  check();
});

it("rebuilds indexes after Config replaces the sorted propertySets array and busts its cache", () => {
  const store = new SelectorStore();
  const replacement = new SelectorStore();
  for (let i = 0; i < 60; i++) {
    store.addProperties("old", { [".old" + i]: { n: i } });
    replacement.addProperties("new", { [".new" + i]: { n: i } });
  }
  assert.deepEqual(store.getAll(".old2", "n"), [{ scopeSelector: ".old2", value: 2 }]);
  assert.equal(store.propertiesForSelector(".old2").n, 2);
  store.propertySets = replacement.propertySets.slice();
  store.bustCache();
  assert.deepEqual(store.getAll(".old2", "n"), []);
  assert.equal(store.getPropertyValue(".new2", "n"), 2);
  assert.equal(store.propertiesForSelector(".old2").n, undefined);
  assert.equal(store.propertiesForSourceAndSelector("new", ".new2").n, 2);
});

it("bounds query data across many scopes and paths and retains object identity on a hit", () => {
  const store = new SelectorStore();
  const config = { editor: { tabLength: 3 }, snippets: { go: { id: 17, body: "go()" } } };
  const registration = store.addProperties("pkg", { ".source.js": config });
  const scope = ".source.js .meta";
  const before = store.getPropertyValue(scope, "snippets");
  for (let i = 0; i < 1200; i++) {
    const other = scope + ".member" + i;
    const value = store.getPropertyValue(other, "snippets");
    assert.equal(value.go.id, 17);
    assert.equal(store.getPropertyValue(other, "snippets"), value);
    const all = store.getAll(other, "editor.tabLength");
    assert.equal(store.getAll(other, "editor.tabLength"), all);
    assert.equal(all[0].value, 3);
  }
  const refreshed = store.getPropertyValue(scope, "snippets");
  assert.deepEqual(refreshed, before);
  assert.equal(store.getPropertyValue(scope, "snippets"), refreshed);
  assert.ok(Object.keys(store.cache).length <= 1000);
  for (let i = 0; i < 1200; i++)
    assert.equal(store.getPropertyValue(scope, "missing" + i), undefined);
  assert.ok(store.recent.length <= 1000);
  registration.dispose();
  assert.equal(store.getPropertyValue(scope, "snippets"), undefined);
  assert.deepEqual(store.getAll(scope, "editor.tabLength"), []);
});
