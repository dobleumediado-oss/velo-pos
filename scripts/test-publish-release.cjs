'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const script = path.resolve(__dirname, 'publish-release.sh');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'velo-publish-test-'));
try {
  const bin = path.join(temp, 'bin'); fs.mkdirSync(bin);
  const mock = path.join(bin, 'gh');
  fs.writeFileSync(mock, '#!/bin/bash\necho "$*" >> "$TEST_LOG"\nif [ "$1" = api ] || [ "$2" = list ]; then [ "${QUERY_MODE:-0}" != error ] || exit 1; echo "${QUERY_MODE:-0}"; exit 0; fi\nn=$(grep -Ec "^release (create|edit) " "$TEST_LOG" || true)\n[ "$n" != "${FAIL_AT:-0}" ]\n', { mode: 0o755 });
  for (const [dir, yml, name] of [['terminal','latest.yml','Velo-POS-Terminal'],['tech','latest-tech.yml','Velo-Tech-POS'],['server','server.yml','Velo-POS-Server'],['tech-server','server-tech.yml','Velo-Tech-POS-Server']]) {
    const folder = path.join(temp, 'dist', dir); fs.mkdirSync(folder, { recursive: true });
    for (const file of [name+'-Setup-1.68.1.exe', name+'-Setup-1.68.1.exe.blockmap', yml]) fs.writeFileSync(path.join(folder, file), 'synthetic');
  }
  function run(failAt, tag='v1.68.1', queryMode='0') {
    const log = path.join(temp,'calls.log'); fs.writeFileSync(log,'');
    const result = spawnSync('bash',[script], { cwd: temp, encoding:'utf8', env:{ ...process.env,
      PATH: bin + path.delimiter + process.env.PATH, GH_TOKEN:'synthetic', GITHUB_REF_NAME:tag,
      GITHUB_SHA:'0123456789012345678901234567890123456789', TEST_LOG:log, FAIL_AT:String(failAt), QUERY_MODE:queryMode } });
    return { result, calls:fs.readFileSync(log,'utf8').trim().split('\n').filter(Boolean) };
  }
  const good = run(0); assert.equal(good.result.status, 0, good.result.stderr);
  const mutations = calls => calls.filter(x => /^release (create|edit) /.test(x));
  const writes = mutations(good.calls);
  assert.deepEqual(writes.map(x=>x.split(' ')[1]), ['create','create','edit','edit']);
  assert(writes[0].includes('--repo dobleumediado-oss/velo-pos-releases') && writes[0].includes('--draft'));
  assert(writes[1].includes('--repo dobleumediado-oss/velo-pos') && writes[1].includes('--target 0123456789012345678901234567890123456789') && writes[1].includes('--draft'));
  for (let i=1;i<=2;i++) { const failed=run(i); assert.notEqual(failed.result.status,0); assert(!failed.calls.some(x=>x.startsWith('release edit '))); }
  for (let i=3;i<=4;i++) { const failed=run(i); assert.notEqual(failed.result.status,0); assert.equal(mutations(failed.calls).length,i); }
  for (const mode of ['1','error']) { const blocked=run(0,'v1.68.1',mode); assert.notEqual(blocked.result.status,0); assert.equal(mutations(blocked.calls).length,0); }
  assert.notEqual(run(0,'release').result.status,0);
  const checkLog = path.join(temp, 'check.log'); fs.writeFileSync(checkLog, '');
  const check = spawnSync('bash', [script, '--check-only'], { cwd:temp, encoding:'utf8', env:{
    ...process.env, PATH:bin + path.delimiter + process.env.PATH, GITHUB_REF_NAME:'v1.68.1', TEST_LOG:checkLog,
  } });
  assert.equal(check.status, 0, check.stderr);
  assert.equal(fs.readFileSync(checkLog, 'utf8'), '');
  fs.unlinkSync(path.join(temp,'dist','tech','latest-tech.yml'));
  const missing=run(0); assert.notEqual(missing.result.status,0); assert.equal(missing.calls.length,0);
  const workflow=fs.readFileSync(path.resolve(__dirname,'../.github/workflows/release.yml'),'utf8');
  assert.match(workflow, /if: github\.repository == 'dobleumediado-oss\/velo-pos-privado'/);
  assert.match(workflow, /bash scripts\/publish-release\.sh/);
  console.log('PASS publicación simulada: borradores, orden, fallos, archivos ausentes y protección del espejo');
} finally { fs.rmSync(temp,{ recursive:true, force:true }); }
