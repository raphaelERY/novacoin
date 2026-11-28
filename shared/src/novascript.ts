/**
 * NovaScript : petit langage de robots de trading inspiré de Pine Script, pour le simulateur DÉMO.
 * Il est interprété (jamais exécuté comme du JavaScript) : un script ne peut rien faire d'autre que lire les bougies
 * et passer des ordres démo. Pas de boucle, nombre d'étapes borné.
 *
 *   rapide = sma(close, 5)
 *   lente = sma(close, 20)
 *   if crossover(rapide, lente)
 *       buy(100)
 *   if crossunder(rapide, lente)
 *       sell_all()
 */
export interface Bar { t: number; o: number; h: number; l: number; c: number; v: number }
export interface BotCtx { bars: Bar[]; position: number; cash: number }
export type BotAction = { kind: 'buy' | 'sell'; qty: number } | { kind: 'sell_all' } | { kind: 'log'; text: string };
export interface BotState { vars: Record<string, number>; prev: Record<string, [number, number]> }

type Expr =
  | { k: 'num'; v: number } | { k: 'id'; name: string } | { k: 'un'; op: string; e: Expr }
  | { k: 'bin'; op: string; a: Expr; b: Expr } | { k: 'call'; name: string; args: Expr[]; id: string };
type Stmt = { k: 'set'; name: string; e: Expr; line: number } | { k: 'do'; e: Expr; line: number } | { k: 'if'; c: Expr; then: Stmt[]; else: Stmt[]; line: number };

export class ScriptError extends Error { constructor(msg: string, public line: number) { super(`Ligne ${line} : ${msg}`); } }

const SERIES = new Set(['close', 'open', 'high', 'low', 'volume']);
const VALUES = new Set([...SERIES, 'position', 'cash', 'equity', 'bar_index', 'true', 'false']);
const FUNCS: Record<string, number> = { sma: 2, ema: 2, rsi: 2, highest: 2, lowest: 2, crossover: 2, crossunder: 2, abs: 1, min: 2, max: 2, round: 1 };
const ACTIONS: Record<string, number> = { buy: 1, sell: 1, sell_all: 0, log: 1 };
const RESERVED = new Set([...VALUES, ...Object.keys(FUNCS), ...Object.keys(ACTIONS), 'if', 'else', 'and', 'or', 'not']);
export const SCRIPT_LIMITS = { chars: 4000, lines: 120, steps: 20_000 };

function tokenize(s: string, line: number): string[] {
  const out: string[] = [], re = /\s*(\d+(?:\.\d+)?|[A-Za-z_]\w*|>=|<=|==|!=|[-+*/(),<>=])/y;
  let i = 0;
  while (i < s.length) {
    if (/^\s*$/.test(s.slice(i))) break;
    re.lastIndex = i;
    const m = re.exec(s);
    if (!m) throw new ScriptError(`caractère inattendu « ${s.slice(i).trim()[0]} »`, line);
    out.push(m[1]); i = re.lastIndex;
  }
  return out;
}

function parseExpr(toks: string[], line: number, ids: { n: number }): Expr {
  let p = 0;
  const peek = () => toks[p], next = () => toks[p++];
  const expect = (t: string) => { if (next() !== t) throw new ScriptError(`« ${t} » attendu`, line); };
  const bin = (sub: () => Expr, ops: string[]) => () => { let a = sub(); while (ops.includes(peek())) { const op = next(); a = { k: 'bin', op, a, b: sub() }; } return a; };
  const primary = (): Expr => {
    const t = next();
    if (t === undefined) throw new ScriptError('expression incomplète', line);
    if (t === '(') { const e = or(); expect(')'); return e; }
    if (t === '-') return { k: 'un', op: '-', e: primary() };
    if (t === 'not') return { k: 'un', op: 'not', e: cmp() };
    if (/^\d/.test(t)) return { k: 'num', v: Number(t) };
    if (!/^[A-Za-z_]/.test(t)) throw new ScriptError(`« ${t} » inattendu`, line);
    if (peek() === '(') {
      next();
      const args: Expr[] = [];
      if (peek() !== ')') { args.push(or()); while (peek() === ',') { next(); args.push(or()); } }
      expect(')');
      const n = FUNCS[t] ?? ACTIONS[t];
      if (n === undefined) throw new ScriptError(`fonction inconnue « ${t} »`, line);
      if (args.length !== n) throw new ScriptError(`${t} attend ${n} argument(s)`, line);
      if (['sma', 'ema', 'rsi', 'highest', 'lowest'].includes(t) && !(args[0].k === 'id' && SERIES.has(args[0].name))) throw new ScriptError(`${t} : le 1er argument doit être close, open, high, low ou volume`, line);
      return { k: 'call', name: t, args, id: `c${ids.n++}` };
    }
    return { k: 'id', name: t };
  };
  const mul = bin(primary, ['*', '/']), add = bin(mul, ['+', '-']), cmp = bin(add, ['>', '<', '>=', '<=', '==', '!=']);
  const and = bin(cmp, ['and']), or = bin(and, ['or']);
  const e = or();
  if (p < toks.length) throw new ScriptError(`« ${toks[p]} » inattendu`, line);
  return e;
}

/** Analyse un script ; lève ScriptError (avec le numéro de ligne) si la syntaxe est fausse. */
export function compileScript(src: string): Stmt[] {
  if (src.length > SCRIPT_LIMITS.chars) throw new ScriptError(`script trop long (${SCRIPT_LIMITS.chars} caractères max)`, 1);
  const lines = src.split('\n');
  if (lines.length > SCRIPT_LIMITS.lines) throw new ScriptError(`script trop long (${SCRIPT_LIMITS.lines} lignes max)`, 1);
  const ids = { n: 0 };
  const items = lines.map((raw, i) => ({ ind: raw.replace(/\t/g, '    ').search(/\S|$/), text: raw.replace(/\/\/.*$/, '').trim(), line: i + 1 })).filter((x) => x.text);
  let p = 0;
  const block = (ind: number): Stmt[] => {
    const out: Stmt[] = [];
    while (p < items.length && items[p].ind >= ind) {
      const it = items[p];
      if (it.ind > ind) throw new ScriptError('indentation inattendue', it.line);
      p++;
      if (it.text.startsWith('if ') || it.text === 'if') {
        const c = parseExpr(tokenize(it.text.slice(2), it.line), it.line, ids);
        if (p >= items.length || items[p].ind <= ind) throw new ScriptError('bloc « if » vide : indentez les lignes suivantes', it.line);
        const then = block(items[p].ind);
        let els: Stmt[] = [];
        if (p < items.length && items[p].ind === ind && items[p].text === 'else') {
          const el = items[p++];
          if (p >= items.length || items[p].ind <= ind) throw new ScriptError('bloc « else » vide', el.line);
          els = block(items[p].ind);
        }
        out.push({ k: 'if', c, then, else: els, line: it.line });
      } else if (it.text === 'else') throw new ScriptError('« else » sans « if »', it.line);
      else {
        const m = /^([A-Za-z_]\w*)\s*=(?!=)(.*)$/.exec(it.text);
        if (m) {
          if (RESERVED.has(m[1])) throw new ScriptError(`« ${m[1]} » est un nom réservé`, it.line);
          out.push({ k: 'set', name: m[1], e: parseExpr(tokenize(m[2], it.line), it.line, ids), line: it.line });
        } else {
          const e = parseExpr(tokenize(it.text, it.line), it.line, ids);
          if (e.k !== 'call' || !(e.name in ACTIONS)) throw new ScriptError('une ligne doit être une affectation (x = …), un « if » ou une action (buy, sell, sell_all, log)', it.line);
          out.push({ k: 'do', e, line: it.line });
        }
      }
    }
    return out;
  };
  return block(items[0]?.ind ?? 0);
}

const avg = (a: number[]) => a.reduce((s, x) => s + x, 0) / (a.length || 1);

/** Exécute le script sur la dernière bougie close de `ctx.bars` ; renvoie les actions demandées. */
export function runScript(prog: Stmt[], ctx: BotCtx, state: BotState): BotAction[] {
  const out: BotAction[] = [], bars = ctx.bars, last = bars.at(-1);
  if (!last) return out;
  let steps = 0;
  const series = (name: string) => bars.map((b) => (name === 'close' ? b.c : name === 'open' ? b.o : name === 'high' ? b.h : name === 'low' ? b.l : b.v));
  const ind = (name: string, src: string, n: number) => {
    const s = series(src), len = Math.max(1, Math.min(Math.floor(n), s.length)), w = s.slice(-len);
    if (name === 'sma') return avg(w);
    if (name === 'highest') return Math.max(...w);
    if (name === 'lowest') return Math.min(...w);
    if (name === 'ema') { const k = 2 / (len + 1); return s.reduce((e, x, i) => (i === 0 ? x : x * k + e * (1 - k)), 0); }
    const ch = s.slice(-len - 1).map((x, i, a) => (i ? x - a[i - 1] : 0)).slice(1); // rsi
    const up = avg(ch.map((x) => Math.max(x, 0))), dn = avg(ch.map((x) => Math.max(-x, 0)));
    return dn === 0 ? 100 : 100 - 100 / (1 + up / dn);
  };
  const ev = (e: Expr, line: number): number => {
    if (++steps > SCRIPT_LIMITS.steps) throw new ScriptError('trop de calculs', line);
    switch (e.k) {
      case 'num': return e.v;
      case 'un': { const v = ev(e.e, line); return e.op === '-' ? -v : v ? 0 : 1; }
      case 'bin': {
        const a = ev(e.a, line);
        if (e.op === 'and') return a && ev(e.b, line) ? 1 : 0;
        if (e.op === 'or') return a || ev(e.b, line) ? 1 : 0;
        const b = ev(e.b, line);
        switch (e.op) { case '+': return a + b; case '-': return a - b; case '*': return a * b; case '/': return b === 0 ? 0 : a / b;
          case '>': return +(a > b); case '<': return +(a < b); case '>=': return +(a >= b); case '<=': return +(a <= b); case '==': return +(a === b); default: return +(a !== b); }
      }
      case 'id': {
        const n = e.name;
        if (n === 'close') return last.c; if (n === 'open') return last.o; if (n === 'high') return last.h; if (n === 'low') return last.l; if (n === 'volume') return last.v;
        if (n === 'position') return ctx.position; if (n === 'cash') return ctx.cash; if (n === 'equity') return ctx.cash + ctx.position * last.c;
        if (n === 'bar_index') return bars.length - 1; if (n === 'true') return 1; if (n === 'false') return 0;
        if (!(n in state.vars)) throw new ScriptError(`variable « ${n} » utilisée avant d'être définie`, line);
        return state.vars[n];
      }
      case 'call': {
        const a = e.args.map((x) => (x.k === 'id' && SERIES.has(x.name) && ['sma', 'ema', 'rsi', 'highest', 'lowest'].includes(e.name) ? 0 : ev(x, line)));
        switch (e.name) {
          case 'sma': case 'ema': case 'rsi': case 'highest': case 'lowest': return ind(e.name, (e.args[0] as { name: string }).name, a[1]);
          case 'crossover': case 'crossunder': {
            const prev = state.prev[e.id]; state.prev[e.id] = [a[0], a[1]];
            if (!prev) return 0;
            return e.name === 'crossover' ? +(prev[0] <= prev[1] && a[0] > a[1]) : +(prev[0] >= prev[1] && a[0] < a[1]);
          }
          case 'abs': return Math.abs(a[0]); case 'min': return Math.min(a[0], a[1]); case 'max': return Math.max(a[0], a[1]); case 'round': return Math.round(a[0]);
          case 'buy': case 'sell': out.push({ kind: e.name, qty: a[0] }); return 0;
          case 'sell_all': out.push({ kind: 'sell_all' }); return 0;
          default: out.push({ kind: 'log', text: String(Math.round(a[0] * 1e4) / 1e4) }); return 0;
        }
      }
    }
  };
  const exec = (list: Stmt[]) => {
    for (const s of list) {
      if (s.k === 'set') state.vars[s.name] = ev(s.e, s.line);
      else if (s.k === 'do') ev(s.e, s.line);
      else exec(ev(s.c, s.line) ? s.then : s.else);
    }
  };
  exec(prog);
  return out;
}

export const EXAMPLE_BOT = `// Croisement de moyennes mobiles (bougies de 1 minute)
rapide = sma(close, 5)
lente = sma(close, 20)
if crossover(rapide, lente) and position == 0
    buy(cash / close * 0.5)   // investit la moitié du solde
    log(close)
if crossunder(rapide, lente)
    sell_all()
`;
