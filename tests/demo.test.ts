import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { EXAMPLE_BOT, compileScript, runScript, signDemo, type Bar } from '@nova/shared';
import { createApp } from '../backend/src/api/server';
import { newNode, wallet } from './helpers';

const bars = (closes: number[]): Bar[] => closes.map((c, i) => ({ t: i * 60_000, o: c, h: c, l: c, c, v: 100 }));

describe('NovaScript (robots du simulateur)', () => {
  it('syntaxe : erreurs claires avec numéro de ligne, aucune exécution de code', () => {
    expect(() => compileScript(EXAMPLE_BOT)).not.toThrow();
    expect(() => compileScript('x = sma(close 5)')).toThrow(/Ligne 1/);
    expect(() => compileScript('fetch("http://x")')).toThrow(/Ligne 1/);
    expect(() => compileScript('eval(1)')).toThrow(/fonction inconnue/);
    expect(() => compileScript('a = 1\nif a > 0\nbuy(1)')).toThrow(/Ligne 2.*indentez/);
    expect(() => compileScript('while = 3')).not.toThrow(); // simple nom de variable, pas une boucle
    expect(() => compileScript('close = 3')).toThrow(/réservé/);
  });
  it('croisement de moyennes : achète au croisement haussier, vend au baissier', () => {
    const prog = compileScript('f = sma(close, 2)\ns = sma(close, 4)\nif crossover(f, s)\n  buy(10)\nif crossunder(f, s)\n  sell_all()'), state = { vars: {}, prev: {} };
    const run = (c: number[]) => runScript(prog, { bars: bars(c), position: 0, cash: 1000 }, state);
    expect(run([5, 5, 5, 5])).toEqual([]);
    expect(run([5, 5, 5, 5, 8])).toEqual([{ kind: 'buy', qty: 10 }]);
    expect(run([5, 5, 5, 5, 8, 2, 1])).toEqual([{ kind: 'sell_all' }]);
  });
});

describe('Simulateur de trading DÉMO', () => {
  it('ordres signés, stop loss, classement ; signature volée ou rejouée refusée', async () => {
    const node = newNode(), { app } = createApp(node), me = wallet(), other = wallet();
    const m = (await request(app).get('/api/demo/market?tf=5&limit=20').expect(200)).body;
    expect(m.candles).toHaveLength(20);
    expect(m.candles.every((c: Bar) => c.l <= Math.min(c.o, c.c) && c.h >= Math.max(c.o, c.c) && c.c > 2 && c.c < 3.1)).toBe(true);
    const buy = signDemo('order', { side: 'buy', type: 'market', qty: 100, sl: 0.01 }, me.privateKey);
    const a = (await request(app).post('/api/demo/action').send(buy).expect(200)).body;
    expect(a.qty).toBe(100); expect(a.cash).toBeLessThan(10_000); expect(a.sl).toBe(0.01);
    await request(app).post('/api/demo/action').send(buy).expect(409); // rejeu
    await request(app).post('/api/demo/action').send({ ...buy, address: other.address }).expect(401); // usurpation
    const tooMuch = signDemo('order', { side: 'buy', type: 'market', qty: 1e9 }, me.privateKey);
    expect((await request(app).post('/api/demo/action').send(tooMuch).expect(400)).body.error).toMatch(/insuffisant/);
    const bot = signDemo('bot', { src: 'x = 1\nif x\n  buy(\n', on: true }, me.privateKey);
    await request(app).post('/api/demo/action').send(bot).expect(400);
    const lb = (await request(app).get('/api/demo/leaderboard').expect(200)).body;
    expect(lb.rows[0]).toMatchObject({ rank: 1, address: me.address, trades: 1 });
  });
});
