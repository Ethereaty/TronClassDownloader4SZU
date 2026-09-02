import { readFile } from 'node:fs/promises';

const scriptPath = new URL('../TronClassDownloader4SZU.user.js', import.meta.url);
const source = await readFile(scriptPath, 'utf8');

const requiredMetadata = [
  '// ==UserScript==',
  '// @name         深圳大学荔园畅课课件下载助手',
  '// @version      2.1.2',
  '// @license      MIT',
  '// @homepageURL  https://github.com/Ethereaty/TronClassDownloader4SZU',
  '// @supportURL   https://github.com/Ethereaty/TronClassDownloader4SZU/issues',
  '// @updateURL    https://raw.githubusercontent.com/Ethereaty/TronClassDownloader4SZU/main/TronClassDownloader4SZU.user.js',
  '// @downloadURL  https://raw.githubusercontent.com/Ethereaty/TronClassDownloader4SZU/main/TronClassDownloader4SZU.user.js',
  '// @match        https://lms.szu.edu.cn/course/*',
  '// @match        https://lms.szu.edu.cn/user/*',
  '// @match        https://lms.szu.edu.cn/note-bene/pdf-viewer*',
  '// @grant        GM_download',
  '// @grant        GM_openInTab',
  '// ==/UserScript==',
];

for (const item of requiredMetadata) {
  if (!source.includes(item)) {
    throw new Error(`Missing userscript metadata: ${item}`);
  }
}

const forbiddenMetadata = [
  '// @match        https://*/course/*',
  '// @match        https://*/user/*',
  '// @connect      *',
];

for (const item of forbiddenMetadata) {
  if (source.includes(item)) {
    throw new Error(`Overly broad userscript metadata: ${item}`);
  }
}

if (!source.includes("reference.upload?.allow_download === true")) {
  throw new Error('Original-file downloads must respect allow_download.');
}

if (!source.includes("typeof GM_openInTab === 'function'")) {
  throw new Error('Browser fallback must use GM_openInTab to avoid popup blocking.');
}

if (!source.includes('其中 ${browserFallbacks} 个已交给 Edge 下载')) {
  throw new Error('Browser-fallback downloads must not be reported as completed.');
}

const fallbackStart = source.indexOf('  function triggerBrowserDownload');
const fallbackEnd = source.indexOf('\n\n  function createInterface', fallbackStart);
if (fallbackStart < 0 || fallbackEnd < 0) {
  throw new Error('Unable to locate browser download fallback for behavior check.');
}

const fallbackCalls = [];
const makeFallbackApi = new Function(
  'GM_openInTab',
  'GM_download',
  'document',
  'sanitizeFileName',
  `${source.slice(fallbackStart, fallbackEnd)}\nreturn { privilegedDownload };`,
);
const fallbackApi = makeFallbackApi(
  (url, options) => fallbackCalls.push({ url, options }),
  (details) => details.onerror({ error: 'not_whitelisted' }),
  { createElement: () => { throw new Error('Page popup fallback should not be used.'); } },
  (name) => name,
);
const fallbackResult = await fallbackApi.privilegedDownload('https://media2.szu.edu.cn/example', 'slides.ppt');

if (!fallbackResult.fallback || fallbackResult.popupFallback || fallbackCalls.length !== 1) {
  throw new Error('A non-whitelisted extension must be handed to GM_openInTab exactly once.');
}

if (fallbackCalls[0].options.active !== false || fallbackCalls[0].options.setParent !== true) {
  throw new Error('GM_openInTab fallback must open in a background child tab.');
}

console.log('Userscript metadata and permission guard checks passed.');
