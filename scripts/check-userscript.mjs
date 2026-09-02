import { readFile } from 'node:fs/promises';

const scriptPath = new URL('../TronClassDownloader4SZU.user.js', import.meta.url);
const source = await readFile(scriptPath, 'utf8');

const requiredMetadata = [
  '// ==UserScript==',
  '// @name         深圳大学荔园畅课课件下载助手',
  '// @version      2.1.1',
  '// @license      MIT',
  '// @homepageURL  https://github.com/Ethereaty/TronClassDownloader4SZU',
  '// @supportURL   https://github.com/Ethereaty/TronClassDownloader4SZU/issues',
  '// @updateURL    https://raw.githubusercontent.com/Ethereaty/TronClassDownloader4SZU/main/TronClassDownloader4SZU.user.js',
  '// @downloadURL  https://raw.githubusercontent.com/Ethereaty/TronClassDownloader4SZU/main/TronClassDownloader4SZU.user.js',
  '// @match        https://lms.szu.edu.cn/course/*',
  '// @match        https://lms.szu.edu.cn/user/*',
  '// @match        https://lms.szu.edu.cn/note-bene/pdf-viewer*',
  '// @grant        GM_download',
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

console.log('Userscript metadata and permission guard checks passed.');
