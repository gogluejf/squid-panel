import type { Plugin } from 'vite';

// Vite 5's dev client reloads the document after a lost HMR connection.
// Patch only that recovery branch, not update/full-reload messages. Fail
// loudly after a Vite upgrade rather than silently patching the wrong code.
const recovery = 'await waitForSuccessfulPing(protocol, hostAndPath);\n      location.reload();';
const reconnect = 'await waitForSuccessfulPing(protocol, hostAndPath);\n      socket = setupWebSocket(protocol, hostAndPath);';

export function patchReconnect(code: string): string {
  if (code.split(recovery).length !== 2) {
    throw new Error('Panel HMR reconnect patch: unsupported Vite client; review recovery code before upgrading.');
  }
  return code.replace(recovery, reconnect);
}

export function preservePanelOnReconnect(): Plugin {
  return {
    name: 'panel-preserve-on-hmr-reconnect',
    apply: 'serve',
    enforce: 'post',
    transform(code, id) {
      if (!id.replaceAll('\\', '/').split('?')[0].endsWith('/vite/dist/client/client.mjs')) return;
      return { code: patchReconnect(code), map: null };
    },
  };
}
