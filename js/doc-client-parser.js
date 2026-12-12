/**
 * Parser Dokumen Soal Client-Side (Browser) — Bebas batas upload server (anti-413).
 * Mengekstrak teks dan gambar tertanam langsung di browser untuk:
 * - Microsoft Word (.docx): ZIP Central Directory + DecompressionStream('deflate-raw') + XML DOMParser
 * - HTML (.html / .htm), Teks (.txt / .md), CSV (.csv), dan JSON (.json)
 */
window.DocClientParser = (function () {
  const MIME_BY_EXT = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.bmp': 'image/bmp',
    '.svg': 'image/svg+xml'
  };

  const OPT_INDEX = { A: 0, B: 1, C: 2, D: 3, E: 4 };

  function getExt(name) {
    const idx = String(name || '').lastIndexOf('.');
    return idx >= 0 ? String(name).slice(idx).toLowerCase() : '';
  }

  function bytesToBase64(bytes) {
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function compressImageDataUrl(dataUrl, maxWidth = 760) {
    return new Promise(resolve => {
      if (!dataUrl || !dataUrl.startsWith('data:image/') || dataUrl.startsWith('data:image/svg')) {
        resolve(dataUrl);
        return;
      }
      if (dataUrl.length < 95000) {
        resolve(dataUrl);
        return;
      }
      const img = new Image();
      img.onload = () => {
        try {
          let w = img.naturalWidth || img.width;
          let h = img.naturalHeight || img.height;
          if (!w || !h) {
            resolve(dataUrl);
            return;
          }
          if (w > maxWidth) {
            h = Math.round((h * maxWidth) / w);
            w = maxWidth;
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', 0.75));
        } catch (e) {
          resolve(dataUrl);
        }
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    });
  }

  async function inflateRaw(compressedBytes) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('Browser tidak mendukung DecompressionStream untuk membaca DOCX secara lokal.');
    }
    const ds = new DecompressionStream('deflate-raw');
    const stream = new Blob([compressedBytes]).stream().pipeThrough(ds);
    const buf = await new Response(stream).arrayBuffer();
    return new Uint8Array(buf);
  }

  async function readZipEntries(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    const view = new DataView(arrayBuffer);

    // Cari End of Central Directory (0x06054b50) dari belakang
    const minOff = Math.max(0, bytes.length - 65557);
    let eocdOff = -1;
    for (let i = bytes.length - 22; i >= minOff; i--) {
      if (view.getUint32(i, true) === 0x06054b50) {
        eocdOff = i;
        break;
      }
    }
    if (eocdOff < 0) {
      throw new Error('File DOCX bukan arsip ZIP yang valid. Pastikan file berformat .docx (bukan .doc lama).');
    }

    const totalEntries = view.getUint16(eocdOff + 10, true);
    const cdOffset = view.getUint32(eocdOff + 16, true);
    const decoder = new TextDecoder('utf-8');
    const entries = {};

    let ptr = cdOffset;
    for (let idx = 0; idx < totalEntries && ptr + 46 <= bytes.length; idx++) {
      const sig = view.getUint32(ptr, true);
      if (sig !== 0x02014b50) break;
      const method = view.getUint16(ptr + 10, true);
      const compSize = view.getUint32(ptr + 20, true);
      const nameLen = view.getUint16(ptr + 28, true);
      const extraLen = view.getUint16(ptr + 30, true);
      const commentLen = view.getUint16(ptr + 32, true);
      const localHeaderOff = view.getUint32(ptr + 42, true);
      const fileName = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
      ptr += 46 + nameLen + extraLen + commentLen;

      entries[fileName] = {
        fileName,
        method,
        compSize,
        localHeaderOff
      };
    }

    async function getBytes(name) {
      const entry = entries[name];
      if (!entry) return null;
      const off = entry.localHeaderOff;
      if (view.getUint32(off, true) !== 0x04034b50) {
        throw new Error('Header file ZIP rusak pada ' + name);
      }
      const lfNameLen = view.getUint16(off + 26, true);
      const lfExtraLen = view.getUint16(off + 28, true);
      const dataStart = off + 30 + lfNameLen + lfExtraLen;
      const rawSlice = bytes.subarray(dataStart, dataStart + entry.compSize);
      if (entry.method === 0) {
        return rawSlice;
      }
      if (entry.method === 8) {
        return await inflateRaw(rawSlice);
      }
      throw new Error(`Metode kompresi ZIP (${entry.method}) pada ${name} tidak didukung.`);
    }

    async function getText(name) {
      const b = await getBytes(name);
      return b ? decoder.decode(b) : null;
    }

    return { entries, getBytes, getText };
  }

  function splitInlineOptions(line) {
    const trimmed = String(line || '').trim();
    const parts = trimmed.split(/(?=\s+(?:[A-Ea-e][.)]|\([A-Ea-e]\))\s+)/);
    if (parts.length <= 1) return [trimmed];
    if (!/^(?:\*?\s*)?(?:[A-Ea-e][.)]|\([A-Ea-e]\))\s+/.test(parts[0].trim())) {
      return [trimmed];
    }
    return parts.map(p => p.trim()).filter(Boolean);
  }

  function parseBlocksToQuestions(blocks) {
    const questions = [];
    const warnings = [];
    let pendingImages = [];
    const bottomKeys = {};
    let inKeySection = false;
    let cur = null;

    function flushCurrent() {
      if (!cur) return;
      if (cur.q && cur.options.length >= 2) {
        questions.push(cur);
      }
      cur = null;
    }

    for (const blk of blocks) {
      if (blk.type === 'image') {
        if (!blk.dataUrl) continue;
        if (cur) {
          if (cur.images.length < 4) cur.images.push(blk.dataUrl);
        } else {
          if (pendingImages.length < 4) pendingImages.push(blk.dataUrl);
        }
        continue;
      }

      const rawText = String(blk.text || '').trim();
      if (!rawText) continue;

      const mdImg = rawText.match(/^!\[[^\]]*\]\((data:image\/[^)]+)\)$/);
      if (mdImg) {
        const target = cur ? cur.images : pendingImages;
        if (target.length < 4) target.push(mdImg[1]);
        continue;
      }

      if (/^(?:kunci\s+jawaban|daftar\s+kunci|jawaban\s+benar)\s*[:\-]?\s*$/i.test(rawText)) {
        flushCurrent();
        inKeySection = true;
        continue;
      }

      if (inKeySection) {
        const re = /(\d+)\s*[.):\-]\s*([A-Ea-e])\b/g;
        let m;
        while ((m = re.exec(rawText)) !== null) {
          bottomKeys[Number(m[1])] = OPT_INDEX[m[2].toUpperCase()];
        }
        continue;
      }

      for (const line of splitInlineOptions(rawText)) {
        const keyMatch = line.match(/^(?:kunci(?:\s+jawaban)?|jawaban|kj)\s*[:=\-]\s*([A-Ea-e])\b/i);
        if (keyMatch && cur) {
          cur.answer = OPT_INDEX[keyMatch[1].toUpperCase()];
          continue;
        }

        const qMatch = line.match(/^(?:(?:no|soal)\.?\s*)?(\d+)\s*[.):\-]\s+(.+)$/i);
        if (qMatch && !/^[A-Ea-e][.)]\s+/.test(line)) {
          const qBody = qMatch[2].trim();
          if (qBody.length === 1 && OPT_INDEX[qBody.toUpperCase()] !== undefined && !cur && questions.length > 0) {
            bottomKeys[Number(qMatch[1])] = OPT_INDEX[qBody.toUpperCase()];
            continue;
          }
          flushCurrent();
          cur = {
            num: Number(qMatch[1]),
            q: qBody,
            options: [],
            answer: -1,
            images: pendingImages.slice()
          };
          pendingImages = [];
          continue;
        }

        const optMatch = line.match(/^(\*?)\s*(?:([A-Ea-e])[.)]|\(([A-Ea-e])\))\s+(.+)$/);
        if (optMatch && cur) {
          const starPrefix = Boolean(optMatch[1]);
          let optText = optMatch[4].trim();
          let isMarked = starPrefix;
          if (/(?:\s*\*|\s*\(benar\)|\s*\[benar\])$/i.test(optText)) {
            isMarked = true;
            optText = optText.replace(/(?:\s*\*|\s*\(benar\)|\s*\[benar\])$/i, '').trim();
          }
          const idxPos = cur.options.length;
          cur.options.push(optText);
          if (isMarked) cur.answer = idxPos;
          continue;
        }

        if (cur && cur.options.length === 0) {
          cur.q = (cur.q + '\n' + line).trim();
        } else if (cur && cur.options.length > 0) {
          cur.options[cur.options.length - 1] = (cur.options[cur.options.length - 1] + ' ' + line).trim();
        }
      }
    }

    flushCurrent();

    const missingKeyNums = [];
    questions.forEach((qObj, idx) => {
      const qNum = qObj.num || idx + 1;
      delete qObj.num;
      if (qObj.answer < 0 && bottomKeys[qNum] !== undefined) {
        qObj.answer = bottomKeys[qNum];
      }
      if (qObj.answer < 0 || qObj.answer >= qObj.options.length) {
        qObj.answer = 0;
        missingKeyNums.push(idx + 1);
      }
      if (qObj.options.length > 5) {
        qObj.options = qObj.options.slice(0, 5);
      }
    });

    if (missingKeyNums.length > 0) {
      const sample = missingKeyNums.slice(0, 10).join(', ');
      const suffix = missingKeyNums.length > 10 ? '...' : '';
      warnings.push(
        `Soal nomor ${sample}${suffix} belum memiliki keterangan Kunci Jawaban di file sehingga disetel default ke Pilihan A. Silakan periksa/ubah kunci jawabannya.`
      );
    }

    return { questions, warnings };
  }

  async function parseDocxArrayBuffer(arrayBuffer) {
    const zip = await readZipEntries(arrayBuffer);
    const docXml = await zip.getText('word/document.xml');
    if (!docXml) {
      throw new Error('File DOCX tidak valid (word/document.xml tidak ditemukan).');
    }

    const relsMap = {};
    const relsXml = await zip.getText('word/_rels/document.xml.rels');
    const parser = new DOMParser();
    if (relsXml) {
      const relDoc = parser.parseFromString(relsXml, 'application/xml');
      const relNodes = relDoc.getElementsByTagName('*');
      for (let i = 0; i < relNodes.length; i++) {
        const node = relNodes[i];
        if (node.localName === 'Relationship') {
          const rid = node.getAttribute('Id');
          const target = node.getAttribute('Target') || '';
          if (rid && target) {
            let norm = target.replace(/^\/+/, '');
            if (!norm.startsWith('word/')) norm = 'word/' + norm;
            relsMap[rid] = norm;
          }
        }
      }
    }

    const mediaCache = {};
    let unsupportedImgCount = 0;

    async function getImageDataUrl(rid) {
      if (!rid || !relsMap[rid]) return null;
      if (mediaCache[rid] !== undefined) return mediaCache[rid];
      const mediaPath = relsMap[rid];
      const ext = getExt(mediaPath);
      const mime = MIME_BY_EXT[ext];
      if (!mime) {
        unsupportedImgCount += 1;
        mediaCache[rid] = null;
        return null;
      }
      const rawBytes = await zip.getBytes(mediaPath);
      if (!rawBytes) {
        mediaCache[rid] = null;
        return null;
      }
      const rawUrl = `data:${mime};base64,${bytesToBase64(rawBytes)}`;
      const compressed = await compressImageDataUrl(rawUrl);
      mediaCache[rid] = compressed;
      return compressed;
    }

    const doc = parser.parseFromString(docXml, 'application/xml');
    const blocks = [];

    async function walkParagraph(pEl) {
      let textChunks = [];
      const foundRids = [];

      function scanNode(node) {
        if (!node || node.nodeType !== 1) return;
        const ln = node.localName;
        if (ln === 't') {
          if (node.textContent) textChunks.push(node.textContent);
        } else if (ln === 'tab') {
          textChunks.push(' ');
        } else if (ln === 'br') {
          const joined = textChunks.join('').trim();
          if (joined) {
            blocks.push({ type: 'text', text: joined });
            textChunks = [];
          }
        } else if (ln === 'blip') {
          for (let a = 0; a < node.attributes.length; a++) {
            const attr = node.attributes[a];
            if (attr.name.endsWith('embed') || attr.name.endsWith('link')) {
              if (!foundRids.includes(attr.value)) foundRids.push(attr.value);
            }
          }
        } else if (ln === 'imagedata') {
          for (let a = 0; a < node.attributes.length; a++) {
            const attr = node.attributes[a];
            if (attr.name.endsWith('id')) {
              if (!foundRids.includes(attr.value)) foundRids.push(attr.value);
            }
          }
        }
        for (let c = 0; c < node.childNodes.length; c++) {
          scanNode(node.childNodes[c]);
        }
      }

      scanNode(pEl);
      const finalTxt = textChunks.join('').trim();
      if (finalTxt) blocks.push({ type: 'text', text: finalTxt });

      for (const rid of foundRids) {
        const url = await getImageDataUrl(rid);
        if (url) blocks.push({ type: 'image', dataUrl: url });
      }
    }

    async function walkContainer(node) {
      for (let i = 0; i < node.childNodes.length; i++) {
        const child = node.childNodes[i];
        if (child.nodeType !== 1) continue;
        const ln = child.localName;
        if (ln === 'p') {
          await walkParagraph(child);
        } else if (ln === 'tbl') {
          for (let r = 0; r < child.childNodes.length; r++) {
            const tr = child.childNodes[r];
            if (tr.nodeType === 1 && tr.localName === 'tr') {
              for (let c = 0; c < tr.childNodes.length; c++) {
                const tc = tr.childNodes[c];
                if (tc.nodeType === 1 && tc.localName === 'tc') {
                  await walkContainer(tc);
                }
              }
            }
          }
        } else if (ln === 'body' || ln === 'sdt' || ln === 'sdtContent') {
          await walkContainer(child);
        }
      }
    }

    await walkContainer(doc.documentElement);

    const warnings = [];
    if (unsupportedImgCount > 0) {
      warnings.push(
        `Ada ${unsupportedImgCount} gambar berformat lama (WMF/EMF) di dokumen Word yang tidak didukung browser. Gunakan gambar PNG/JPG agar tampil.`
      );
    }
    const parsed = parseBlocksToQuestions(blocks);
    return {
      questions: parsed.questions,
      warnings: warnings.concat(parsed.warnings)
    };
  }

  async function parseHtmlText(htmlText) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(htmlText, 'text/html');
    const blocks = [];

    function walk(node) {
      if (!node) return;
      if (node.nodeType === 3) {
        const t = node.textContent;
        if (t && t.trim()) {
          t.split(/\r?\n/).forEach(ln => {
            if (ln.trim()) blocks.push({ type: 'text', text: ln.trim() });
          });
        }
        return;
      }
      if (node.nodeType !== 1) return;
      const tag = node.tagName.toLowerCase();
      if (tag === 'script' || tag === 'style') return;
      if (tag === 'img') {
        const src = (node.getAttribute('src') || '').trim();
        if (src.startsWith('data:image/')) {
          blocks.push({ type: 'image', dataUrl: src });
        }
        return;
      }
      for (let i = 0; i < node.childNodes.length; i++) {
        walk(node.childNodes[i]);
      }
    }

    walk(doc.body || doc.documentElement);
    const parsed = parseBlocksToQuestions(blocks);
    for (const qObj of parsed.questions) {
      const comp = [];
      for (const u of qObj.images) comp.push(await compressImageDataUrl(u));
      qObj.images = comp;
    }
    return parsed;
  }

  function parseCsvText(text) {
    const lines = text.split(/\r?\n/).filter(l => l.trim());
    if (lines.length === 0) return { questions: [], warnings: ['File CSV kosong.'] };

    function splitCsvRow(row) {
      const res = [];
      let cur = '';
      let inQuotes = false;
      for (let i = 0; i < row.length; i++) {
        const ch = row[i];
        if (ch === '"') {
          if (inQuotes && row[i + 1] === '"') {
            cur += '"';
            i++;
          } else {
            inQuotes = !inQuotes;
          }
        } else if (ch === ',' && !inQuotes) {
          res.push(cur);
          cur = '';
        } else {
          cur += ch;
        }
      }
      res.push(cur);
      return res;
    }

    const rows = lines.map(splitCsvRow);
    let startIdx = 0;
    const h0 = rows[0].join(' ').toLowerCase();
    if (h0.includes('soal') || h0.includes('pertanyaan') || h0.includes('kunci')) startIdx = 1;

    const questions = [];
    for (let i = startIdx; i < rows.length; i++) {
      const r = rows[i];
      if (r.length < 5) continue;
      const q = (r[0] || '').trim();
      const options = r.slice(1, 5).map(c => c.trim()).filter(Boolean);
      if (!q || options.length < 2) continue;
      const rawAns = (r[5] || 'A').trim().toUpperCase();
      let answer = 0;
      if (OPT_INDEX[rawAns] !== undefined) answer = OPT_INDEX[rawAns];
      else if (/^\d+$/.test(rawAns)) answer = Math.max(0, Math.min(options.length - 1, Number(rawAns)));
      const images = [];
      if (r[6] && r[6].trim().startsWith('data:image/')) images.push(r[6].trim());
      questions.push({ q, options, answer, images });
    }
    return { questions, warnings: [] };
  }

  async function parseFile(file) {
    const ext = getExt(file.name);
    if (ext === '.docx') {
      const buf = await file.arrayBuffer();
      return await parseDocxArrayBuffer(buf);
    }
    if (ext === '.html' || ext === '.htm') {
      const txt = await file.text();
      return await parseHtmlText(txt);
    }
    if (ext === '.txt' || ext === '.md') {
      const txt = await file.text();
      const blocks = txt.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(text => ({ type: 'text', text }));
      return parseBlocksToQuestions(blocks);
    }
    if (ext === '.csv') {
      const txt = await file.text();
      return parseCsvText(txt);
    }
    if (ext === '.json') {
      const txt = await file.text();
      const data = JSON.parse(txt);
      const arr = Array.isArray(data) ? data : (data.questions || []);
      const questions = [];
      for (const item of arr) {
        if (!item || typeof item !== 'object') continue;
        const q = String(item.q || '').trim();
        const options = Array.isArray(item.options) ? item.options.map(o => String(o).trim()).filter(Boolean) : [];
        if (!q || options.length < 2) continue;
        const ans = Number.isInteger(item.answer) ? Math.max(0, Math.min(options.length - 1, item.answer)) : 0;
        const rawImgs = Array.isArray(item.images) ? item.images : (item.image ? [item.image] : []);
        const images = [];
        for (const u of rawImgs) {
          if (String(u).startsWith('data:image/')) images.push(await compressImageDataUrl(String(u)));
        }
        questions.push({ q, options: options.slice(0, 5), answer: ans, images: images.slice(0, 4) });
      }
      return { questions, warnings: [] };
    }
    return null; // Biarkan caller tangani .pdf atau format lain
  }

  return {
    parseFile,
    compressImageDataUrl
  };
})();
