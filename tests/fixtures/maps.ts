import type { CNode, Kind, NodeProps } from '../../src/core/types';

let i = 0;
export function m(kind: Kind, name: string | undefined, props: NodeProps = {}, children: CNode[] = []): CNode {
  return { id: `t${++i}`, kind, name, props, children, origin: 'map' };
}

/** A program designed visually (no source code) used by acceptance tests. */
export function gradesMap(): CNode {
  return m('program', 'Grades', { description: 'Grade calculator designed as a mind map' }, [
    m('constant', 'PASS_MARK', { value: '50' }),
    m('class', 'Student', { description: 'A student with a running total' }, [
      m('field', 'name', { dataType: 'str' }),
      m('field', 'total', { dataType: 'int', value: '0' }),
      m('method', 'add', { params: [{ name: 'points', type: 'int' }] }, [
        m('assign', 'self.total', { op: '+=', value: 'points' }),
      ]),
      m('method', 'passed', { returnType: 'bool' }, [
        m('return', undefined, { value: 'self.total >= PASS_MARK' }),
      ]),
    ]),
    m('function', 'classify', { params: [{ name: 'score', type: 'int' }], returnType: 'str', description: 'Letter grade for a score', tests: ['classify(95) == "A"', 'classify(10) == "F"'] }, [
      m('if', undefined, { condition: 'score >= 90' }, [
        m('return', undefined, { value: '"A"' }),
        m('elif', undefined, { condition: 'score >= 75' }, [m('return', undefined, { value: '"B"' })]),
        m('elif', undefined, { condition: 'score >= PASS_MARK' }, [m('return', undefined, { value: '"C"' })]),
        m('else', undefined, {}, [m('return', undefined, { value: '"F"' })]),
      ]),
    ]),
    m('function', 'sumTo', { params: [{ name: 'n', type: 'int' }], returnType: 'int', tests: ['sumTo(4) == 10'] }, [
      m('variable', 'total', { value: '0' }),
      m('for', undefined, { iterVar: 'i', rangeStart: '1', rangeEnd: 'n + 1', rangeStep: '1' }, [
        m('assign', 'total', { op: '+=', value: 'i' }),
      ]),
      m('return', undefined, { value: 'total' }),
    ]),
    m('variable', 'scores', { value: '[95, 80, 55, 30]' }),
    m('for', undefined, { iterVar: 's', iterable: 'scores' }, [
      m('io', 'print', { direction: 'out', args: 's, classify(s)' }),
    ]),
    m('variable', 'st', { value: 'Student("Mona")' }),
    m('call', 'st.add', { callee: 'st.add', args: '70' }),
    m('if', undefined, { condition: 'st.passed()' }, [m('io', 'print', { direction: 'out', args: '"passed"' })]),
    m('variable', 'count', { value: '0' }),
    m('while', undefined, { condition: 'count < 3' }, [m('assign', 'count', { op: '+=', value: '1' })]),
    m('io', 'print', { direction: 'out', args: '"count", count' }),
    m('io', 'print', { direction: 'out', args: '"sum", sumTo(10)' }),
    m('try', undefined, {}, [
      m('throw', undefined, { value: '"boom"' }),
      m('catch', undefined, { alias: 'e' }, [m('io', 'print', { direction: 'out', args: '"caught"' })]),
    ]),
  ]);
}
export const GRADES_OUTPUT = '95 A\n80 B\n55 C\n30 F\npassed\ncount 3\nsum 55\ncaught\n';
