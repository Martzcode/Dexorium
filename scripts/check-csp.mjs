// Guards the packaged app's style CSP.
//
// When index.html contains an inline <style>, Tauri adds `'nonce-…'` to the
// `style-src` directive of the packaged app. Browsers then ignore
// `'unsafe-inline'`, so the styles Angular injects at runtime are blocked:
// the CDK virtual scroll viewport loses `overflow: auto`, and the Pokédex list
// shows its first rows with no scrollbar. `tauri dev` does not show it, because
// the dev server's HTML is not rewritten.
//
// `dangerousDisableAssetCspModification` must therefore list `style-src` as
// long as the CSP relies on `'unsafe-inline'` for styles.
import { readFileSync } from 'node:fs';

const config = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'));
const security = config.app?.security ?? {};

const styleSources = (csp) =>
  (csp ?? '')
    .split(';')
    .map((directive) => directive.trim().split(/\s+/))
    .find(([name]) => name === 'style-src')
    ?.slice(1) ?? [];

const disabled = security.dangerousDisableAssetCspModification;
const keepsStyleSrc =
  disabled === true || (Array.isArray(disabled) && disabled.includes('style-src'));

// Only the packaged CSP matters: the dev CSP is not rewritten by Tauri.
if (styleSources(security.csp).includes("'unsafe-inline'") && !keepsStyleSrc) {
  console.error(
    '::error file=src-tauri/tauri.conf.json::app.security.csp relies on \'unsafe-inline\' for styles, but Tauri adds a nonce to style-src in the packaged app and browsers then ignore it. Add "style-src" to app.security.dangerousDisableAssetCspModification so runtime styles (CDK virtual scroll) keep working.',
  );
  process.exit(1);
}

console.log('Style CSP keeps unsafe-inline effective in the packaged app.');
