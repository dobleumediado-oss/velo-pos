'use strict';
// Defensa de pruebas Node: únicamente loopback; no se cargan credenciales reales.
const net=require('node:net'),http=require('node:http'),https=require('node:https');
function local(host){return !host||['localhost','127.0.0.1','::1','[::1]'].includes(host);}
function assertHost(host){if(!local(host))throw Error('RUNNER_NETWORK_BLOCKED: '+String(host).replace(/[^a-zA-Z0-9.:-]/g,''));}
const connect=net.Socket.prototype.connect;
net.Socket.prototype.connect=function(...args){
 let first=args[0];
 if(Array.isArray(first))first=first[0];
 if(typeof first==='object')assertHost(first.host||first.hostname);
 else if(typeof first==='number')assertHost(typeof args[1]==='string'?args[1]:null);
 else if(typeof first==='string'&&!first.startsWith('/')&&!first.startsWith('\\\\'))throw Error('RUNNER_NETWORK_BLOCKED: conexión no local');
 return connect.apply(this,args);
};
for(const api of [http,https])for(const key of ['request','get']){
 const original=api[key];api[key]=function(input,...args){const host=typeof input==='string'||input instanceof URL?new URL(input).hostname:input?.hostname||input?.host;assertHost(host);return original.call(this,input,...args);};
}
const fetch=globalThis.fetch;
if(fetch)globalThis.fetch=function(input,...args){assertHost(new URL(typeof input==='string'||input instanceof URL?input:input.url).hostname);return fetch.call(this,input,...args);};
