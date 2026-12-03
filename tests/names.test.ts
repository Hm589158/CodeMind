// Names that every plain JavaScript object already has (constructor, toString, valueOf, __proto__,
// hasOwnProperty): as topic kinds, grammar node types or names in the user's code they must be treated
// like any other name. Opening a Java constructor's card crashed the app this way.
import { describe, it, expect } from 'vitest';
import { analyzeCode } from '../src/core/analyze';
import { applyEdit } from '../src/core/sync';
import { generate, GEN_TARGETS } from '../src/core/codegen';
import { mindmap } from '../src/core/diagrams';
import { labelOf } from '../src/core/labels';
import { walk, LEVEL_OF, type CNode } from '../src/core/types';
import { fieldsOf, hasCodeCard, origOf } from '../src/features/mindmap/cardFields';
import { KIND_COLOR, KIND_NAME } from '../src/shared/kinds';

const PROGRAMS: [string, string][] = [
  ['java', 'class Shop {\n    private String toString = "";\n    private int valueOf;\n\n    public Shop(String name) {\n        this.toString = name;\n    }\n\n    Shop() {\n    }\n\n    void constructor() {\n        int hasOwnProperty = 1;\n        System.out.println(hasOwnProperty);\n    }\n}\n'],
  ['csharp', 'class Shop {\n    int constructor = 1;\n\n    public Shop() {\n    }\n\n    public Shop(int valueOf) {\n        constructor = valueOf;\n    }\n\n    public override string ToString() {\n        return "";\n    }\n}\n'],
  ['kotlin', 'class Shop(val name: String) {\n    var valueOf = 0\n\n    constructor() : this("none")\n\n    fun constructor(): Int {\n        return valueOf\n    }\n}\n\nfun toString(x: Int) = x\n'],
  ['cpp', '#include <string>\n\nclass Shop {\npublic:\n    int constructor = 0;\n    Shop() {}\n    Shop(int valueOf) : constructor(valueOf) {}\n    std::string toString() { return ""; }\n};\n\nint main() {\n    Shop s(2);\n    return s.constructor;\n}\n'],
  ['python', 'class constructor:\n    def __init__(self, valueOf):\n        self.toString = valueOf\n\n    def hasOwnProperty(self):\n        return self.toString\n\n__proto__ = constructor(3)\nprint(__proto__.hasOwnProperty())\n'],
  ['javascript', 'class Shop {\n  constructor(valueOf) {\n    this.toString2 = valueOf;\n  }\n  toString() {\n    return "shop";\n  }\n}\nconst hasOwnProperty = new Shop(1);\nconst __proto__ = { constructor: 1 };\nconsole.log(hasOwnProperty.toString(), __proto__.constructor);\n'],
  ['html', '<!DOCTYPE html>\n<html>\n<body>\n  <p class="constructor" id="toString">Price &constructor; &amp; &valueOf; tax</p>\n  <div data-x="__proto__">hasOwnProperty</div>\n</body>\n</html>\n'],
  ['css', '.constructor {\n  color: red;\n}\n\n#toString, .__proto__ {\n  margin: 0;\n}\n'],
];

describe('names that plain objects already have', () => {
  for (const [lang, code] of PROGRAMS) {
    it(lang, async () => {
      const a = await analyzeCode(code, lang, 'main.' + lang);
      const nodes: CNode[] = []; walk(a.root, (n) => { nodes.push(n); });
      for (const n of nodes) {
        // every lookup by kind answers with data, never with a built-in function
        expect(typeof n.kind, n.name).toBe('string');
        expect(typeof labelOf(n)).toBe('string');
        expect(typeof hasCodeCard(n.kind)).toBe('boolean');
        expect(Array.isArray(fieldsOf(n, lang)), `${lang} ${n.kind} ${n.name}`).toBe(true);
        for (const f of fieldsOf(n, lang)) expect(typeof origOf(n, lang, f.key)).toBe('string');
        expect(typeof LEVEL_OF[n.kind]).toBe('number');
        expect(typeof KIND_COLOR[n.kind] === 'string' || KIND_COLOR[n.kind] === undefined).toBe(true);
        expect(KIND_NAME[n.kind] === undefined || Array.isArray(KIND_NAME[n.kind])).toBe(true);
      }
      for (let level = 1; level <= 5; level++) expect(mindmap(a.root, level, new Set()).nodes.every((g) => typeof g.label === 'string')).toBe(true);
      for (const target of GEN_TARGETS) expect(typeof generate(a.root, { lang: target, sourceLang: lang, tests: false }).main).toBe('string');
      expect(JSON.stringify(a.root)).not.toMatch(/function Object|\[native code\]/);
    });
  }
  it('a constructor topic has a card, and its parameters are edited in the code (Java, C#, C++, Kotlin, JavaScript)', async () => {
    for (const [lang, code, want] of [
      ['java', 'class Shop {\n    public Shop(String name) {\n    }\n}\n', 'public Shop(String name, int age) {'],
      ['csharp', 'class Shop {\n    public Shop(string name) {\n    }\n}\n', 'public Shop(string name, int age) {'],
      ['cpp', 'class Shop {\npublic:\n    Shop(std::string name) {}\n};\n', 'Shop(std::string name, int age) {}'],
      ['javascript', 'class Shop {\n  constructor(name) {\n  }\n}\n', 'constructor(name, age) {'],
    ] as const) {
      const a = await analyzeCode(code, lang, 'main.' + lang);
      let ctor: CNode | null = null; walk(a.root, (n) => { if (n.kind === 'constructor') ctor = n; });
      expect(ctor, lang).not.toBeNull();
      expect(hasCodeCard('constructor')).toBe(true);
      expect(fieldsOf(ctor!, lang)).toEqual([]);
      const value = lang === 'javascript' ? 'name, age' : lang === 'cpp' ? 'std::string name, int age' : lang === 'csharp' ? 'string name, int age' : 'String name, int age';
      const r = await applyEdit(code, a, { type: 'set', id: ctor!.id, field: 'params', value });
      expect(r.code, lang).toContain(want);
      expect(r.valid, lang).toBe(true);
    }
  });
  it('HTML entities that are not real ones stay as written', async () => {
    const a = await analyzeCode('<p>Price &constructor; &amp; tax</p>', 'html', 'index.html');
    let p: CNode | null = null; walk(a.root, (n) => { if (n.props.tag === 'p') p = n; });
    expect(JSON.stringify(p)).toContain('&constructor;');
    expect(JSON.stringify(p)).toContain('& tax');
  });
});
