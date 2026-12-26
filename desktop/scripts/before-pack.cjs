module.exports = async context => {
  const arch = ['ia32', 'x64', 'armv7l', 'arm64', 'universal'][context.arch];
  if (context.electronPlatformName === 'darwin') {
    const { buildMcpKeychain } = await import('./build-mcp-keychain.mjs');
    buildMcpKeychain(arch);
  }
  const { buildInputMethod } = await import('./build-input-method.mjs');
  buildInputMethod(context.electronPlatformName, arch);
};
