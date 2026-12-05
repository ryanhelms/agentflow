/** YAML preview: rebuilt from the draft on every edit. Lines that differ from the other side are marked. */
import { FILES } from './data';
import { eq, fileOf, flat } from './model';
import type { Values } from './types';

export interface YamlLine {
  t: string;
  ch: boolean;
}

const yq = (v: unknown): string => {
  const s = String(v);
  return /^[A-Za-z0-9_./~-][\w ./~*-]*$/.test(s) && !/^(true|false|null|yes|no|on|off|~)$/i.test(s) && !/^\d/.test(s) ? s : JSON.stringify(s);
};
const yv = (v: unknown): string => (Array.isArray(v) ? '[' + v.map(yq).join(', ') + ']' : typeof v === 'string' ? yq(v) : String(v));

export function yamlLines(fileId: string, A: Values, B: Values): YamlLine[] {
  const f = FILES.find((x) => x.id === fileId) || FILES[0];
  const out: YamlLine[] = [];
  const push = (ind: number, t: string, ch: boolean) => out.push({ t: '  '.repeat(ind) + t, ch });
  const list = (key: string, p: string, skip: string[]) => {
    const a: any[] = A[p] || [];
    const b: Record<string, any> = Object.fromEntries((B[p] || []).map((x: any) => [x.name, x]));
    push(0, key + ':', false);
    a.forEach((o) => {
      const ob = b[o.name], fo = flat(o), fb = ob ? flat(ob) : {};
      push(1, '- name: ' + yq(o.name), !ob);
      let grp = '';
      for (const k in fo) {
        if (skip.includes(k)) continue;
        const i = k.indexOf('.'), g = i > 0 ? k.slice(0, i) : '', kk = i > 0 ? k.slice(i + 1) : k;
        if (g && g !== grp) push(2, g + ':', false);
        grp = g;
        const v = fo[k];
        if (v === '' || v == null || (Array.isArray(v) && !v.length && !g)) continue;
        push(g ? 3 : 2, kk + ': ' + yv(v), !ob || !eq(v, fb[k]));
      }
    });
  };
  if (fileId === 'releases') {
    if ('@releases/strategy' in A) push(0, 'strategy: ' + yv(A['@releases/strategy']), !eq(A['@releases/strategy'], B['@releases/strategy']));
    list('branches', '@releases/branches', ['from', 'target']);
    return out;
  }
  if (fileId === 'pipeline') {
    push(0, '# two-way sync with .github/workflows/ci.yml', false);
    list('jobs', '@pipeline/jobs', ['why', 'opaque']);
    return out;
  }
  type Node = { [k: string]: Node } & { __p?: any };
  const tree: Node = {};
  for (const p in A) {
    if (fileOf(p) !== f || (Array.isArray(A[p]) && A[p].length && typeof A[p][0] === 'object')) continue;
    const segs = p.slice(f.pre.length).split('/');
    let n: any = tree;
    segs.forEach((s, i) => {
      if (i === segs.length - 1) n[s] = { __p: p };
      else n = n[s] = n[s] && !n[s].__p ? n[s] : {};
    });
  }
  const walk = (n: any, ind: number) => {
    for (const k in n) {
      const c = n[k], key = /^[#*&!@]/.test(k) ? JSON.stringify(k) : k;
      if (c.__p) push(ind, key + ': ' + yv(A[c.__p]), !eq(A[c.__p], B[c.__p]));
      else { push(ind, key + ':', false); walk(c, ind + 1); }
    }
  };
  walk(tree, 0);
  if (!out.length) push(0, '# nothing set in this file', false);
  return out;
}

export const yamlText = (fileId: string, A: Values, B: Values): string => yamlLines(fileId, A, B).map((l) => l.t).join('\n');
