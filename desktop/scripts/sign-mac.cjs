const { signAsync } = require('@electron/osx-sign');
const { execFileSync } = require('node:child_process');

// Keep local builds on the owner's fixed certificate and existing bundle IDs.
// This is a local development signature, not Developer ID/notarization.
module.exports = async function signMac(options) {
  await signAsync({
    ...options,
    // osx-sign's generic identity lookup omits this local certificate; codesign
    // resolves the exact name and fails if its private key is unavailable.
    identity: 'Local Development Code Signing', identityValidation: false,
    preAutoEntitlements: false, preEmbedProvisioningProfile: false,
    gatekeeperAssess: false, strictVerify: undefined,
    optionsForFile: file => ({ hardenedRuntime: false, timestamp: 'none',
      ...(file.endsWith('/Resources/mcp-tunnel/mcp-keychain') ? {
        hardenedRuntime: true, additionalArguments: ['--identifier', 'io.github.alexbeatsz.shale.mcp-keychain'],
      } : {}),
      ...(file.endsWith('/Resources/input-method/im-select-context.node') ? {
        additionalArguments: ['--identifier', 'io.github.alexbeatsz.shale.input-context'],
      } : {}),
      ...(file.endsWith('/Resources/input-method/im-select') ? {
        additionalArguments: ['--identifier', 'io.github.alexbeatsz.shale.input-method'],
      } : {}),
    }),
  });
  execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', options.app], { stdio: 'inherit' });
};
