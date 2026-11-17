// electron-builder custom Windows signer (win.signtoolOptions.sign).
//
// Signs with an SSL.com code-signing certificate (IV/OV/EV) through the
// eSigner cloud service, using SSL.com's CodeSignTool. The private key never
// leaves SSL.com's HSM; CI only holds account credentials as secrets.
//
// Signing happens only when all of these environment variables are set
// (CI sets them from repository secrets on release tags):
//   ES_USERNAME, ES_PASSWORD, ES_TOTP_SECRET  eSigner account + TOTP secret
//   ES_CREDENTIAL_ID                           optional if the account has one certificate
//   CODESIGNTOOL_DIR                           folder containing CodeSignTool.bat
// Without them every file is left unsigned and the build carries on, so local
// and pull-request builds keep working.
const { execFileSync } = require('node:child_process');
const { basename } = require('node:path');
const { join } = require('node:path');

/** True if Windows already considers the file validly signed (e.g. Microsoft's own DLLs). */
function alreadySigned(file) {
  try {
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      `(Get-AuthenticodeSignature -LiteralPath '${file.replace(/'/g, "''")}').Status`], { encoding: 'utf8' });
    return out.trim() === 'Valid';
  } catch {
    return false;
  }
}

exports.default = async function sign(config) {
  const file = config.path;
  const { ES_USERNAME, ES_PASSWORD, ES_TOTP_SECRET, ES_CREDENTIAL_ID, CODESIGNTOOL_DIR } = process.env;

  if (!ES_USERNAME || !ES_PASSWORD || !ES_TOTP_SECRET || !CODESIGNTOOL_DIR) {
    console.log(`  • not signing ${basename(file)}: no eSigner credentials (expected outside release builds)`);
    return;
  }
  // One SHA-256 signature is all modern Windows needs; skip any extra hash pass.
  if (config.hash && config.hash !== 'sha256') return;
  // Each eSigner signature counts against the plan's quota, so don't re-sign
  // files that already carry a valid signature.
  if (alreadySigned(file)) {
    console.log(`  • ${basename(file)} is already signed; leaving it`);
    return;
  }

  const args = [
    'sign',
    `-username=${ES_USERNAME}`,
    `-password=${ES_PASSWORD}`,
    `-totp_secret=${ES_TOTP_SECRET}`,
    ...(ES_CREDENTIAL_ID ? [`-credential_id=${ES_CREDENTIAL_ID}`] : []),
    `-input_file_path=${file}`,
    '-override=true',
  ];
  let output = '';
  try {
    output = execFileSync('cmd.exe', ['/d', '/c', join(CODESIGNTOOL_DIR, 'CodeSignTool.bat'), ...args], {
      cwd: CODESIGNTOOL_DIR, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (e) {
    output = `${e.stdout ?? ''}${e.stderr ?? ''}`;
  }
  // CodeSignTool can exit 0 on failure, so check what it says.
  if (!/Code signed successfully/i.test(output)) {
    throw new Error(`eSigner failed to sign ${basename(file)}:\n${output.replace(ES_PASSWORD, '***').replace(ES_TOTP_SECRET, '***')}`);
  }
  console.log(`  • signed ${basename(file)} with eSigner`);
};
