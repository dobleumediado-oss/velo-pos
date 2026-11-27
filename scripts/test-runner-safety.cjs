'use strict';
const assert=require('node:assert/strict');
require('./runner-network-guard.cjs');
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
for(const sub of ['', 'apps/api', 'apps/api/prisma', 'apps/web']){
 const dir=path.join(root,sub);if(!fs.existsSync(dir))continue;
 for(const name of fs.readdirSync(dir))if(name.startsWith('.env')&&name!=='.env.example')throw Error('Retirar del worktree el archivo de entorno antes de probar: '+path.join(sub,name));
}

for(const key of ['GH_TOKEN','GITHUB_TOKEN','AWS_ACCESS_KEY_ID','AWS_SECRET_ACCESS_KEY','SMTP_PASSWORD','RESEND_API_KEY','DESKTOP_LICENSE_SIGNING_KEY','CSC_LINK','CSC_KEY_PASSWORD'])if(process.env[key])throw Error('Variable sensible heredada por el runner: '+key);
assert.throws(()=>require('node:net').connect({host:'example.com',port:443}),/RUNNER_NETWORK_BLOCKED/);
assert.throws(()=>require('node:https').get('https://example.com'),/RUNNER_NETWORK_BLOCKED/);
assert.throws(()=>fetch('https://example.com'),/RUNNER_NETWORK_BLOCKED/);
const server=require('node:net').createServer(socket=>socket.end());
server.listen(0,'127.0.0.1',()=>{const client=require('node:net').connect({host:'127.0.0.1',port:server.address().port});client.on('close',()=>server.close(()=>console.log('PASS: destinos externos rechazados y loopback operativo')));});
