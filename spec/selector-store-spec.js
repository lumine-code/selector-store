const assert = require("node:assert/strict");
const { beforeEach, describe, it } = require("node:test");

var SelectorStore;

SelectorStore = require("../lib/selector-store");

describe("SelectorStore", function () {
  var store;
  store = null;
  beforeEach(function () {
    return (store = new SelectorStore());
  });
  describe("::getPropertyValue(scopeChain, keyPath)", function () {
    it("returns the property with the most specific scope selector for the given scope chain", function () {
      store.addProperties("test", {
        ".c": {
          x: {
            y: 3,
          },
        },
        ".b .c": {
          x: {
            y: 2,
          },
        },
        ".a .b .c": {
          x: {
            y: 1,
          },
        },
        ".a .b .c.d": {
          x: {
            y: 0,
          },
        },
      });
      assert.equal(store.getPropertyValue(".a .b .c.d", "x.y"), 0);
      assert.equal(store.getPropertyValue(".a .b .c", "x.y"), 1);
      assert.equal(store.getPropertyValue(".other .b .c", "x.y"), 2);
      assert.equal(store.getPropertyValue(".other .stuff .c", "x.y"), 3);
    });
    it("returns properties that match parent scopes if none match the exact scope", function () {
      store.addProperties("test", {
        ".a .b.c": {
          x: {
            y: 3,
          },
        },
        ".d.e": {
          x: {
            y: 2,
          },
        },
        ".f": {
          x: {
            y: 1,
          },
        },
      });
      assert.equal(store.getPropertyValue(".a .b.c .d.e .f", "x.y"), 1);
      assert.equal(store.getPropertyValue(".a .b.c .d.e .g", "x.y"), 2);
      assert.equal(store.getPropertyValue(".a .b.c .d.x .g", "x.y"), 3);
      assert.equal(store.getPropertyValue(".y", "x.y"), undefined);
    });
    it("deep-merges all values for the given key path", function () {
      store.addProperties("test1", {
        ".a": {
          t: {
            u: {
              v: 1,
            },
          },
        },
      });
      store.addProperties("test2", {
        ".a .b": {
          t: {
            u: {
              w: 2,
            },
          },
        },
      });
      store.addProperties("test3", {
        ".a .b .c": {
          t: {
            x: 3,
          },
        },
      });
      assert.deepEqual(store.getPropertyValue(".a .b .c", "t.u"), {
        v: 1,
        w: 2,
      });
      assert.deepEqual(store.getPropertyValue(".a .b .c", "t"), {
        u: {
          v: 1,
          w: 2,
        },
        x: 3,
      });
      assert.deepEqual(store.getPropertyValue(".a .b .c", null), {
        t: {
          u: {
            v: 1,
            w: 2,
          },
          x: 3,
        },
      });
      store.addProperties("test4", {
        ".a .b .c": {
          t: {
            u: false,
          },
        },
      });
      assert.equal(store.getPropertyValue(".a .b .c", "t.u"), false);
      assert.deepEqual(store.getPropertyValue(".a .b .c", "t"), {
        u: false,
        x: 3,
      });
      assert.deepEqual(store.getPropertyValue(".a .b .c", null), {
        t: {
          u: false,
          x: 3,
        },
      });
      store.removePropertiesForSource("test3");
      assert.deepEqual(store.getPropertyValue(".a .b .c", "t"), {
        u: false,
      });
      store.addProperties("test5", {
        ".a .b .c": {
          t: null,
        },
      });
      assert.deepEqual(store.getPropertyValue(".a .b .c", "t.u"), void 0);
      assert.deepEqual(store.getPropertyValue(".a .b .c", "t"), null);
      assert.deepEqual(store.getPropertyValue(".a .b .c", null), {
        t: null,
      });
    });
    it("keeps defaults out of the sources that survive a removal", function () {
      const scope = ".source.js";
      const defaults = {
        flags: { spacing: { indent: 2, trim: true } },
        extensions: ["js", "mjs"],
        legacy: { enabled: true },
      };
      const language = {
        flags: { spacing: { indent: 4 } },
        extensions: ["ts"],
        legacy: null,
      };
      const user = { wrap: true };
      const registration = store.addProperties("defaults", { [scope]: { format: defaults } });
      store.addProperties("language", { [scope]: { format: language } });
      store.addProperties("user", { [scope]: { format: user } });

      const merged = store.getPropertyValue(scope, "format");
      assert.deepEqual(merged, {
        wrap: true,
        flags: { spacing: { indent: 4, trim: true } },
        extensions: ["ts"],
        legacy: null,
      });
      assert.equal(store.getPropertyValue(scope, "format"), merged);

      registration.dispose();
      const expectedLanguage = {
        flags: { spacing: { indent: 4 } },
        extensions: ["ts"],
        legacy: null,
      };
      assert.deepEqual(store.getPropertyValue(scope, "format"), {
        wrap: true,
        ...expectedLanguage,
      });
      assert.deepEqual(
        store.getPropertyValue(scope, "format", { sources: ["language"] }),
        expectedLanguage,
      );
      assert.deepEqual(language, expectedLanguage);
      assert.deepEqual(defaults, {
        flags: { spacing: { indent: 2, trim: true } },
        extensions: ["js", "mjs"],
        legacy: { enabled: true },
      });
      assert.deepEqual(user, { wrap: true });
    });
    it("favors the most recently added properties in the event of a specificity tie", function () {
      store.addProperties("test", {
        ".a.b .c": {
          x: 1,
        },
      });
      store.addProperties("test", {
        ".a .c.d": {
          x: 2,
        },
      });
      assert.equal(store.getPropertyValue(".a.b .c.d", "x"), 2);
      assert.equal(store.getPropertyValue(".a.b .c", "x"), 1);
    });
    it("escapes non-whitespace combinators in the scope chain", function () {
      store.addProperties("test", {
        ".c\\+\\+": {
          a: 1,
        },
        ".c\\>": {
          a: 2,
        },
        ".c\\~": {
          a: 3,
        },
        ".c\\-": {
          a: 4,
        },
        ".c\\!": {
          a: 5,
        },
        '.c\\"': {
          a: 6,
        },
        ".c\\#": {
          a: 7,
        },
        ".c\\$": {
          a: 8,
        },
        ".c\\%": {
          a: 9,
        },
        ".c\\&": {
          a: 10,
        },
        ".c\\'": {
          a: 11,
        },
        ".c\\*": {
          a: 12,
        },
        ".c\\,": {
          a: 13,
        },
        ".c\\/": {
          a: 14,
        },
        ".c\\:": {
          a: 15,
        },
        ".c\\;": {
          a: 16,
        },
        ".c\\=": {
          a: 17,
        },
        ".c\\?": {
          a: 18,
        },
        ".c\\@": {
          a: 19,
        },
        ".c\\|": {
          a: 20,
        },
        ".c\\^": {
          a: 21,
        },
        ".c\\(": {
          a: 22,
        },
        ".c\\)": {
          a: 23,
        },
        ".c\\<": {
          a: 24,
        },
        ".c\\{": {
          a: 25,
        },
        ".c\\}": {
          a: 26,
        },
        ".c\\[": {
          a: 27,
        },
        ".c\\]": {
          a: 28,
        },
      });
      assert.equal(store.getPropertyValue(".c++", "a"), 1);
      assert.equal(store.getPropertyValue(".c>", "a"), 2);
      assert.equal(store.getPropertyValue(".c~", "a"), 3);
      assert.equal(store.getPropertyValue(".c-", "a"), 4);
      assert.equal(store.getPropertyValue(".c!", "a"), 5);
      assert.equal(store.getPropertyValue('.c"', "a"), 6);
      assert.equal(store.getPropertyValue(".c#", "a"), 7);
      assert.equal(store.getPropertyValue(".c$", "a"), 8);
      assert.equal(store.getPropertyValue(".c%", "a"), 9);
      assert.equal(store.getPropertyValue(".c&", "a"), 10);
      assert.equal(store.getPropertyValue(".c'", "a"), 11);
      assert.equal(store.getPropertyValue(".c*", "a"), 12);
      assert.equal(store.getPropertyValue(".c,", "a"), 13);
      assert.equal(store.getPropertyValue(".c/", "a"), 14);
      assert.equal(store.getPropertyValue(".c:", "a"), 15);
      assert.equal(store.getPropertyValue(".c;", "a"), 16);
      assert.equal(store.getPropertyValue(".c=", "a"), 17);
      assert.equal(store.getPropertyValue(".c?", "a"), 18);
      assert.equal(store.getPropertyValue(".c@", "a"), 19);
      assert.equal(store.getPropertyValue(".c|", "a"), 20);
      assert.equal(store.getPropertyValue(".c^", "a"), 21);
      assert.equal(store.getPropertyValue(".c(", "a"), 22);
      assert.equal(store.getPropertyValue(".c)", "a"), 23);
      assert.equal(store.getPropertyValue(".c<", "a"), 24);
      assert.equal(store.getPropertyValue(".c{", "a"), 25);
      assert.equal(store.getPropertyValue(".c}", "a"), 26);
      assert.equal(store.getPropertyValue(".c[", "a"), 27);
      assert.equal(store.getPropertyValue(".c]", "a"), 28);
      assert.equal(store.getPropertyValue("()", "a"), undefined);
    });
    describe("when priority option is used to add properties", function () {
      it("returns the property with the highest priority", function () {
        store.addProperties(
          "test1",
          {
            ".a.b": {
              x: {
                y: 1,
              },
            },
          },
          {
            priority: 100,
          },
        );
        store.addProperties("test2", {
          ".a.b": {
            x: {
              y: 2,
            },
          },
        });
        store.addProperties("test3", {
          ".a.b": {
            x: {
              y: 3,
            },
          },
        });
        assert.equal(store.getPropertyValue(".a.b", "x.y"), 1);
      });
    });
    describe("when the 'sources' option is provided", function () {
      it("returns property values from the specified source", function () {
        store.addProperties("test1", {
          ".a.b": {
            x: {
              y: 1,
            },
          },
        });
        store.addProperties("test2", {
          ".a.b": {
            x: {
              y: 2,
            },
          },
        });
        store.addProperties("test3", {
          ".a.b": {
            x: {
              y: 3,
            },
          },
        });
        assert.equal(
          store.getPropertyValue(".a.b", "x.y", {
            sources: ["test1"],
          }),
          1,
        );
        assert.equal(store.getPropertyValue(".a.b", "x.y"), 3); // shouldn't cache the previous call
      });
    });
    describe("when the 'excludeSources' options is used", function () {
      it("returns properties set on sources excluding the source secified", function () {
        store.addProperties("test1", {
          ".a.b": {
            x: {
              y: 1,
            },
          },
        });
        store.addProperties("test2", {
          ".a.b": {
            x: {
              y: 2,
            },
          },
        });
        store.addProperties("test3", {
          ".a.b": {
            x: {
              y: 3,
            },
          },
        });
        assert.equal(
          store.getPropertyValue(".a.b", "x.y", {
            excludeSources: ["test3"],
          }),
          2,
        );
        assert.equal(store.getPropertyValue(".a.b", "x.y"), 3); // shouldn't cache the previous call
      });
    });
  });
  describe("::getAll(scopeChain, keyPath, {sources, excludeSources})", function () {
    it("returns all of the values for the key-path, together with their scope selector", function () {
      store.addProperties("test", {
        ".c.d.e": {
          x: {
            y: 100,
          },
        },
        ".c": {
          x: {
            y: 3,
          },
        },
        ".b .c": {
          x: {
            y: 2,
          },
        },
        ".a .b .c": {
          x: {
            y: 1,
          },
        },
        ".a .b .c.d": {
          x: {
            y: 0,
          },
        },
        ".a": {
          x: {
            y: 5,
          },
        },
        ".b": {
          x: {
            y: 4,
          },
        },
      });
      assert.deepEqual(store.getAll(".a .b .c.d", "x.y"), [
        {
          scopeSelector: ".a .b .c.d",
          value: 0,
        },
        {
          scopeSelector: ".a .b .c",
          value: 1,
        },
        {
          scopeSelector: ".b .c",
          value: 2,
        },
        {
          scopeSelector: ".c",
          value: 3,
        },
        {
          scopeSelector: ".b",
          value: 4,
        },
        {
          scopeSelector: ".a",
          value: 5,
        },
      ]);
    });
    it("respects the 'sources' and 'excludeSources' options", function () {
      store.addProperties("test1", {
        ".c.d.e": {
          x: {
            y: 100,
          },
        },
        ".c": {
          x: {
            y: 3,
          },
        },
        ".b .c": {
          x: {
            y: 2,
          },
        },
      });
      store.addProperties("test2", {
        ".a .b .c": {
          x: {
            y: 1,
          },
        },
        ".a .b .c.d": {
          x: {
            y: 0,
          },
        },
        ".a": {
          x: {
            y: 5,
          },
        },
        ".b": {
          x: {
            y: 4,
          },
        },
      });
      assert.deepEqual(
        store.getAll(".a .b .c.d", "x.y", {
          sources: ["test1"],
        }),
        [
          {
            scopeSelector: ".b .c",
            value: 2,
          },
          {
            scopeSelector: ".c",
            value: 3,
          },
        ],
      );
      assert.deepEqual(
        store.getAll(".a .b .c.d", "x.y", {
          excludeSources: ["test2"],
        }),
        [
          {
            scopeSelector: ".b .c",
            value: 2,
          },
          {
            scopeSelector: ".c",
            value: 3,
          },
        ],
      );
    });
  });
  describe("removing properties", function () {
    describe("when ::removePropertiesForSource(source, selector) is used", function () {
      it("removes properties previously added with ::addProperties", function () {
        store.addProperties("test1", {
          ".a.b": {
            x: 1,
          },
        });
        store.addProperties("test2", {
          ".a": {
            x: 2,
          },
        });
        assert.equal(store.getPropertyValue(".a.b", "x"), 1);
        store.removePropertiesForSource("test1");
        assert.equal(store.getPropertyValue(".a.b", "x"), 2);
      });
    });
    describe("when ::removePropertiesForSourceAndSelector(source, selector) is used", function () {
      it("removes properties previously added with ::addProperties", function () {
        store.addProperties("default", {
          ".a.b": {
            x: 1,
          },
        });
        store.addProperties("default", {
          ".a.b": {
            x: 2,
          },
        });
        store.addProperties("override", {
          ".a": {
            x: 3,
          },
        });
        store.addProperties("override", {
          ".a.b": {
            x: 4,
          },
        });
        assert.equal(store.getPropertyValue(".a", "x"), 3);
        assert.equal(store.getPropertyValue(".a.b", "x"), 4);
        store.removePropertiesForSourceAndSelector("override", ".b.a");
        assert.equal(store.getPropertyValue(".a", "x"), 3);
        assert.equal(store.getPropertyValue(".a.b", "x"), 2);
      });
    });
    describe("when Disposable::dispose() is used", function () {
      it("removes properties previously added with ::addProperties", function () {
        var disposable1, disposable2;
        disposable1 = store.addProperties("test1", {
          ".a.b": {
            x: 1,
          },
        });
        disposable2 = store.addProperties("test2", {
          ".a": {
            x: 2,
          },
        });
        assert.equal(store.getPropertyValue(".a.b", "x"), 1);
        disposable1.dispose();
        assert.equal(store.getPropertyValue(".a.b", "x"), 2);
        disposable2.dispose();
        assert.equal(store.getPropertyValue(".a.b", "x"), undefined);
      });
    });
  });
  describe("::propertiesForSource(source)", function () {
    it("returns all the properties for a given source", function () {
      var properties;
      store.addProperties("a", {
        ".a.b": {
          x: 1,
        },
      });
      store.addProperties("b", {
        ".a": {
          x: 2,
        },
      });
      store.addProperties("b", {
        ".a.b": {
          y: 1,
        },
      });
      properties = store.propertiesForSource("b");
      assert.deepEqual(properties, {
        ".a": {
          x: 2,
        },
        ".a.b": {
          y: 1,
        },
      });
    });
    it("can compose properties when they have nested properties", function () {
      store.addProperties("b", {
        ".a.b": {
          foo: {
            bar: "ruby",
          },
        },
      });
      store.addProperties("b", {
        ".a.b": {
          foo: {
            omg: "wow",
          },
        },
      });
      assert.deepEqual(store.propertiesForSource("b"), {
        ".a.b": {
          foo: {
            bar: "ruby",
            omg: "wow",
          },
        },
      });
    });
    it("can compose properties added at different times for matching keys", function () {
      store.addProperties("b", {
        ".a": {
          x: 2,
        },
      });
      store.addProperties("b", {
        ".a.b": {
          y: 1,
        },
      });
      store.addProperties("b", {
        ".a.b": {
          z: 3,
          y: 5,
        },
      });
      store.addProperties("b", {
        ".o.k": {
          y: 10,
        },
      });
      assert.deepEqual(store.propertiesForSource("b"), {
        ".a": {
          x: 2,
        },
        ".a.b": {
          y: 5,
          z: 3,
        },
        ".k.o": {
          y: 10,
        },
      });
    });
    it("will break out composite selectors", function () {
      store.addProperties("b", {
        ".a, .a.b, .a.b.c": {
          x: 2,
        },
      });
      assert.deepEqual(store.propertiesForSource("b"), {
        ".a": {
          x: 2,
        },
        ".a.b": {
          x: 2,
        },
        ".a.b.c": {
          x: 2,
        },
      });
    });
  });
  describe("::propertiesForSourceAndSelector(source, selector)", function () {
    it("returns all the properties for a given source", function () {
      var properties;
      store.addProperties("a", {
        ".a.b": {
          x: 1,
        },
      });
      store.addProperties("b", {
        ".a": {
          x: 2,
        },
      });
      store.addProperties("b", {
        ".a.b": {
          y: 1,
        },
      });
      properties = store.propertiesForSourceAndSelector("b", ".b.a");
      assert.deepEqual(properties, {
        y: 1,
      });
    });
    it("can compose properties added at different times for matching keys", function () {
      store.addProperties("b", {
        ".a": {
          x: 2,
        },
      });
      store.addProperties("b", {
        ".o.k": {
          y: 1,
        },
      });
      store.addProperties("b", {
        ".o.k": {
          z: 3,
          y: 5,
        },
      });
      store.addProperties("b", {
        ".a.b": {
          y: 10,
        },
      });
      assert.deepEqual(store.propertiesForSourceAndSelector("b", ".o.k"), {
        y: 5,
        z: 3,
      });
    });
  });
  describe("::propertiesForSelector(selector)", function () {
    it("returns all the properties for a given source", function () {
      var properties;
      store.addProperties("a", {
        ".a.b": {
          x: 1,
        },
      });
      store.addProperties("b", {
        ".a": {
          x: 2,
        },
      });
      store.addProperties("b", {
        ".a.b": {
          y: 1,
        },
      });
      properties = store.propertiesForSelector(".b.a");
      assert.deepEqual(properties, {
        x: 1,
        y: 1,
      });
    });
    it("can compose properties added at different times for matching keys", function () {
      store.addProperties("b", {
        ".a": {
          x: 2,
        },
      });
      store.addProperties("b", {
        ".o.k": {
          y: 1,
        },
      });
      store.addProperties("a", {
        ".o.k": {
          z: 3,
          y: 5,
        },
      });
      store.addProperties("b", {
        ".a.b": {
          y: 10,
        },
      });
      assert.deepEqual(store.propertiesForSelector(".o.k"), {
        y: 5,
        z: 3,
      });
    });
  });
});
