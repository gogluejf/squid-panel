const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const ts = require('typescript');
const source = fs.readFileSync('src/App.tsx', 'utf8');
const ast = ts.createSourceFile('App.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const app = ast.statements.find(n => ts.isFunctionDeclaration(n) && n.name.text === 'App');
const names = ['ttsUpdateVolume', 'ttsEnsureContext', 'ttsFlushPcm', 'stopMicStream'];
const functions = app.body.statements.filter(n => ts.isFunctionDeclaration(n) && names.includes(n.name.text)).map(n => n.getText(ast)).join('\n');
const ref = current => ({ current });
const sources = [];
class AudioContext {
  state = 'running'; destination = {};
  createGain() { return { gain: { value: 1 }, connect() {} }; }
  createBuffer(_, length) { return { length, getChannelData: () => new Float32Array(length) }; }
  createBufferSource() {
    const src = { connect(node) { this.output = node; }, start() { this.started = true; }, stop() { throw Error('Playback must not stop'); } };
    sources.push(src); return src;
  }
}
const c = {
  window: { AudioContext }, console: { log() {}, warn() {} }, Int16Array,
  ttsGainRef: ref(null), ttsCtxRef: ref(null), ttsPlayingRef: ref(false),
  ttsQueueRef: ref([]), ttsPcmRef: ref([]), ttsSampleRateRef: ref(44100),
  audioEnabledRef: ref(true), holdingRef: ref(false), micCaptureActiveRef: ref(false),
  micAnalyserRef: ref(null), micNodeRef: ref(null), micCtxRef: ref(null), micStreamRef: ref(null), setStreaming() {},
};
vm.createContext(c);
vm.runInContext(ts.transpileModule(functions, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, c);
const receive = () => { c.ttsPcmRef.current.push(new Int16Array(4096)); c.ttsFlushPcm(); };
receive(); receive();
const first = sources[0];
assert.equal(first.output.gain.value, 1);
c.micCaptureActiveRef.current = true; c.ttsUpdateVolume();
assert.equal(first.output.gain.value, 0);
assert.equal(c.ttsPlayingRef.current, true);
receive(); // Incoming audio is processed normally while silent.
first.onended(); // Playback advances to the next queued source while silent.
assert.equal(sources[1].output.gain.value, 0);
const count = sources.length;
c.stopMicStream(); // Release, with NO new PCM arriving.
assert.equal(sources[1].output.gain.value, 1);
assert.equal(sources.length, count);
assert.equal(c.audioEnabledRef.current, true); // Header unchanged.
for (let i = 0; i < 10; i++) {
  c.micCaptureActiveRef.current = true; c.ttsUpdateVolume();
  assert.equal(c.ttsGainRef.current.gain.value, 0);
  c.stopMicStream(); assert.equal(c.ttsGainRef.current.gain.value, 1);
}
c.holdingRef.current = true; c.stopMicStream();
assert.equal(c.ttsGainRef.current.gain.value, 0);
c.holdingRef.current = false; c.audioEnabledRef.current = false; c.ttsUpdateVolume();
c.stopMicStream(); assert.equal(c.ttsGainRef.current.gain.value, 0);
assert(!source.includes('ttsDuckedRef'));
assert(!source.includes('src.stop()'));
console.log('PASS: queued playback continues silently; release restores gain without new PCM; repeated holds, overlapping capture and header mute preserved.');
