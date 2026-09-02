// ==UserScript==
// @name         深圳大学荔园畅课课件下载助手
// @namespace    https://github.com/Ethereaty/TronClassDownloader4SZU
// @version      2.1.2
// @description  下载当前预览 PDF，或从畅课/TronClass 首页和课程页读取课程附件并选择性下载；优先下载教师允许的原文件，失败时退回预览 PDF，不读取或保存账号密码。
// @author       SZU community contributors
// @license      MIT
// @homepageURL  https://github.com/Ethereaty/TronClassDownloader4SZU
// @supportURL   https://github.com/Ethereaty/TronClassDownloader4SZU/issues
// @updateURL    https://raw.githubusercontent.com/Ethereaty/TronClassDownloader4SZU/main/TronClassDownloader4SZU.user.js
// @downloadURL  https://raw.githubusercontent.com/Ethereaty/TronClassDownloader4SZU/main/TronClassDownloader4SZU.user.js
// @match        https://lms.szu.edu.cn/course/*
// @match        https://lms.szu.edu.cn/user/*
// @match        https://lms.szu.edu.cn/note-bene/pdf-viewer*
// @run-at       document-idle
// @grant        GM_download
// @grant        GM_openInTab
// @connect      media2.szu.edu.cn
// @noframes
// ==/UserScript==

(function () {
  'use strict';

  const ROOT_ID = 'codex-tronclass-downloader';
  const REFRESH_DELAY_MS = 250;
  const SCAN_CONCURRENCY = 4;

  const state = {
    coursesLoaded: false,
    courses: [],
    files: [],
    selected: new Set(),
    scanning: false,
    downloading: false,
  };

  let refreshTimer = null;

  function toHttpUrl(value, base = window.location.href) {
    if (!value || typeof value !== 'string') return null;

    try {
      const url = new URL(value, base);
      return ['http:', 'https:'].includes(url.protocol) ? url : null;
    } catch {
      return null;
    }
  }

  function looksLikePdf(url) {
    if (!url) return false;
    if (/\.pdf$/i.test(url.pathname)) return true;
    return /\.pdf(?:$|[?#&])/i.test(url.href);
  }

  function extractPdfUrl(value, base = window.location.href) {
    const outer = toHttpUrl(value, base);
    if (!outer) return null;

    // 畅课预览地址形如：/note-bene/pdf-viewer?file=<真正的 PDF 地址>
    const nestedFile = outer.searchParams.get('file');
    if (nestedFile) {
      const nested = toHttpUrl(nestedFile, outer.href);
      if (looksLikePdf(nested)) return nested.href;
    }

    return looksLikePdf(outer) ? outer.href : null;
  }

  function sanitizeFileName(value) {
    const cleaned = String(value || '课程资料.pdf')
      .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
      .trim();
    return cleaned || '课程资料.pdf';
  }

  function fileNameFromUrl(pdfUrl, fallback = '课程资料.pdf') {
    try {
      const url = new URL(pdfUrl);
      const named = url.searchParams.get('name');
      if (named) return sanitizeFileName(named);

      const pathName = decodeURIComponent(url.pathname.split('/').pop() || fallback);
      return sanitizeFileName(pathName || fallback);
    } catch {
      return sanitizeFileName(fallback);
    }
  }

  function isVisible(element) {
    const rect = element.getBoundingClientRect();
    const style = window.getComputedStyle(element);
    return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden';
  }

  function collectCurrentPdfCandidates() {
    const found = new Map();

    function add(value, label, priority, sourceElement = null) {
      const url = extractPdfUrl(value);
      if (!url) return;

      const previous = found.get(url);
      const candidate = {
        url,
        name: label?.trim() || fileNameFromUrl(url),
        priority,
        visible: sourceElement ? isVisible(sourceElement) : true,
      };

      if (!previous || candidate.priority > previous.priority) found.set(url, candidate);
    }

    add(window.location.href, document.title, 100);

    document.querySelectorAll('iframe[src], iframe[data-src]').forEach((frame) => {
      const value = frame.getAttribute('src') || frame.getAttribute('data-src');
      const title = frame.getAttribute('title') || frame.getAttribute('aria-label');
      add(value, title, isVisible(frame) ? 95 : 80, frame);
    });

    document.querySelectorAll('embed[src], object[data]').forEach((element) => {
      const value = element.getAttribute('src') || element.getAttribute('data');
      add(value, element.getAttribute('title'), isVisible(element) ? 90 : 70, element);
    });

    document.querySelectorAll('a[href]').forEach((link) => {
      add(link.getAttribute('href'), link.textContent, isVisible(link) ? 60 : 40, link);
    });

    return [...found.values()].sort(
      (a, b) => (Number(b.visible) - Number(a.visible)) || (b.priority - a.priority),
    );
  }

  function currentCourseId() {
    const match = window.location.pathname.match(/\/course\/(\d+)/);
    return match ? Number(match[1]) : null;
  }

  function currentCourseName() {
    return document.title.split(/\s+-\s+/)[0]?.trim() || '当前课程';
  }

  async function fetchJson(path) {
    const response = await fetch(path, {
      method: 'GET',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    });

    if (!response.ok) {
      throw new Error(`请求失败（HTTP ${response.status}）`);
    }

    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('json')) {
      throw new Error('登录状态可能已失效，请刷新畅课页面后重试');
    }

    return response.json();
  }

  async function runPool(items, limit, worker) {
    const results = new Array(items.length);
    let nextIndex = 0;

    async function runner() {
      while (nextIndex < items.length) {
        const index = nextIndex;
        nextIndex += 1;
        results[index] = await worker(items[index], index);
      }
    }

    const runners = Array.from({ length: Math.min(limit, items.length) }, () => runner());
    await Promise.all(runners);
    return results;
  }

  function formatBytes(value) {
    const bytes = Number(value);
    if (!Number.isFinite(bytes) || bytes <= 0) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  }

  function triggerBrowserDownload(url) {
    if (typeof GM_openInTab === 'function') {
      try {
        GM_openInTab(url, {
          active: false,
          insert: true,
          setParent: true,
        });
        return { popupFallback: false };
      } catch {
        // 极旧版本的脚本管理器可能不支持对象参数；最后再退回普通网页链接。
      }
    }

    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    return { popupFallback: true };
  }

  function privilegedDownload(url, name) {
    return new Promise((resolve, reject) => {
      if (typeof GM_download !== 'function') {
        resolve({ fallback: true, ...triggerBrowserDownload(url) });
        return;
      }

      GM_download({
        url,
        name: sanitizeFileName(name),
        saveAs: false,
        conflictAction: 'uniquify',
        onload: () => resolve({ fallback: false, popupFallback: false }),
        onerror: (error) => {
          const reason = String(error?.error || '');
          if (reason === 'not_whitelisted') {
            resolve({ fallback: true, ...triggerBrowserDownload(url) });
            return;
          }
          reject(new Error(reason || '浏览器下载失败'));
        },
        ontimeout: () => reject(new Error('下载超时')),
        onabort: () => reject(new Error('下载已取消')),
      });
    });
  }

  function createInterface() {
    if (document.getElementById(ROOT_ID)) return document.getElementById(ROOT_ID);

    const root = document.createElement('section');
    root.id = ROOT_ID;
    root.innerHTML = `
      <button class="tc-current" type="button" hidden>⬇ 下载当前 PDF</button>
      <button class="tc-toggle" type="button" aria-expanded="false">📚 课程文件</button>
      <div class="tc-panel" hidden>
        <div class="tc-title">畅课课程文件下载</div>
        <div class="tc-course-controls">
          <select class="tc-course-select" aria-label="选择课程"><option value="">正在读取课程…</option></select>
          <button class="tc-scan" type="button">读取文件</button>
        </div>
        <div class="tc-status">打开面板后会读取课程列表；不会保存账号或登录信息。</div>
        <div class="tc-bulk" hidden>
          <label><input class="tc-select-all" type="checkbox"> 全选</label>
          <button class="tc-download-selected" type="button" disabled>下载选中（0）</button>
        </div>
        <div class="tc-file-list"></div>
        <div class="tc-tip">教师允许下载时优先保存 PPTX 等原文件；否则自动退回畅课生成的预览 PDF。</div>
      </div>
    `;

    const style = document.createElement('style');
    style.textContent = `
      #${ROOT_ID} {
        position: fixed;
        right: 22px;
        bottom: 22px;
        z-index: 2147483647;
        display: grid;
        grid-template-columns: auto auto;
        gap: 8px;
        font: 14px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        color: #172033;
      }
      #${ROOT_ID} button, #${ROOT_ID} select {
        box-sizing: border-box;
        border-radius: 10px;
        font: inherit;
      }
      #${ROOT_ID} button {
        appearance: none;
        border: 0;
        padding: 10px 14px;
        cursor: pointer;
        box-shadow: 0 5px 18px rgba(18, 35, 72, .22);
      }
      #${ROOT_ID} button:focus-visible, #${ROOT_ID} select:focus-visible { outline: 3px solid rgba(38, 117, 255, .4); outline-offset: 2px; }
      #${ROOT_ID} button:disabled { cursor: default; opacity: .55; }
      #${ROOT_ID} .tc-current { background: #246bfd; color: #fff; font-weight: 650; }
      #${ROOT_ID} .tc-toggle { background: #fff; color: #25324a; }
      #${ROOT_ID} .tc-panel {
        grid-column: 1 / -1;
        width: min(520px, calc(100vw - 44px));
        max-height: min(70vh, 620px);
        overflow: auto;
        box-sizing: border-box;
        padding: 15px;
        border: 1px solid rgba(42, 59, 91, .14);
        border-radius: 14px;
        background: rgba(255, 255, 255, .98);
        box-shadow: 0 10px 35px rgba(18, 35, 72, .25);
      }
      #${ROOT_ID} .tc-title { margin-bottom: 11px; font-size: 16px; font-weight: 750; }
      #${ROOT_ID} .tc-course-controls { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 8px; }
      #${ROOT_ID} .tc-course-select { min-width: 0; padding: 9px 10px; border: 1px solid #d8deea; background: #fff; color: #172033; }
      #${ROOT_ID} .tc-scan, #${ROOT_ID} .tc-download-selected { background: #246bfd; color: #fff; box-shadow: none; }
      #${ROOT_ID} .tc-status { margin: 10px 0; color: #5d6980; font-size: 12px; }
      #${ROOT_ID} .tc-status.tc-error { color: #b42318; }
      #${ROOT_ID} .tc-bulk { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin: 10px 0 4px; }
      #${ROOT_ID} .tc-download-selected { padding: 8px 11px; }
      #${ROOT_ID} .tc-file-row { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 10px; align-items: center; padding: 9px 0; border-top: 1px solid #edf0f5; }
      #${ROOT_ID} .tc-file-row:first-child { border-top: 0; }
      #${ROOT_ID} .tc-file-name { overflow-wrap: anywhere; }
      #${ROOT_ID} .tc-file-meta { margin-top: 2px; color: #778197; font-size: 11px; }
      #${ROOT_ID} .tc-download-one { padding: 7px 10px; background: #eef4ff; color: #1454ca; box-shadow: none; }
      #${ROOT_ID} .tc-empty, #${ROOT_ID} .tc-tip { color: #68748a; font-size: 12px; }
      #${ROOT_ID} .tc-empty { padding: 12px 0; }
      #${ROOT_ID} .tc-tip { margin-top: 9px; }
    `;

    document.head.appendChild(style);
    document.body.appendChild(root);

    root.querySelector('.tc-current').addEventListener('click', () => {
      const current = collectCurrentPdfCandidates()[0];
      if (!current) {
        window.alert('还没有检测到 PDF，请先在畅课页面中打开文件预览。');
        return;
      }
      triggerBrowserDownload(current.url);
    });

    root.querySelector('.tc-toggle').addEventListener('click', async (event) => {
      const panel = root.querySelector('.tc-panel');
      const shouldOpen = panel.hidden;
      panel.hidden = !shouldOpen;
      event.currentTarget.setAttribute('aria-expanded', String(shouldOpen));
      if (shouldOpen && !state.coursesLoaded) await loadCourses();
    });

    root.querySelector('.tc-scan').addEventListener('click', () => {
      const courseId = Number(root.querySelector('.tc-course-select').value);
      if (courseId) scanCourse(courseId);
    });

    root.querySelector('.tc-course-select').addEventListener('change', () => {
      state.files = [];
      state.selected.clear();
      renderFileList();
      showStatus('点击“读取文件”获取这门课程的课件。');
    });

    root.querySelector('.tc-select-all').addEventListener('change', (event) => {
      state.selected.clear();
      if (event.currentTarget.checked) state.files.forEach((file) => state.selected.add(file.referenceId));
      renderFileList();
    });

    root.querySelector('.tc-download-selected').addEventListener('click', downloadSelected);

    return root;
  }

  function showStatus(message, isError = false) {
    const root = createInterface();
    const status = root.querySelector('.tc-status');
    status.textContent = message;
    status.classList.toggle('tc-error', isError);
  }

  function renderCurrentPdfButton() {
    const root = createInterface();
    const button = root.querySelector('.tc-current');
    const current = collectCurrentPdfCandidates()[0];
    button.hidden = !current;
    if (current) button.title = current.name;
  }

  function normalizedCourse(raw) {
    const id = Number(raw?.id || raw?.course_id);
    if (!Number.isInteger(id) || id <= 0) return null;
    return {
      id,
      name: String(raw?.name || raw?.title || raw?.course_name || `课程 ${id}`).trim(),
    };
  }

  async function loadCourses() {
    const root = createInterface();
    const select = root.querySelector('.tc-course-select');
    const scanButton = root.querySelector('.tc-scan');
    select.disabled = true;
    scanButton.disabled = true;
    showStatus('正在读取课程列表…');

    try {
      const conditions = encodeURIComponent(JSON.stringify({ status: 'ongoing' }));
      const data = await fetchJson(`/api/my-courses?conditions=${conditions}`);
      const courses = (data.courses || []).map(normalizedCourse).filter(Boolean);

      const openCourseId = currentCourseId();
      if (openCourseId && !courses.some((course) => course.id === openCourseId)) {
        courses.unshift({ id: openCourseId, name: currentCourseName() });
      }

      const unique = new Map(courses.map((course) => [course.id, course]));
      state.courses = [...unique.values()];
      state.coursesLoaded = true;

      select.replaceChildren();
      state.courses.forEach((course) => {
        const option = document.createElement('option');
        option.value = String(course.id);
        option.textContent = course.name;
        if (course.id === openCourseId) option.selected = true;
        select.appendChild(option);
      });

      select.disabled = !state.courses.length;
      scanButton.disabled = !state.courses.length;

      if (!state.courses.length) {
        showStatus('没有读取到正在进行的课程。请确认仍处于登录状态。', true);
        return;
      }

      showStatus(`已读取 ${state.courses.length} 门课程。选择课程后点击“读取文件”。`);

      if (openCourseId) await scanCourse(openCourseId);
    } catch (error) {
      state.coursesLoaded = false;
      select.replaceChildren(new Option('读取失败', ''));
      select.disabled = true;
      scanButton.disabled = true;
      showStatus(error.message || '课程列表读取失败', true);
    }
  }

  async function scanCourse(courseId) {
    if (state.scanning || !Number.isInteger(courseId) || courseId <= 0) return;

    const root = createInterface();
    const scanButton = root.querySelector('.tc-scan');
    state.scanning = true;
    state.files = [];
    state.selected.clear();
    scanButton.disabled = true;
    renderFileList();
    showStatus('正在读取课程课件…');

    try {
      const data = await fetchJson(`/api/courses/${courseId}/activities?sub_course_id=0`);
      const activities = Array.isArray(data.activities) ? data.activities : [];
      const materials = activities.filter((activity) => activity?.type === 'material');
      const targets = materials.length ? materials : activities;

      if (!targets.length) {
        showStatus('这门课程暂时没有可读取的课件活动。');
        return;
      }

      let completed = 0;
      const referenceGroups = await runPool(targets, SCAN_CONCURRENCY, async (activity) => {
        try {
          const refs = await fetchJson(`/api/activities/${Number(activity.id)}/upload_references`);
          return (refs.references || [])
            .filter((reference) => reference && !reference.deleted)
            .map((reference) => ({
              referenceId: Number(reference.id),
              uploadId: Number(reference.upload?.id),
              allowOriginalDownload: reference.upload?.allow_download === true,
              name: String(reference.name || reference.upload?.name || '未命名文件'),
              activityTitle: String(activity.title || '未命名课件'),
              size: Number(reference.upload?.size || reference.upload?.file_size || 0),
            }))
            .filter((file) => Number.isInteger(file.referenceId) && file.referenceId > 0);
        } catch {
          return [];
        } finally {
          completed += 1;
          showStatus(`正在读取课件附件… ${completed}/${targets.length}`);
        }
      });

      const unique = new Map();
      referenceGroups.flat().forEach((file) => unique.set(file.referenceId, file));
      state.files = [...unique.values()];
      renderFileList();

      if (!state.files.length) {
        showStatus(`读取了 ${targets.length} 个课件活动，但没有发现附件。`);
      } else {
        const originalCount = state.files.filter((file) => file.allowOriginalDownload && file.uploadId > 0).length;
        showStatus(`已发现 ${state.files.length} 个文件，其中 ${originalCount} 个可下载原文件；勾选后可批量下载。`);
      }
    } catch (error) {
      showStatus(error.message || '课程文件读取失败', true);
    } finally {
      state.scanning = false;
      scanButton.disabled = false;
    }
  }

  function renderFileList() {
    const root = createInterface();
    const list = root.querySelector('.tc-file-list');
    const bulk = root.querySelector('.tc-bulk');
    const selectAll = root.querySelector('.tc-select-all');
    const downloadSelectedButton = root.querySelector('.tc-download-selected');

    list.replaceChildren();
    bulk.hidden = !state.files.length;

    if (!state.files.length) {
      const empty = document.createElement('div');
      empty.className = 'tc-empty';
      empty.textContent = state.scanning ? '正在读取…' : '尚未读取课程文件。';
      list.appendChild(empty);
      selectAll.checked = false;
      selectAll.indeterminate = false;
      downloadSelectedButton.disabled = true;
      downloadSelectedButton.textContent = '下载选中（0）';
      return;
    }

    state.files.forEach((file) => {
      const row = document.createElement('div');
      row.className = 'tc-file-row';

      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = state.selected.has(file.referenceId);
      checkbox.setAttribute('aria-label', `选择 ${file.name}`);
      checkbox.addEventListener('change', () => {
        if (checkbox.checked) state.selected.add(file.referenceId);
        else state.selected.delete(file.referenceId);
        updateSelectionControls();
      });

      const description = document.createElement('div');
      const name = document.createElement('div');
      const meta = document.createElement('div');
      name.className = 'tc-file-name';
      name.textContent = file.name;
      meta.className = 'tc-file-meta';
      const format = file.allowOriginalDownload && file.uploadId > 0 ? '原文件优先' : 'PDF 预览';
      meta.textContent = [file.activityTitle, formatBytes(file.size), format].filter(Boolean).join(' · ');
      description.append(name, meta);

      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'tc-download-one';
      button.textContent = file.allowOriginalDownload && file.uploadId > 0 ? '原文件' : 'PDF';
      button.disabled = state.downloading;
      button.addEventListener('click', () => downloadOneWithStatus(file));

      row.append(checkbox, description, button);
      list.appendChild(row);
    });

    updateSelectionControls();
  }

  function updateSelectionControls() {
    const root = createInterface();
    const selectAll = root.querySelector('.tc-select-all');
    const downloadButton = root.querySelector('.tc-download-selected');
    const selectedCount = state.selected.size;

    selectAll.checked = state.files.length > 0 && selectedCount === state.files.length;
    selectAll.indeterminate = selectedCount > 0 && selectedCount < state.files.length;
    downloadButton.disabled = state.downloading || selectedCount === 0;
    downloadButton.textContent = `下载选中（${selectedCount}）`;
  }

  async function resolveDownload(file) {
    if (file.allowOriginalDownload && Number.isInteger(file.uploadId) && file.uploadId > 0) {
      try {
        const originalData = await fetchJson(`/api/uploads/${file.uploadId}/url`);
        const originalUrl = toHttpUrl(originalData.url);
        if (originalUrl) {
          return {
            url: originalUrl.href,
            name: fileNameFromUrl(originalUrl.href, file.name),
            kind: '原文件',
          };
        }
      } catch {
        // 原文件接口偶尔不可用；下面继续尝试平台生成的预览 PDF。
      }
    }

    const data = await fetchJson(`/api/uploads/reference/document/${file.referenceId}/url`);
    const url = toHttpUrl(data.url);
    if (!url) throw new Error('平台没有返回有效下载地址');

    let fallbackName = file.name;
    if (!/\.pdf$/i.test(fallbackName)) fallbackName = fallbackName.replace(/\.[^.]+$/, '') + '.pdf';
    return { url: url.href, name: fileNameFromUrl(url.href, fallbackName), kind: 'PDF' };
  }

  async function downloadFile(file) {
    const descriptor = await resolveDownload(file);
    const result = await privilegedDownload(descriptor.url, descriptor.name);
    return { ...descriptor, ...result };
  }

  async function downloadOneWithStatus(file) {
    if (state.downloading) return;
    state.downloading = true;
    renderFileList();
    showStatus(`正在下载：${file.name}`);

    try {
      const descriptor = await downloadFile(file);
      if (descriptor.fallback) {
        const warning = descriptor.popupFallback ? '；若地址栏显示拦截，请允许本站弹出窗口' : '';
        showStatus(`已交给 Edge 下载${descriptor.kind}：${descriptor.name}${warning}`);
      } else {
        showStatus(`已完成下载${descriptor.kind}：${descriptor.name}`);
      }
    } catch (error) {
      showStatus(`${file.name}：${error.message || '下载失败'}`, true);
    } finally {
      state.downloading = false;
      renderFileList();
    }
  }

  async function downloadSelected() {
    if (state.downloading) return;
    const selectedFiles = state.files.filter((file) => state.selected.has(file.referenceId));
    if (!selectedFiles.length) return;

    state.downloading = true;
    renderFileList();
    let succeeded = 0;
    let originals = 0;
    let pdfs = 0;
    let browserFallbacks = 0;
    let popupFallbacks = 0;
    const failed = [];

    for (let index = 0; index < selectedFiles.length; index += 1) {
      const file = selectedFiles[index];
      showStatus(`正在下载 ${index + 1}/${selectedFiles.length}：${file.name}`);
      try {
        const descriptor = await downloadFile(file);
        succeeded += 1;
        if (descriptor.kind === '原文件') originals += 1;
        else pdfs += 1;
        if (descriptor.fallback) browserFallbacks += 1;
        if (descriptor.popupFallback) popupFallbacks += 1;
      } catch (error) {
        failed.push(`${file.name}（${error.message || '失败'}）`);
      }
    }

    state.downloading = false;
    renderFileList();

    if (browserFallbacks) {
      const failureText = failed.length ? `；失败：${failed.join('、')}` : '';
      const permissionText = popupFallbacks ? '；若地址栏显示拦截，请允许本站弹出窗口后重试' : '';
      showStatus(
        `已处理 ${succeeded}/${selectedFiles.length}：原文件 ${originals} 个，PDF ${pdfs} 个；其中 ${browserFallbacks} 个已交给 Edge 下载${permissionText}${failureText}`,
        failed.length > 0 || popupFallbacks > 0,
      );
    } else if (failed.length) {
      showStatus(`完成 ${succeeded}/${selectedFiles.length}；失败：${failed.join('、')}`, true);
    } else {
      showStatus(`已完成 ${succeeded} 个文件：原文件 ${originals} 个，PDF ${pdfs} 个。`);
    }
  }

  function scheduleCurrentPdfRefresh() {
    window.clearTimeout(refreshTimer);
    refreshTimer = window.setTimeout(renderCurrentPdfButton, REFRESH_DELAY_MS);
  }

  if (document.body) {
    createInterface();
    renderCurrentPdfButton();
    renderFileList();
  } else {
    window.addEventListener('DOMContentLoaded', () => {
      createInterface();
      renderCurrentPdfButton();
      renderFileList();
    }, { once: true });
  }

  const observer = new MutationObserver((mutations) => {
    const root = document.getElementById(ROOT_ID);
    const onlyOurInterfaceChanged = root && mutations.every((mutation) => root.contains(mutation.target));
    if (!onlyOurInterfaceChanged) scheduleCurrentPdfRefresh();
  });

  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['src', 'data-src', 'href'],
  });
})();
