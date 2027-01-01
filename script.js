(async () => {
  const ROOT_FOLDER = 'Study Material';
  const CONCURRENCY = 4;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const token = (() => {
    try { return localStorage.getItem('mysppu_token') || ''; } catch (e) { return ''; }
  })();

  const apiHeaders = {
    Accept: 'application/json, application/pdf, */*'
  };
  if (token) apiHeaders.Authorization = 'Bearer ' + token;

  const sanitizeName = (str, maxLen = 100) => {
    let raw = String(str || 'Untitled');
    let clean = '';
    for (let i = 0; i < raw.length; i++) {
      const code = raw.charCodeAt(i);
      if (code >= 32 && code !== 127) clean += raw[i];
    }
    clean = clean
      .replace(/[<>:"/\\|?*]/g, ' - ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/[. ]+$/g, '');
    if (!clean || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(clean)) {
      clean = '_' + (clean || 'file');
    }
    return clean.slice(0, maxLen).trim().replace(/[. ]+$/g, '') || 'Untitled';
  };

  const mapCategoryFolder = (item) => {
    const raw = String(item.type || item.resource_type || item.category || '').toLowerCase().trim();
    if (/question_paper|pyq|^paper/.test(raw)) return 'Question Papers';
    if (/unit_note|^note|handwritten/.test(raw)) return 'Notes';
    if (/solution|solved/.test(raw)) return 'Solved Papers';
    if (/syllabus/.test(raw)) return 'Syllabus';
    if (/important|imp/.test(raw)) return 'Important Questions';
    if (/lecture|video/.test(raw)) return 'Video Lectures';
    if (/placement|practical/.test(raw)) return 'Placement Prep';
    if (/gate|assignment/.test(raw)) return 'GATE Material';
    if (!raw) return 'Other';
    return sanitizeName(raw.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()), 50);
  };

  const isVideoItem = (item, url = '') => {
    const raw = String(item.type || item.resource_type || '').toLowerCase();
    return /lecture|video/.test(raw) || /(youtube\.com|youtu\.be)/i.test(url);
  };

  const isInvalidAssetUrl = (v, key = '') => {
    if (typeof v !== 'string' || !v.trim()) return true;
    if (/(thumb|thumbnail|image|avatar|icon|cover|logo|banner|og_)/i.test(key)) return true;
    if (/\.(webp|png|jpe?g|svg|gif|css|js|woff2?)(\?|$)/i.test(v)) return true;
    if (/^https?:\/\/(www\.)?mysppu\.in\/(resources\/[a-f0-9-]+|subjects|sppu|calculator|about|terms|privacy)\/?$/i.test(v)) return true;
    if (/^https?:\/\/(www\.)?mysppu\.in\/?$/i.test(v)) return true;
    return false;
  };

  const normalizeUrl = (v) => {
    if (typeof v !== 'string') return null;
    const s = v.trim();
    if (!s) return null;
    if (/^https?:\/\//i.test(s)) return s;
    if (s.startsWith('/api/') || s.startsWith('/uploads/') || s.startsWith('/files/')) {
      return location.origin + s;
    }
    if (/^(pdfs?|notes|papers|resources|files|documents)\//i.test(s)) {
      return 'https://cdn.myspp.in/' + s.replace(/^\/+/, '');
    }
    return null;
  };

  const extractDownloadUrl = (obj, depth = 0, seen = new Set()) => {
    if (!obj || typeof obj !== 'object' || depth > 5 || seen.has(obj)) return null;
    seen.add(obj);
    const priorityKeys = [
      'download_url', 'downloadUrl', 'signed_url', 'signedUrl', 'presigned_url', 'presignedUrl',
      'pdf_url', 'pdfUrl', 'file_url', 'fileUrl', 'document_url', 'documentUrl',
      'attachment_url', 'storage_url', 'r2_url', 'cdn_url', 'file_path', 'r2_key',
      'storage_path', 'video_url', 'videoUrl', 'youtube_url', 'drive_url', 'url', 'link'
    ];
    for (const k of priorityKeys) {
      if (typeof obj[k] === 'string' && !isInvalidAssetUrl(obj[k], k)) {
        const u = normalizeUrl(obj[k]);
        if (u) return u;
      }
    }
    for (const [k, v] of Object.entries(obj)) {
      if (typeof v === 'string' && /^https?:\/\//i.test(v) && !isInvalidAssetUrl(v, k)) {
        if (/\.pdf(\?|$)|cdn\.myspp\.in|r2\.cloudflarestorage|amazonaws\.com|supabase|storage\.googleapis|drive\.google|youtube\.com|youtu\.be|download/i.test(v)) {
          return v;
        }
      }
    }
    for (const [k, v] of Object.entries(obj)) {
      if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Node)) {
        const found = extractDownloadUrl(v, depth + 1, seen);
        if (found) return found;
      }
    }
    return null;
  };

  const detectExtension = (url, contentType = '', disposition = '', bytes = null) => {
    const dispMatch = disposition.match(/filename\*?=(?:UTF-8'')?["']?([^"';\n]+)/i);
    if (dispMatch) {
      try {
        const extMatch = decodeURIComponent(dispMatch[1]).match(/(\.[a-z0-9]{2,5})$/i);
        if (extMatch) return extMatch[1].toLowerCase();
      } catch (e) {}
    }
    const urlPath = (url || '').split('?')[0];
    const urlExt = urlPath.match(/(\.(pdf|docx?|pptx?|xlsx?|zip|txt|rar|7z))$/i);
    if (urlExt) return urlExt[1].toLowerCase();
    if (bytes && bytes.length >= 4) {
      if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) return '.pdf';
      if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
        if (/wordprocessingml/.test(contentType)) return '.docx';
        if (/presentationml/.test(contentType)) return '.pptx';
        if (/spreadsheetml/.test(contentType)) return '.xlsx';
        return '.zip';
      }
    }
    if (/pdf/i.test(contentType)) return '.pdf';
    if (/msword|wordprocessingml/i.test(contentType)) return '.docx';
    if (/powerpoint|presentationml/i.test(contentType)) return '.pptx';
    if (/zip/i.test(contentType)) return '.zip';
    return '.pdf';
  };

  const isHtmlBytes = (bytes, contentType = '') => {
    if (/text\/html/i.test(contentType)) return true;
    if (!bytes || bytes.length < 15) return false;
    const head = new TextDecoder().decode(bytes.slice(0, 64)).trim().toLowerCase();
    return head.startsWith('<!doctype html') || head.startsWith('<html');
  };

  // --- Minimal ZIP Builder (STORE mode) ---
  const crcTable = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    crcTable[i] = c >>> 0;
  }
  const crc32 = (bytes) => {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  };

  const createZipBuilder = () => {
    const encoder = new TextEncoder();
    const parts = [];
    const entries = [];
    let offset = 0;
    const now = new Date();
    const dosTime = ((now.getHours() & 0x1F) << 11) | ((now.getMinutes() & 0x3F) << 5) | ((now.getSeconds() >> 1) & 0x1F);
    const dosDate = (((Math.max(1980, now.getFullYear()) - 1980) & 0x7F) << 9) | (((now.getMonth() + 1) & 0x0F) << 5) | (now.getDate() & 0x1F);

    return {
      addFile(path, uint8) {
        const nameBytes = encoder.encode(path.replace(/^\/+/, ''));
        const crc = crc32(uint8);
        const size = uint8.byteLength;

        const lh = new Uint8Array(30);
        const dv = new DataView(lh.buffer);
        dv.setUint32(0, 0x04034b50, true);
        dv.setUint16(4, 20, true);
        dv.setUint16(6, 0x0800, true);
        dv.setUint16(8, 0, true);
        dv.setUint16(10, dosTime, true);
        dv.setUint16(12, dosDate, true);
        dv.setUint32(14, crc, true);
        dv.setUint32(18, size, true);
        dv.setUint32(22, size, true);
        dv.setUint16(26, nameBytes.length, true);
        dv.setUint16(28, 0, true);

        entries.push({ nameBytes, crc, size, localOffset: offset });
        parts.push(lh, nameBytes, uint8);
        offset += 30 + nameBytes.length + size;
      },
      buildBlob() {
        const cdOffset = offset;
        let cdSize = 0;
        for (const e of entries) {
          const cd = new Uint8Array(46);
          const dv = new DataView(cd.buffer);
          dv.setUint32(0, 0x02014b50, true);
          dv.setUint16(4, 20, true);
          dv.setUint16(6, 20, true);
          dv.setUint16(8, 0x0800, true);
          dv.setUint16(10, 0, true);
          dv.setUint16(12, dosTime, true);
          dv.setUint16(14, dosDate, true);
          dv.setUint32(16, e.crc, true);
          dv.setUint32(20, e.size, true);
          dv.setUint32(24, e.size, true);
          dv.setUint16(28, e.nameBytes.length, true);
          dv.setUint16(30, 0, true);
          dv.setUint16(32, 0, true);
          dv.setUint16(34, 0, true);
          dv.setUint16(36, 0, true);
          dv.setUint32(38, 0, true);
          dv.setUint32(42, e.localOffset, true);
          parts.push(cd, e.nameBytes);
          cdSize += 46 + e.nameBytes.length;
        }
        const eocd = new Uint8Array(22);
        const dv = new DataView(eocd.buffer);
        dv.setUint32(0, 0x06054b50, true);
        dv.setUint16(4, 0, true);
        dv.setUint16(6, 0, true);
        dv.setUint16(8, entries.length, true);
        dv.setUint16(10, entries.length, true);
        dv.setUint32(12, cdSize, true);
        dv.setUint32(16, cdOffset, true);
        dv.setUint16(20, 0, true);
        parts.push(eocd);
        return new Blob(parts, { type: 'application/zip' });
      }
    };
  };

  // --- Barebones UI (no title, plain elements) ---
  const oldPanel = document.getElementById('ms-simple-box');
  if (oldPanel) oldPanel.remove();

  const box = document.createElement('div');
  box.id = 'ms-simple-box';
  box.style.cssText = 'position:fixed;bottom:10px;right:10px;z-index:999999;width:300px;background:#fff;color:#000;border:1px solid #000;padding:8px;font:12px monospace;';

  const topRow = document.createElement('div');
  topRow.style.cssText = 'display:flex;gap:4px;margin-bottom:6px;';

  const btnAll = document.createElement('button');
  btnAll.type = 'button';
  btnAll.textContent = 'All';
  btnAll.style.cssText = 'border:1px solid #000;background:#eee;color:#000;padding:2px 6px;cursor:pointer;';

  const btnNone = document.createElement('button');
  btnNone.type = 'button';
  btnNone.textContent = 'None';
  btnNone.style.cssText = 'border:1px solid #000;background:#eee;color:#000;padding:2px 6px;cursor:pointer;';

  const btnClose = document.createElement('button');
  btnClose.type = 'button';
  btnClose.textContent = 'X';
  btnClose.style.cssText = 'margin-left:auto;border:1px solid #000;background:#eee;color:#000;padding:2px 6px;cursor:pointer;';

  topRow.append(btnAll, btnNone, btnClose);

  const subBox = document.createElement('div');
  subBox.style.cssText = 'max-height:170px;overflow-y:auto;border:1px solid #ccc;padding:4px;margin-bottom:6px;';

  const typeBox = document.createElement('div');
  typeBox.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;border:1px solid #ccc;padding:4px;margin-bottom:6px;';

  const actionRow = document.createElement('div');
  actionRow.style.cssText = 'display:flex;gap:4px;margin-bottom:6px;';

  const btnFolder = document.createElement('button');
  btnFolder.type = 'button';
  btnFolder.textContent = 'Folder';
  btnFolder.disabled = true;
  btnFolder.style.cssText = 'flex:1;border:1px solid #000;background:#ddd;color:#000;padding:4px;cursor:pointer;';

  const btnZip = document.createElement('button');
  btnZip.type = 'button';
  btnZip.textContent = 'ZIP';
  btnZip.disabled = true;
  btnZip.style.cssText = 'flex:1;border:1px solid #000;background:#ddd;color:#000;padding:4px;cursor:pointer;';

  const btnStop = document.createElement('button');
  btnStop.type = 'button';
  btnStop.textContent = 'Stop';
  btnStop.style.cssText = 'display:none;border:1px solid #000;background:#fdd;color:#000;padding:4px 8px;cursor:pointer;';

  actionRow.append(btnFolder, btnZip, btnStop);

  const statusLine = document.createElement('div');
  statusLine.textContent = 'Loading list...';
  statusLine.style.cssText = 'font-size:11px;word-break:break-word;';

  box.append(topRow, subBox, typeBox, actionRow, statusLine);
  document.body.appendChild(box);

  let cancelled = false;
  let busy = false;

  btnClose.onclick = () => { cancelled = true; box.remove(); };
  btnStop.onclick = () => { cancelled = true; statusLine.textContent = 'Stopping...'; };

  // --- 1. Subject Map ---
  const params = new URLSearchParams(location.search);
  const yearId = params.get('year') || '';
  const branchId = params.get('branch') || '';
  const subjectId = params.get('subject') || '';
  const typeParam = params.get('type') || '';
  const catParam = params.get('category') || '';
  const searchParam = params.get('search') || params.get('q') || '';
  const sortParam = params.get('sort') || 'recent';
  const courseParam = (params.get('course') || localStorage.getItem('mysppu_course') || 'engineering').toLowerCase();
  const programParam = courseParam !== 'engineering' ? courseParam : '';

  const subjectMap = new Map();
  document.querySelectorAll('select[aria-label="Subject"] option').forEach((opt) => {
    if (opt.value && opt.textContent.trim()) subjectMap.set(opt.value, opt.textContent.trim());
  });

  try {
    const sp = new URLSearchParams({ limit: '200', fields: 'min' });
    if (yearId) sp.set('yearId', yearId);
    if (branchId) sp.set('branchId', branchId);
    if (programParam) sp.set('program', programParam);
    const subRes = await fetch('/api/subjects?' + sp.toString(), { headers: apiHeaders, credentials: 'include' });
    if (subRes.ok) {
      const subJson = await subRes.json();
      const arr = Array.isArray(subJson) ? subJson : (subJson.data || subJson.subjects || []);
      for (const s of arr) {
        if (s && s.id && (s.name || s.title)) subjectMap.set(s.id, s.name || s.title);
      }
    }
  } catch (e) {}

  // --- 2. Fetch All Free Pages ---
  const rawItems = [];
  const seenIds = new Set();
  let page = 1;
  let totalExpected = null;
  let totalPages = null;

  while (!cancelled && page <= 100) {
    const qp = new URLSearchParams({
      page: String(page),
      limit: '100',
      tier: 'free',
      sort: sortParam
    });
    if (yearId) qp.set('yearId', yearId);
    if (branchId) qp.set('branchId', branchId);
    if (subjectId) qp.set('subjectId', subjectId);
    if (typeParam) qp.set('type', typeParam);
    if (catParam) qp.set('category', catParam);
    if (searchParam) qp.set('search', searchParam);
    if (programParam) qp.set('program', programParam);

    statusLine.textContent = 'Scanning page ' + page + '... (' + rawItems.length + ')';
    const res = await fetch('/api/resources?' + qp.toString(), { headers: apiHeaders, credentials: 'include' });
    if (!res.ok) {
      statusLine.textContent = 'API error: HTTP ' + res.status;
      return;
    }

    const json = await res.json();
    const batch = Array.isArray(json) ? json : (json.data || json.resources || json.items || []);
    const pag = json.pagination || json.meta || json;
    if (typeof pag.total === 'number') totalExpected = pag.total;
    if (typeof pag.totalPages === 'number') totalPages = pag.totalPages;
    if (typeof pag.total_pages === 'number') totalPages = pag.total_pages;

    let newCount = 0;
    for (const item of batch) {
      const id = item && (item.id || item._id);
      if (!id || seenIds.has(id)) continue;
      seenIds.add(id);
      newCount++;
      if (item.tier === 'premium' || item.is_premium === true || item.isPremium === true || Number(item.price) > 0) {
        continue;
      }
      rawItems.push(item);
    }

    if (batch.length === 0 || newCount === 0) break;
    if (totalPages && page >= totalPages) break;
    if (totalExpected && rawItems.length >= totalExpected) break;
    page++;
  }

  if (!rawItems.length) {
    statusLine.textContent = 'No free items found.';
    return;
  }

  const getSubjectName = (item) => {
    const direct =
      (item.subject && (item.subject.name || item.subject.title)) ||
      item.subject_name ||
      item.subjectName ||
      (item.subjects && item.subjects.name) ||
      (typeof item.subject === 'string' ? item.subject : '');
    const mapped = subjectMap.get(item.subject_id || item.subjectId || (item.subject && item.subject.id));
    return sanitizeName(direct || mapped || 'General', 70);
  };

  const allItems = rawItems.map((raw) => ({
    raw,
    id: raw.id || raw._id,
    subject: getSubjectName(raw),
    category: mapCategoryFolder(raw),
    title: raw.title || raw.name || raw.id || 'Untitled'
  }));

  const uniqueSubjects = Array.from(new Set(allItems.map((i) => i.subject))).sort((a, b) => a.localeCompare(b));
  const uniqueCategories = Array.from(new Set(allItems.map((i) => i.category))).sort((a, b) => a.localeCompare(b));

  const selectedSubjects = new Set(uniqueSubjects.length === 1 ? uniqueSubjects : []);
  const selectedCategories = new Set(uniqueCategories);
  const canFolder = typeof window.showDirectoryPicker === 'function';

  const getTargets = () => allItems.filter((it) => selectedSubjects.has(it.subject) && selectedCategories.has(it.category));

  const subChecks = new Map();
  const subLabels = new Map();
  const catChecks = new Map();

  const refreshUI = () => {
    for (const sub of uniqueSubjects) {
      const cnt = allItems.filter((it) => it.subject === sub && selectedCategories.has(it.category)).length;
      const span = subLabels.get(sub);
      if (span) span.textContent = sub + ' (' + cnt + ')';
      const cb = subChecks.get(sub);
      if (cb) cb.checked = selectedSubjects.has(sub);
    }
    const count = getTargets().length;
    if (!busy) {
      btnFolder.disabled = !canFolder || count === 0;
      btnZip.disabled = count === 0;
      btnFolder.textContent = canFolder ? ('Folder (' + count + ')') : 'Folder (N/A)';
      btnZip.textContent = 'ZIP (' + count + ')';
      statusLine.textContent = count > 0
        ? (count + ' files selected.')
        : ('Pick subjects (' + allItems.length + ' total).');
    }
  };

  for (const sub of uniqueSubjects) {
    const row = document.createElement('label');
    row.style.cssText = 'display:flex;align-items:center;gap:5px;padding:2px 0;cursor:pointer;';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = selectedSubjects.has(sub);
    cb.onchange = () => {
      if (busy) return;
      if (cb.checked) selectedSubjects.add(sub);
      else selectedSubjects.delete(sub);
      refreshUI();
    };
    const span = document.createElement('span');
    span.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
    span.title = sub;
    row.append(cb, span);
    subBox.appendChild(row);
    subChecks.set(sub, cb);
    subLabels.set(sub, span);
  }

  for (const cat of uniqueCategories) {
    const lbl = document.createElement('label');
    lbl.style.cssText = 'display:inline-flex;align-items:center;gap:3px;cursor:pointer;font-size:11px;';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = true;
    cb.onchange = () => {
      if (busy) return;
      if (cb.checked) selectedCategories.add(cat);
      else selectedCategories.delete(cat);
      refreshUI();
    };
    lbl.append(cb, document.createTextNode(cat));
    typeBox.appendChild(lbl);
    catChecks.set(cat, cb);
  }

  btnAll.onclick = () => {
    if (busy) return;
    uniqueSubjects.forEach((s) => selectedSubjects.add(s));
    refreshUI();
  };
  btnNone.onclick = () => {
    if (busy) return;
    selectedSubjects.clear();
    refreshUI();
  };

  refreshUI();

  const setLocked = (locked) => {
    busy = locked;
    btnAll.disabled = locked;
    btnNone.disabled = locked;
    btnFolder.disabled = locked;
    btnZip.disabled = locked;
    subChecks.forEach((cb) => { cb.disabled = locked; });
    catChecks.forEach((cb) => { cb.disabled = locked; });
    btnStop.style.display = locked ? 'inline-block' : 'none';
  };

  // --- 3. Auto-discover download endpoint ---
  let discoveredPaths = [];
  let chunksScanned = false;
  const discoverEndpoints = async () => {
    if (chunksScanned) return;
    chunksScanned = true;
    const found = new Set();
    try {
      const scripts = Array.from(document.querySelectorAll('script[src*="/_next/static/chunks/"]'))
        .map((s) => s.src)
        .filter((src) => new URL(src, location.href).origin === location.origin);
      const priority = scripts.filter((s) => /resources|page-|download/i.test(s));
      const scanList = Array.from(new Set(priority.concat(scripts))).slice(0, 20);
      for (const src of scanList) {
        try {
          const txt = await (await fetch(src)).text();
          const re = /\/resources\/[^;\n]{0,40}\/(download|file|pdf|signed-url|presign|url|view|access)/gi;
          let m;
          while ((m = re.exec(txt)) !== null) found.add(m[1].toLowerCase());
        } catch (e) {}
      }
    } catch (e) {}
    discoveredPaths = Array.from(found);
  };

  let workingResolver = null;

  const fetchBinaryFromUrl = async (url, attempt = 0) => {
    const sameOrigin = new URL(url, location.href).origin === location.origin;
    const opts = sameOrigin
      ? { method: 'GET', headers: apiHeaders, credentials: 'include' }
      : { method: 'GET', credentials: 'omit', referrerPolicy: 'no-referrer' };

    const res = await fetch(url, opts);
    if ((res.status === 429 || res.status >= 500) && attempt < 2) {
      await sleep(1200 * (attempt + 1));
      return fetchBinaryFromUrl(url, attempt + 1);
    }
    if (!res.ok) throw new Error('HTTP ' + res.status);

    const ct = res.headers.get('content-type') || '';
    const disp = res.headers.get('content-disposition') || '';
    if (ct.includes('application/json')) {
      const data = await res.json();
      const nestedUrl = extractDownloadUrl(data);
      if (nestedUrl && nestedUrl !== url) return fetchBinaryFromUrl(nestedUrl, 0);
      throw new Error('JSON had no file URL');
    }

    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength < 100 || isHtmlBytes(bytes, ct)) {
      throw new Error('Got HTML/empty instead of file');
    }
    return { bytes, ext: detectExtension(res.url || url, ct, disp, bytes) };
  };

  const buildResolvers = () => {
    const subpaths = Array.from(new Set(discoveredPaths.concat(['download', 'file', 'pdf', 'signed-url', 'url'])));
    const list = [
      async (item) => {
        const u = extractDownloadUrl(item);
        return u ? { url: u } : null;
      },
      async (item) => {
        const res = await fetch('/api/resources/' + item.id, { headers: apiHeaders, credentials: 'include' });
        if (!res.ok) return null;
        const u = extractDownloadUrl(await res.json());
        return u ? { url: u } : null;
      }
    ];
    for (const sp of subpaths) {
      for (const method of ['GET', 'POST']) {
        list.push(async (item) => {
          const res = await fetch('/api/resources/' + item.id + '/' + sp, {
            method,
            headers: apiHeaders,
            credentials: 'include'
          });
          if (!res.ok) return null;
          const ct = res.headers.get('content-type') || '';
          const disp = res.headers.get('content-disposition') || '';
          if (ct.includes('application/json')) {
            const u = extractDownloadUrl(await res.json());
            return u ? { url: u } : null;
          }
          const bytes = new Uint8Array(await res.arrayBuffer());
          if (bytes.byteLength >= 100 && !isHtmlBytes(bytes, ct)) {
            return { bytes, ext: detectExtension(res.url, ct, disp, bytes) };
          }
          return null;
        });
      }
    }
    return list;
  };

  const resolveAndFetch = async (rawItem) => {
    const directUrl = extractDownloadUrl(rawItem) || '';
    if (isVideoItem(rawItem, directUrl)) {
      let videoUrl = directUrl;
      if (!videoUrl) {
        try {
          const res = await fetch('/api/resources/' + rawItem.id, { headers: apiHeaders, credentials: 'include' });
          if (res.ok) videoUrl = extractDownloadUrl(await res.json()) || '';
        } catch (e) {}
      }
      return { isVideo: true, url: videoUrl || (location.origin + '/resources/' + rawItem.id) };
    }

    if (workingResolver) {
      try {
        const r = await workingResolver(rawItem);
        if (r && r.bytes) return r;
        if (r && r.url) return await fetchBinaryFromUrl(r.url);
      } catch (e) {}
    }

    const candidates = buildResolvers();
    for (const fn of candidates) {
      try {
        const r = await fn(rawItem);
        if (!r) continue;
        if (r.bytes) {
          workingResolver = fn;
          return r;
        }
        if (r.url) {
          const fileData = await fetchBinaryFromUrl(r.url);
          workingResolver = fn;
          return fileData;
        }
      } catch (e) {}
    }
    throw new Error('Could not fetch file (login/CORS issue)');
  };

  // --- 4. Runner ---
  const run = async (mode, rootDir) => {
    const targets = getTargets();
    if (!targets.length) return;

    cancelled = false;
    setLocked(true);
    statusLine.textContent = 'Starting...';

    const zip = mode === 'zip' ? createZipBuilder() : null;
    const dirCache = new Map();
    const usedPaths = new Set();
    const videosBySubject = new Map();
    const prefetched = new Map();
    const failed = [];
    let done = 0;
    let saved = 0;

    try {
      await discoverEndpoints();

      const getDir = async (segments) => {
        const key = segments.join('/');
        if (dirCache.has(key)) return dirCache.get(key);
        let curr = rootDir;
        for (const seg of segments) {
          curr = await curr.getDirectoryHandle(seg, { create: true });
        }
        dirCache.set(key, curr);
        return curr;
      };

      const writeFile = async (segments, filename, uint8) => {
        if (mode === 'folder') {
          const dir = await getDir(segments);
          const fh = await dir.getFileHandle(filename, { create: true });
          const w = await fh.createWritable();
          await w.write(uint8);
          await w.close();
        } else {
          zip.addFile(segments.concat([filename]).join('/'), uint8);
        }
      };

      const uniqueName = (segments, base, ext) => {
        const clean = sanitizeName(base.replace(/\.(pdf|docx?|pptx?|zip)$/i, ''), 95);
        const key = segments.join('/').toLowerCase();
        let name = clean + ext;
        let n = 2;
        while (usedPaths.has(key + '/' + name.toLowerCase())) {
          name = clean + ' (' + (n++) + ')' + ext;
        }
        usedPaths.add(key + '/' + name.toLowerCase());
        return name;
      };

      const firstNonVideo = targets.find((it) => !isVideoItem(it.raw));
      if (firstNonVideo && !workingResolver) {
        statusLine.textContent = 'Finding download route...';
        try {
          prefetched.set(firstNonVideo.id, await resolveAndFetch(firstNonVideo.raw));
        } catch (e) {}
      }

      let idx = 0;
      const worker = async () => {
        while (!cancelled) {
          const i = idx++;
          if (i >= targets.length) break;
          const item = targets[i];
          const segments = [ROOT_FOLDER, item.subject, item.category];
          try {
            const res = prefetched.has(item.id)
              ? prefetched.get(item.id)
              : await resolveAndFetch(item.raw);
            prefetched.delete(item.id);

            if (res.isVideo) {
              if (!videosBySubject.has(item.subject)) videosBySubject.set(item.subject, []);
              videosBySubject.get(item.subject).push(item.title + ' -> ' + res.url);
            } else {
              const fname = uniqueName(segments, item.title, res.ext);
              await writeFile(segments, fname, res.bytes);
              saved++;
            }
          } catch (err) {
            failed.push('[' + item.subject + ' / ' + item.category + '] ' + item.title + ' -> ' + location.origin + '/resources/' + item.id + ' (' + (err && err.message ? err.message : err) + ')');
          } finally {
            done++;
            statusLine.textContent = done + '/' + targets.length + ' done (' + saved + ' saved, ' + failed.length + ' failed)';
          }
        }
      };

      await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

      const enc = new TextEncoder();
      for (const [sub, lines] of videosBySubject.entries()) {
        await writeFile([ROOT_FOLDER, sub, 'Video Lectures'], 'video_links.txt', enc.encode(lines.join('\n')));
      }
      if (failed.length) {
        await writeFile([ROOT_FOLDER], 'failed_links.txt', enc.encode(failed.join('\n')));
      }

      if (mode === 'zip' && (saved > 0 || videosBySubject.size > 0 || failed.length > 0)) {
        statusLine.textContent = 'Building ZIP...';
        const chosen = Array.from(selectedSubjects);
        const zipName = chosen.length === 1
          ? (ROOT_FOLDER + ' - ' + chosen[0] + '.zip')
          : (ROOT_FOLDER + ' (' + chosen.length + ' Subjects).zip');
        const url = URL.createObjectURL(zip.buildBlob());
        const a = document.createElement('a');
        a.href = url;
        a.download = zipName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      }

      statusLine.textContent = cancelled
        ? ('Stopped: ' + saved + ' saved.')
        : ('Done: ' + saved + ' saved, ' + failed.length + ' failed.');
    } catch (err) {
      statusLine.textContent = 'Error: ' + (err && err.message ? err.message : err);
    } finally {
      setLocked(false);
      const count = getTargets().length;
      btnFolder.disabled = !canFolder || count === 0;
      btnZip.disabled = count === 0;
    }
  };

  btnFolder.onclick = async () => {
    try {
      const dir = await window.showDirectoryPicker({ mode: 'readwrite' });
      await run('folder', dir);
    } catch (e) {
      if (e && e.name !== 'AbortError') statusLine.textContent = 'Folder error: ' + e.message;
    }
  };

  btnZip.onclick = () => run('zip', null);
})();
