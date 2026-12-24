'use strict';
// Offline unit check: no sockets, live sites, profiles, or media files are used.
// Usage: node --test check-net-fetch.cjs (cwd: patched Electron source, Node 24).
const fs = require('node:fs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { stripTypeScriptTypes } = require('node:module');
const { Writable, Readable } = require('node:stream');
const src = fs.readFileSync(process.env.QA_NET_FETCH_SOURCE || 'lib/browser/api/net-fetch.ts', 'utf8');
const internal = "import { allowAnyProtocol } from '@electron/internal/common/api/net-client-request';";
const typeOnly = "import { ClientRequestConstructorOptions, ClientRequest, IncomingMessage, Session as SessionT } from 'electron/main';";
assert.ok(src.includes(internal) && src.includes(typeOnly), 'This harness targets Electron v44.4.4-ac3-eac3');
const js = stripTypeScriptTypes(src.replace(internal, 'const allowAnyProtocol = (options) => options;').replace(typeOnly, ''), { mode: 'transform' });
const implementation = import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'));
async function exchange(headers, { method='GET', statusCode=200, contents='sample data' }={}) {
  const { fetchWithSession } = await implementation;
  const r = new Writable({ write(_part, _encoding, done) { done(); } });
  let aborts = 0;
  Object.assign(r, { _urlLoaderOptions:{}, setHeader() {}, abort() { aborts++; } });
  // This established API accepts a request factory; use a local test double.
  const promise = fetchWithSession('https://sample.invalid/', {method}, undefined, () => r);
  // Handle an expected rejection before the fake transport publishes its response.
  promise.catch(() => {});
  const incoming = Readable.from([Buffer.from(contents)], { objectMode:false });
  Object.assign(incoming, { headers, statusCode, statusMessage:'OK' });
  assert.doesNotThrow(() => r.emit('response', incoming), 'only this fetch may fail; its callback must not throw');
  return { promise, countAborts: () => aborts };
}
test('plain headers and the response body pass through', async () => {
  const { promise, countAborts } = await exchange({ 'content-type':'text/plain' });
  const result = await promise;
  assert.equal(result.headers.get('content-type'), 'text/plain');
  assert.equal(await result.text(), 'sample data');
  assert.equal(countAborts(), 0);
});
test('a header that is already a ByteString is not re-encoded', async () => {
  const { promise } = await exchange({ 'x-label':'caf\u00e9' });
  assert.equal((await promise).headers.get('x-label'), 'caf\u00e9');
});
test('unrepresentable display metadata rejects only its request; the next request still succeeds', async () => {
  const { promise, countAborts } = await exchange({ 'x-label':'Тест' });
  await assert.rejects(promise, TypeError);
  assert.equal(countAborts(), 1);
  const next = await exchange({ 'content-type':'text/plain' });
  assert.equal(await (await next.promise).text(), 'sample data');
});
test('HEAD responses remain bodyless', async () => {
  const { promise } = await exchange({}, { method:'HEAD' });
  assert.equal((await promise).body, null);
});
