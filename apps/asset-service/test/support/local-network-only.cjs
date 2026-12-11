// Test-process isolation: allow local PostgreSQL/HTTP fixtures, deny outbound diagnostics.
const net = require('node:net');
const http = require('node:http');
const https = require('node:https');
const allowed = (host) =>
  ['localhost', '127.0.0.1', '::1', '[::1]'].includes(
    String(host).toLowerCase(),
  );
const denied = (host) =>
  new Error(`External network disabled for integration tests: ${host}`);
function checkUrl(value) {
  const url = new URL(
    typeof value === 'string' || value instanceof URL ? value : value.url,
  );
  if (!allowed(url.hostname)) throw denied(url.hostname);
}
const socketConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...original) {
  const args = Array.isArray(original[0]) ? original[0] : original;
  const first = args[0];
  if (first && typeof first === 'object') {
    if (first.host && !allowed(first.host)) throw denied(first.host);
  } else if (typeof args[1] === 'string' && !allowed(args[1]))
    throw denied(args[1]);
  return socketConnect.apply(this, original);
};
for (const module of [http, https]) {
  for (const method of ['request', 'get']) {
    const original = module[method];
    module[method] = function (target, ...args) {
      if (typeof target === 'string' || target instanceof URL) checkUrl(target);
      else if (target?.hostname || target?.host) {
        const host = target.hostname ?? target.host;
        if (!allowed(host)) throw denied(host);
      }
      return original.call(this, target, ...args);
    };
  }
}
if (globalThis.fetch) {
  const original = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    checkUrl(url);
    return original(url, options);
  };
}
module.exports = { allowed, checkUrl };
