import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import vm from 'node:vm';
import Essentia from 'essentia.js/dist/essentia.js-core.es.js';
import { expect, it } from 'vitest';
import { closures } from '../../scripts/closures.ts';
import { analyze } from '../../src/audio/analyze.ts';
import { DEMOS, makeDemo } from '../../src/audio/demo.ts';
import { makeListener } from '../../src/audio/listener.ts';

const require = createRequire(import.meta.url), file = require.resolve('essentia.js/dist/essentia-wasm.umd.js');

/** Loads Essentia somewhere that refuses to turn strings into code, the way a strict host does. */
function strict(code: string) {
  const module = { exports: {} as any };
  const context = vm.createContext({ module, exports: module.exports, require, process, console, __filename: file, __dirname: dirname(file), WebAssembly, TextDecoder, Buffer, performance, setTimeout, Uint8Array, Int8Array, Int16Array, Uint16Array, Int32Array, Uint32Array, Float32Array, Float64Array, ArrayBuffer }, { codeGeneration: { strings: false, wasm: true } });
  vm.runInContext(code, context);
  return module.exports.EssentiaWASM ?? module.exports;
}

it('hears exactly the same without building code from strings', () => {
  const [l, r] = makeDemo(DEMOS[0]!), mono = l.map((v, i) => (v + r[i]!) / 2), source = readFileSync(file, 'utf8');
  const usual = analyze(mono, 44100, makeListener(new Essentia(require(file))), 0.8);
  expect(analyze(mono, 44100, makeListener(new Essentia(strict(closures(source)))), 0.8)).toEqual(usual);
}, 60_000);

it('would have failed before', () => {
  expect(() => new Essentia(strict(readFileSync(file, 'utf8')))).toThrow(/Code generation from strings/);
});

it('says so when the package changes under it', () => {
  expect(() => closures('nothing like it')).toThrow('Essentia changed');
});
