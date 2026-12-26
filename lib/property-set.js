const { mergeProperties } = require("./helpers");
const { hasKeyPath, getValueAtKeyPath } = require("./key-path");

module.exports = class PropertySet {
  constructor(source, selector, properties) {
    this.source = source;
    this.selector = selector;
    this.properties = properties;
    this.name = source; // Supports deprecated usage.
  }

  matches(scope) {
    return this.selector.matches(scope);
  }

  compare(other) {
    return this.selector.compare(other.selector);
  }

  merge(other) {
    return new PropertySet(
      this.source,
      this.selector,
      mergeProperties([other.properties, this.properties]),
    );
  }

  static mergeAll(sets) {
    if (sets.length === 1) return sets[0];
    if (sets.length === 2) return sets[0].merge(sets[1]);
    const first = sets[0];
    const values = sets.map((set) => set.properties).reverse();
    return new PropertySet(first.source, first.selector, mergeProperties(values));
  }

  has(keyPath) {
    return hasKeyPath(this.properties, keyPath);
  }

  get(keyPath) {
    return getValueAtKeyPath(this.properties, keyPath);
  }
};
