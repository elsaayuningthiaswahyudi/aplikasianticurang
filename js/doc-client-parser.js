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

  function normZipPath(baseDir, relTarget) {
    const cleanTarget = String(relTarget || '').replace(/\\/g, '/');
    if (cleanTarget.startsWith('/')) return cleanTarget.replace(/^\/+/, '');
    const parts = (baseDir ? baseDir.split('/') : []).concat(cleanTarget.split('/'));
    const stack = [];
    for (const seg of parts) {
      if (!seg || seg === '.') continue;
      if (seg === '..') stack.pop();
      else stack.push(seg);
    }
    return stack.join('/');
  }

  function inferExtensionFromMime(mime) {
    const m = String(mime || '').toLowerCase().split(';')[0].trim();
    if (m === 'application/pdf') return '.pdf';
    if (m === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') return '.docx';
    if (m === 'application/msword') return '.doc';
    if (m === 'application/rtf' || m === 'text/rtf') return '.rtf';
    if (m === 'text/html' || m === 'application/xhtml+xml') return '.html';
    if (m === 'text/csv' || m === 'application/vnd.ms-excel') return '.csv';
    if (m === 'application/json') return '.json';
    if (m === 'text/plain' || m === 'text/markdown') return '.txt';
    return '';
  }

  function detectFormatFromBytes(fileName, fileType, arrayBuffer) {
    let ext = getExt(fileName);
    if (!ext) ext = inferExtensionFromMime(fileType);

    const bytes = new Uint8Array(arrayBuffer);
    let headStart = 0;
    while (headStart < bytes.length && headStart < 64 && bytes[headStart] <= 32) headStart++;
    const headLatin1 = new TextDecoder('latin1').decode(bytes.subarray(headStart, Math.min(bytes.length, headStart + 512)));
    const headLow = headLatin1.toLowerCase();

    if (ext === '.pdf' || headLatin1.startsWith('%PDF-')) return '.pdf';
    if (ext === '.docx') return '.docx';
    if (ext === '.doc') {
      if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) return '.docx';
      if (headLow.includes('<html') || headLow.includes('<!doctype') || headLow.includes('mime-version:')) return '.html';
      if (headLatin1.startsWith('{\\rtf')) return '.rtf';
      return '.doc';
    }
    if (ext === '.rtf' || headLatin1.startsWith('{\\rtf')) return '.rtf';
    if (ext === '.html' || ext === '.htm') return '.html';
    if (ext === '.json') return '.json';
    if (ext === '.csv') return '.csv';
    if (ext === '.txt' || ext === '.md') return ext;

    if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) return '.docx';
    if (bytes.length >= 8 && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) return '.doc';
    if (headLow.startsWith('<!doctype') || headLow.startsWith('<html')) return '.html';
    if (headLatin1.startsWith('{') || headLatin1.startsWith('[')) return '.json';
    return ext || '.txt';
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
    const entryByLower = {};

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

      const info = { fileName, method, compSize, localHeaderOff };
      entries[fileName] = info;
      entryByLower[fileName.toLowerCase()] = info;
    }

    async function getBytes(name) {
      const entry = entries[name] || entryByLower[String(name || '').toLowerCase()];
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
    const s = String(line || '').trim();
    if (!s) return [line];
    if (/^(?:\*?\s*)?(?:[A-Ea-e][.)]|\([A-Ea-e]\))\s+/.test(s)) {
      const parts = s.split(/(?=\s+(?:\*?\s*)?(?:[A-Ea-e][.)]|\([A-Ea-e]\))\s+)/);
      const out = parts.map(p => p.trim()).filter(Boolean);
      return out.length ? out : [line];
    }
    if (/\s+\*?(?:A[.)]|\(A\))\s+\S+/i.test(s) && /\s+\*?(?:B[.)]|\(B\))\s+\S+/i.test(s)) {
      const parts = s.split(/(?=\s+\*?(?:[A-Ea-e][.)]|\([A-Ea-e]\))\s+)/);
      const out = parts.map(p => p.trim()).filter(Boolean);
      return out.length ? out : [line];
    }
    return [line];
  }

  function extractKeyPairsFromLine(text, outMap, pendingNumRef, tableNums) {
    const clean = String(text || '').trim();
    if (!clean) return;

    const explicitRe = /(?:^|[\s,;|/])(?:(?:no|nomor|soal)\.?\s*)?\(?(\d{1,3})\)?\s*(?:[.):=\-]+|\s)\s*\(?([A-Ea-e])\)?(?=\s|[.,;)|/]|$)/gi;
    const explicitMatches = [];
    let em;
    while ((em = explicitRe.exec(clean)) !== null) {
      explicitMatches.push(em);
    }
    if (explicitMatches.length > 0) {
      explicitMatches.forEach(m => {
        const qn = Number(m[1]);
        if (qn >= 1 && qn <= 300) {
          outMap[qn] = OPT_INDEX[m[2].toUpperCase()];
        }
      });
      pendingNumRef.val = null;
      tableNums.length = 0;
      return;
    }

    const mOnlyNum = clean.match(/^(?:(?:no|nomor|soal)\.?\s*)?(\d{1,3})\s*[.):\-]?$/i);
    if (mOnlyNum) {
      const qn = Number(mOnlyNum[1]);
      if (qn >= 1 && qn <= 300) {
        pendingNumRef.val = qn;
        tableNums.push(qn);
      }
      return;
    }

    const mOnlyLet = clean.match(/^\(?([A-Ea-e])\)?\s*[.)]?$/i);
    if (mOnlyLet) {
      const letIdx = OPT_INDEX[mOnlyLet[1].toUpperCase()];
      if (pendingNumRef.val !== null && tableNums.length <= 1) {
        outMap[pendingNumRef.val] = letIdx;
        pendingNumRef.val = null;
        tableNums.length = 0;
        return;
      }
      if (tableNums.length > 0) {
        const matchedN = tableNums.shift();
        outMap[matchedN] = letIdx;
        pendingNumRef.val = null;
        return;
      }
    }

    const tokens = clean.split(/[\s,;|]+/).map(t => t.replace(/^[.(]+|[.,;()]+$/g, '')).filter(Boolean);
    if (tableNums.length > 0 && tokens.length > 0 && tokens.every(t => t.length === 1 && OPT_INDEX[t.toUpperCase()] !== undefined)) {
      for (const t of tokens) {
        if (tableNums.length === 0) break;
        outMap[tableNums.shift()] = OPT_INDEX[t.toUpperCase()];
      }
      pendingNumRef.val = null;
    }
  }

  function stripOptionKeyMarkers(optText) {
    let txt = String(optText || '').trim();
    let inlineKey = null;
    const mTailKey = txt.match(/(?:\s*[(\[|]?\s*(?:kunci(?:\s+jawaban)?|jawaban|kj)\s*[:=\-]\s*\(?([A-Ea-e])\)?[)\]]?\.?\s*)$/i);
    if (mTailKey) {
      inlineKey = OPT_INDEX[mTailKey[1].toUpperCase()];
      txt = txt.slice(0, mTailKey.index).trim();
    }
    let isMarked = false;
    if (/(?:\s*\*|\s*\(benar\)|\s*\[benar\]|\s*\[x\]|\s*[✔✓])$/i.test(txt)) {
      isMarked = true;
      txt = txt.replace(/(?:\s*\*|\s*\(benar\)|\s*\[benar\]|\s*\[x\]|\s*[✔✓])$/i, '').trim();
    }
    return { txt, isMarked, inlineKey };
  }

  function parseBlocksToQuestions(blocks) {
    const questions = [];
    const warnings = [];
    let pendingImages = [];
    const bottomKeys = {};
    let inKeySection = false;
    const pendingKeyNum = { val: null };
    const tableKeyNums = [];
    let cur = null;
    let pendingQNum = null;
    let pendingQDelim = '.';
    let pendingOptMark = false;

    function flushCurrent() {
      pendingOptMark = false;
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
      const isHighlighted = Boolean(blk.highlighted);

      const mdImg = rawText.match(/^!\[[^\]]*\]\((data:image\/[^)]+)\)$/);
      if (mdImg) {
        const target = cur ? cur.images : pendingImages;
        if (target.length < 4) target.push(mdImg[1]);
        continue;
      }

      const keyHdr = rawText.match(/^(?:(?:[A-Za-z]|[IVXivx]+)\.\s+)?(?:kunci\s+jawaban|daftar\s+kunci(?:\s+jawaban)?|kunci\s+soal|jawaban\s+benar)\b(.*)$/i);
      if (keyHdr && !/^(?:[A-Ea-e][.)]|\([A-Ea-e]\))\s+/.test(rawText)) {
        const tailAfterHdr = String(keyHdr[1] || '').replace(/^[\s:\-\t]+/, '');
        flushCurrent();
        pendingQNum = null;
        inKeySection = true;
        pendingKeyNum.val = null;
        tableKeyNums.length = 0;
        if (tailAfterHdr) {
          extractKeyPairsFromLine(tailAfterHdr, bottomKeys, pendingKeyNum, tableKeyNums);
        }
        continue;
      }

      if (inKeySection) {
        if (/^(?:(?:bagian|section)\s+[A-Z0-9]+|soal\s+pilihan\s+ganda|pertanyaan)\b/i.test(rawText)) {
          inKeySection = false;
        } else if (
          /^(?:(?:no|soal)\.?\s*)?\d{1,3}\s*[.):\-]\s+\S.{10,}$/i.test(rawText) &&
          !/^\d{1,3}\s*[.):=\-]\s*[A-Ea-e]\b/i.test(rawText)
        ) {
          inKeySection = false;
        } else {
          extractKeyPairsFromLine(rawText, bottomKeys, pendingKeyNum, tableKeyNums);
          continue;
        }
      }

      for (const line of splitInlineOptions(rawText)) {
        if (pendingQNum !== null) {
          if (!/^(?:[A-Ea-e][.)]|\([A-Ea-e]\))\s*/.test(line)) {
            flushCurrent();
            cur = {
              num: pendingQNum,
              delim: pendingQDelim,
              q: line,
              options: [],
              answer: -1,
              images: pendingImages.slice()
            };
            pendingImages = [];
            pendingQNum = null;
            continue;
          }
          pendingQNum = null;
        }

        if (pendingOptMark && cur) {
          pendingOptMark = false;
          const resStrip = stripOptionKeyMarkers(line);
          const idxPos = cur.options.length;
          cur.options.push(resStrip.txt);
          if (resStrip.isMarked || isHighlighted) cur.answer = idxPos;
          else if (resStrip.inlineKey !== null) cur.answer = resStrip.inlineKey;
          continue;
        }

        const keyMatch = line.match(/^(?:kunci(?:\s+jawaban(?:\s+benar)?)?|jawaban(?:\s+benar)?|kj|answer)\s*[:=\-]?\s*(?:pilihan|opsi|huruf)?\s*\(?([A-Ea-e])\)?(?:\s*[.)])?(?:\b|$)/i);
        if (keyMatch && cur) {
          cur.answer = OPT_INDEX[keyMatch[1].toUpperCase()];
          continue;
        }

        const bareQ = line.match(/^((?:no|soal)\.?\s*)?(\d+)\s*([.):\-])\s*$/i);
        if (bareQ && line.length <= 14) {
          const bqNum = Number(bareQ[2]);
          if (bareQ[1] || (bqNum >= 1 && bqNum <= 300)) {
            pendingQNum = bqNum;
            pendingQDelim = bareQ[3];
            continue;
          }
        }

        const qMatch = line.match(/^((?:no|soal)\.?\s*)?(\d+)\s*([.):\-])\s+(.+)$/i);
        if (qMatch && !/^[A-Ea-e][.)]\s+/.test(line)) {
          const hasExplicitPrefix = Boolean(qMatch[1]);
          const qNum = Number(qMatch[2]);
          const qDelim = qMatch[3];
          const qBody = qMatch[4].trim();

          if (!hasExplicitPrefix && (qNum < 1 || qNum > 300)) {
            if (cur && cur.options.length === 0) {
              cur.q = (cur.q + '\n' + line).trim();
            }
            continue;
          }

          if (qBody.length === 1 && OPT_INDEX[qBody.toUpperCase()] !== undefined && !cur) {
            bottomKeys[qNum] = OPT_INDEX[qBody.toUpperCase()];
            continue;
          }

          if (
            cur &&
            cur.options.length === 0 &&
            !hasExplicitPrefix &&
            ((qNum === 1 && cur.num >= 1) || (qDelim !== cur.delim && qNum <= 10) || qNum < cur.num)
          ) {
            cur.q = (cur.q + '\n' + line).trim();
            continue;
          }

          flushCurrent();
          cur = {
            num: qNum,
            delim: qDelim,
            q: qBody,
            options: [],
            answer: -1,
            images: pendingImages.slice()
          };
          pendingImages = [];
          continue;
        }

        const bareOpt = line.match(/^(?:([A-Ea-e])[.)]|\(([A-Ea-e])\))\s*$/);
        if (bareOpt && cur) {
          pendingOptMark = true;
          continue;
        }

        const optMatch = line.match(/^(\*?)\s*(?:([A-Ea-e])[.)]|\(([A-Ea-e])\))\s+(.+)$/);
        if (optMatch && cur) {
          const starPrefix = Boolean(optMatch[1]);
          const resStrip = stripOptionKeyMarkers(optMatch[4]);
          const idxPos = cur.options.length;
          cur.options.push(resStrip.txt);
          if (starPrefix || resStrip.isMarked || isHighlighted) cur.answer = idxPos;
          else if (resStrip.inlineKey !== null) cur.answer = resStrip.inlineKey;
          continue;
        }

        if (cur && cur.options.length === 0) {
          cur.q = (cur.q + '\n' + line).trim();
        } else if (cur && cur.options.length > 0) {
          const resStrip = stripOptionKeyMarkers(line);
          cur.options[cur.options.length - 1] = (cur.options[cur.options.length - 1] + ' ' + resStrip.txt).trim();
          if (resStrip.isMarked) cur.answer = cur.options.length - 1;
          else if (resStrip.inlineKey !== null) cur.answer = resStrip.inlineKey;
        }
      }
    }

    flushCurrent();

    const missingKeyNums = [];
    let matchedKeysCount = 0;
    questions.forEach((qObj, idx) => {
      const qNum = qObj.num || idx + 1;
      delete qObj.num;
      delete qObj.delim;
      qObj.questionNumber = qNum;
      if (qObj.answer < 0 && bottomKeys[qNum] !== undefined) {
        qObj.answer = bottomKeys[qNum];
      }
      if (qObj.answer >= 0 && qObj.answer < qObj.options.length) {
        matchedKeysCount += 1;
      } else {
        qObj.answer = 0;
        missingKeyNums.push(qNum);
      }
      if (qObj.options.length > 5) {
        qObj.options = qObj.options.slice(0, 5);
      }
    });

    if (questions.length > 0 && missingKeyNums.length > 0) {
      const sample = missingKeyNums.slice(0, 10).join(', ');
      const suffix = missingKeyNums.length > 10 ? '...' : '';
      warnings.push(
        `Soal nomor ${sample}${suffix} belum memiliki keterangan Kunci Jawaban di file sehingga disetel default ke Pilihan A. Silakan periksa/ubah kunci jawabannya.`
      );
    }

    const answerKeysOut = {};
    Object.keys(bottomKeys).sort((a, b) => Number(a) - Number(b)).forEach(k => {
      answerKeysOut[String(k)] = bottomKeys[k];
    });
    const missingSet = new Set(missingKeyNums);
    questions.forEach(qObj => {
      const qn = String(qObj.questionNumber || '');
      if (qn && answerKeysOut[qn] === undefined && !missingSet.has(Number(qn))) {
        answerKeysOut[qn] = qObj.answer;
      }
    });

    return { questions, warnings, answerKeys: answerKeysOut, matchedKeysCount };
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
            relsMap[rid] = normZipPath('word', target);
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
    const numIdToAbs = {};
    const absLvlFmt = {};
    const numXml = await zip.getText('word/numbering.xml');
    if (numXml) {
      try {
        const numDoc = parser.parseFromString(numXml, 'application/xml');
        const absNodes = numDoc.getElementsByTagName('*');
        for (let i = 0; i < absNodes.length; i++) {
          const node = absNodes[i];
          if (node.localName === 'abstractNum') {
            const aid = node.getAttribute('w:abstractNumId') || node.getAttribute('abstractNumId');
            const lvlMap = {};
            for (let c = 0; c < node.childNodes.length; c++) {
              const ch = node.childNodes[c];
              if (ch.nodeType === 1 && ch.localName === 'lvl') {
                const ilvl = ch.getAttribute('w:ilvl') || ch.getAttribute('ilvl') || '0';
                let fmt = 'decimal';
                let startVal = 1;
                for (let s = 0; s < ch.childNodes.length; s++) {
                  const sub = ch.childNodes[s];
                  if (sub.nodeType !== 1) continue;
                  if (sub.localName === 'numFmt') {
                    fmt = sub.getAttribute('w:val') || sub.getAttribute('val') || fmt;
                  } else if (sub.localName === 'start') {
                    const parsedStart = parseInt(sub.getAttribute('w:val') || sub.getAttribute('val') || '1', 10);
                    if (!isNaN(parsedStart)) startVal = parsedStart;
                  }
                }
                lvlMap[String(ilvl)] = { fmt, startVal };
              }
            }
            if (aid !== null) absLvlFmt[String(aid)] = lvlMap;
          } else if (node.localName === 'num') {
            const nid = node.getAttribute('w:numId') || node.getAttribute('numId');
            for (let c = 0; c < node.childNodes.length; c++) {
              const ch = node.childNodes[c];
              if (ch.nodeType === 1 && ch.localName === 'abstractNumId') {
                const aid = ch.getAttribute('w:val') || ch.getAttribute('val');
                if (nid !== null && aid !== null) numIdToAbs[String(nid)] = String(aid);
              }
            }
          }
        }
      } catch (e) {}
    }

    const listCounters = {};
    const blocks = [];

    function getAttrByLocal(node, name) {
      if (!node || !node.attributes) return null;
      for (let a = 0; a < node.attributes.length; a++) {
        const attr = node.attributes[a];
        if (attr.localName === name || attr.name === name || attr.name.endsWith(':' + name)) {
          return attr.value;
        }
      }
      return null;
    }

    async function walkParagraph(pEl) {
      let textChunks = [];
      const foundRids = [];
      let numId = null;
      let ilvl = '0';
      let hasHighlight = false;

      function scanNode(node) {
        if (!node || node.nodeType !== 1) return;
        const ln = node.localName;
        if (ln === 'numId') {
          numId = getAttrByLocal(node, 'val');
        } else if (ln === 'ilvl') {
          const lv = getAttrByLocal(node, 'val');
          if (lv !== null) ilvl = String(lv);
        } else if (ln === 'highlight') {
          const hv = String(getAttrByLocal(node, 'val') || '').toLowerCase();
          if (hv && hv !== 'none') hasHighlight = true;
        } else if (ln === 't') {
          if (node.textContent) textChunks.push(node.textContent);
        } else if (ln === 'tab') {
          textChunks.push(' ');
        } else if (ln === 'br') {
          const joined = textChunks.join('').trim();
          if (joined) {
            blocks.push({ type: 'text', text: joined, highlighted: hasHighlight });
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
      let finalTxt = textChunks.join('').trim();
      if (finalTxt && numId && numId !== '0') {
        const aid = numIdToAbs[String(numId)];
        const lvlCfg = (aid && absLvlFmt[aid] && absLvlFmt[aid][String(ilvl)])
          ? absLvlFmt[aid][String(ilvl)]
          : { fmt: ilvl === '0' ? 'decimal' : 'upperLetter', startVal: 1 };
        if (lvlCfg.fmt !== 'bullet') {
          const cMap = listCounters[String(numId)] || (listCounters[String(numId)] = {});
          const lvlI = /^\d+$/.test(ilvl) ? Number(ilvl) : 0;
          Object.keys(cMap).forEach(k => {
            if (Number(k) > lvlI) delete cMap[k];
          });
          const nextVal = (cMap[lvlI] !== undefined ? cMap[lvlI] : (lvlCfg.startVal - 1)) + 1;
          cMap[lvlI] = nextVal;
          if (lvlCfg.fmt === 'decimal' && !/^(?:(?:no|soal)\.?\s*)?\d+\s*[.):\-]/i.test(finalTxt)) {
            finalTxt = `${nextVal}. ${finalTxt}`;
          } else if ((lvlCfg.fmt === 'upperLetter' || lvlCfg.fmt === 'lowerLetter') && nextVal >= 1 && nextVal <= 5 && !/^(?:[A-Ea-e][.)]|\([A-Ea-e]\))\s+/.test(finalTxt)) {
            finalTxt = `${String.fromCharCode(64 + nextVal)}. ${finalTxt}`;
          }
        }
      }
      if (finalTxt) blocks.push({ type: 'text', text: finalTxt, highlighted: hasHighlight });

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
      warnings: warnings.concat(parsed.warnings),
      answerKeys: parsed.answerKeys || {},
      matchedKeysCount: parsed.matchedKeysCount || 0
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
    const answerKeys = {};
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
      const qNo = questions.length + 1;
      answerKeys[String(qNo)] = answer;
      questions.push({ q, options, answer, images, questionNumber: qNo });
    }
    return { questions, warnings: [], answerKeys, matchedKeysCount: questions.length };
  }

  async function inflatePdfStream(compressedBytes) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('Browser tidak mendukung DecompressionStream untuk membaca PDF besar secara lokal.');
    }
    try {
      const ds = new DecompressionStream('deflate');
      const stream = new Blob([compressedBytes]).stream().pipeThrough(ds);
      return new Uint8Array(await new Response(stream).arrayBuffer());
    } catch (e) {
      const dsRaw = new DecompressionStream('deflate-raw');
      const streamRaw = new Blob([compressedBytes]).stream().pipeThrough(dsRaw);
      return new Uint8Array(await new Response(streamRaw).arrayBuffer());
    }
  }

  function decodeUtf16BeBytes(bytes) {
    let out = '';
    for (let i = 0; i + 1 < bytes.length; i += 2) {
      const code = (bytes[i] << 8) | bytes[i + 1];
      if (code > 0) out += String.fromCharCode(code);
    }
    return out;
  }

  function hexToUtf16Be(hexStr) {
    const clean = String(hexStr || '').replace(/\s+/g, '');
    const arr = new Uint8Array(Math.floor(clean.length / 2));
    for (let i = 0; i < arr.length; i++) {
      arr[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16) || 0;
    }
    return decodeUtf16BeBytes(arr);
  }

  function parseToUnicodeCmap(cmapText, cmapObj) {
    const bfcharBlocks = cmapText.match(/beginbfchar([\s\S]*?)endbfchar/g) || [];
    for (const blk of bfcharBlocks) {
      const re = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
      let m;
      while ((m = re.exec(blk)) !== null) {
        cmapObj[m[1].toUpperCase()] = hexToUtf16Be(m[2]);
      }
    }
    const bfrangeBlocks = cmapText.match(/beginbfrange([\s\S]*?)endbfrange/g) || [];
    for (const blk of bfrangeBlocks) {
      for (const line of blk.split(/\r?\n/)) {
        const mArr = line.match(/^\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*\[(.+)\]/);
        if (mArr) {
          const start = parseInt(mArr[1], 16);
          const end = parseInt(mArr[2], 16);
          const w = mArr[1].length;
          const vals = mArr[3].match(/<([0-9A-Fa-f]+)>/g) || [];
          for (let off = 0; off < vals.length && start + off <= end; off++) {
            const key = (start + off).toString(16).toUpperCase().padStart(w, '0');
            cmapObj[key] = hexToUtf16Be(vals[off].slice(1, -1));
          }
          continue;
        }
        const mRng = line.match(/^\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/);
        if (mRng) {
          const start = parseInt(mRng[1], 16);
          const end = parseInt(mRng[2], 16);
          const dstStart = parseInt(mRng[3], 16);
          const w = mRng[1].length;
          const dw = mRng[3].length;
          if (end - start <= 512) {
            for (let off = 0; off <= end - start; off++) {
              const key = (start + off).toString(16).toUpperCase().padStart(w, '0');
              const dHex = (dstStart + off).toString(16).toUpperCase().padStart(dw, '0');
              cmapObj[key] = hexToUtf16Be(dHex);
            }
          }
        }
      }
    }
  }

  function decodePdfLiteral(lit) {
    return String(lit || '')
      .replace(/\\r\\n|\\n|\\r/g, '\n')
      .replace(/\\t/g, ' ')
      .replace(/\\\(/g, '(')
      .replace(/\\\)/g, ')')
      .replace(/\\\\/g, '\\')
      .replace(/\\([0-7]{1,3})/g, (_, oct) => String.fromCharCode(parseInt(oct, 8)));
  }

  function decodePdfHex(hexStr, cmap) {
    const clean = String(hexStr || '').replace(/\s+/g, '').toUpperCase();
    if (!clean) return '';
    if (clean.startsWith('FEFF') && clean.length >= 8 && clean.length % 4 === 0) {
      return hexToUtf16Be(clean.slice(4));
    }
    if (clean.length % 4 === 0) {
      let out4 = '';
      let hits4 = 0;
      for (let i = 0; i < clean.length; i += 4) {
        const code = clean.slice(i, i + 4);
        if (cmap[code] !== undefined) {
          out4 += cmap[code];
          hits4++;
        } else {
          const v = parseInt(code, 16);
          if (v >= 32 && v <= 126) out4 += String.fromCharCode(v);
        }
      }
      if (hits4 > 0) return out4;
    }
    if (clean.length % 2 === 0) {
      let out2 = '';
      let hits2 = 0;
      for (let i = 0; i < clean.length; i += 2) {
        const code = clean.slice(i, i + 2);
        if (cmap[code] !== undefined) {
          out2 += cmap[code];
          hits2++;
        } else {
          const v = parseInt(code, 16);
          if (v >= 32 && v <= 126) out2 += String.fromCharCode(v);
        }
      }
      if (hits2 > 0) return out2;
      let asciiFallback = '';
      let printable = 0;
      for (let i = 0; i < clean.length; i += 2) {
        const v = parseInt(clean.slice(i, i + 2), 16);
        asciiFallback += String.fromCharCode(v);
        if (v >= 32 && v <= 126) printable++;
      }
      if (printable >= Math.max(1, Math.floor(asciiFallback.length / 2))) return asciiFallback;
    }
    return '';
  }

  async function parsePdfArrayBuffer(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    const latin1 = new TextDecoder('latin1').decode(bytes);
    const cmap = {};
    const contentStreams = [];
    const imageBlocks = [];
    const blocks = [];

    let pos = 0;
    const total = bytes.length;
    while (pos < total) {
      const idx = latin1.indexOf('stream', pos);
      if (idx < 0) break;
      let dataStart = idx + 6;
      if (bytes[dataStart] === 13 && bytes[dataStart + 1] === 10) dataStart += 2;
      else if (bytes[dataStart] === 10 || bytes[dataStart] === 13) dataStart += 1;
      else {
        pos = idx + 6;
        continue;
      }
      const prefixWindow = latin1.slice(Math.max(0, idx - 64), idx).trimEnd();
      if (!prefixWindow.endsWith('>>')) {
        pos = dataStart;
        continue;
      }
      const objIdx = latin1.lastIndexOf('obj', idx);
      const headerStr = latin1.slice(objIdx >= Math.max(0, idx - 2048) ? objIdx + 3 : Math.max(0, idx - 1024), idx);
      const endIdx = latin1.indexOf('endstream', dataStart);
      if (endIdx < 0) break;
      let dataEnd = endIdx;
      if (dataEnd >= 2 && bytes[dataEnd - 2] === 13 && bytes[dataEnd - 1] === 10) dataEnd -= 2;
      else if (dataEnd >= 1 && (bytes[dataEnd - 1] === 10 || bytes[dataEnd - 1] === 13)) dataEnd -= 1;
      pos = endIdx + 9;

      const slice = bytes.subarray(dataStart, dataEnd);
      if (/\/Subtype\s*\/Image/.test(headerStr)) {
        if (headerStr.includes('/DCTDecode') && imageBlocks.length < 60) {
          const rawUrl = `data:image/jpeg;base64,${bytesToBase64(slice)}`;
          imageBlocks.push({ type: 'image', dataUrl: await compressImageDataUrl(rawUrl) });
        }
        continue;
      }

      let streamStr = '';
      if (/\/FlateDecode|\/Fl\b/.test(headerStr)) {
        try {
          const decBytes = await inflatePdfStream(slice);
          streamStr = new TextDecoder('latin1').decode(decBytes);
        } catch (err) {
          if (typeof DecompressionStream === 'undefined') throw err;
          continue;
        }
      } else {
        streamStr = new TextDecoder('latin1').decode(slice);
      }

      if (streamStr.includes('beginbfchar') || streamStr.includes('beginbfrange')) {
        parseToUnicodeCmap(streamStr, cmap);
      } else if (streamStr.includes('BT') || streamStr.includes('Tj') || streamStr.includes('TJ')) {
        contentStreams.push(streamStr);
      }
    }

    for (const textStr of contentStreams) {
      const btBlocks = textStr.match(/BT([\s\S]*?)ET/g) || [];
      for (const bt of btBlocks) {
        let lineBuf = [];
        const tokRe = /\(([^()\\]*(?:\\.[^()\\]*)*)\)|<([0-9A-Fa-f\s]+)>|(T\*|Td|TD|Tm|'|"|-?\d+(?:\.\d+)?)/g;
        const numStack = [];
        let tm;
        while ((tm = tokRe.exec(bt)) !== null) {
          if (tm[1] !== undefined) {
            lineBuf.push(decodePdfLiteral(tm[1]));
            numStack.length = 0;
          } else if (tm[2] !== undefined) {
            const dh = decodePdfHex(tm[2], cmap);
            if (dh) lineBuf.push(dh);
            numStack.length = 0;
          } else if (tm[3]) {
            const op = tm[3];
            if (op === 'T*' || op === 'Td' || op === 'TD' || op === 'Tm' || op === "'" || op === '"') {
              let dy = 0;
              if ((op === 'Td' || op === 'TD') && numStack.length >= 2) {
                dy = Math.abs(parseFloat(numStack[numStack.length - 1]) || 0);
              } else {
                dy = 1;
              }
              numStack.length = 0;
              if (dy > 0.5 || op === 'T*' || op === 'Tm' || op === "'" || op === '"') {
                const joined = lineBuf.join('').trim();
                if (joined) blocks.push({ type: 'text', text: joined });
                lineBuf = [];
              } else if (lineBuf.length > 0 && !lineBuf[lineBuf.length - 1].endsWith(' ')) {
                lineBuf.push(' ');
              }
            } else {
              numStack.push(op);
              if (numStack.length > 8) numStack.shift();
            }
          }
        }
        const tail = lineBuf.join('').trim();
        if (tail) blocks.push({ type: 'text', text: tail });
      }
    }

    blocks.push(...imageBlocks);
    const parsed = parseBlocksToQuestions(blocks);
    const warnings = parsed.warnings || [];
    if (blocks.length === 0) {
      warnings.unshift(
        'PDF ini berupa gambar scan atau memakai font khusus tanpa teks. Disarankan salin teks soal ke Impor Banyak Soal atau gunakan Word (.docx) / Teks (.txt).'
      );
    }
    return {
      questions: parsed.questions,
      warnings,
      answerKeys: parsed.answerKeys || {},
      matchedKeysCount: parsed.matchedKeysCount || 0
    };
  }

  function parseRtfText(rawStr) {
    let txt = String(rawStr || '').replace(/\{\\\*[^{}]*\}/g, '');
    txt = txt.replace(/\{\\(?:fonttbl|colortbl|stylesheet|info|pict|object)[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/gi, '');
    txt = txt.replace(/\\par\b|\\line\b/g, '\n').replace(/\\tab\b/g, ' ');
    txt = txt.replace(/\\'([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
    txt = txt.replace(/\\[a-zA-Z]+-?\d*\s?/g, '').replace(/[{}]/g, '');
    const blocks = txt.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(text => ({ type: 'text', text }));
    return parseBlocksToQuestions(blocks);
  }

  function parseLegacyDocBuffer(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    const latin1 = new TextDecoder('latin1').decode(bytes);
    const lines = [];
    const u16Re = /(?:[\x20-\x7e\n\r\t]\x00){4,}/g;
    let m;
    while ((m = u16Re.exec(latin1)) !== null) {
      let decoded = '';
      for (let i = 0; i + 1 < m[0].length; i += 2) {
        decoded += String.fromCharCode(m[0].charCodeAt(i));
      }
      for (const ln of decoded.split(/[\r\n\x07\x0b\x0c]+/)) {
        const s = ln.trim();
        if (s.length >= 2) lines.push(s);
      }
    }
    if (lines.length < 3) {
      const ascRe = /[\x20-\x7e\r\n]{6,}/g;
      while ((m = ascRe.exec(latin1)) !== null) {
        for (const ln of m[0].split(/[\r\n]+/)) {
          const s = ln.trim();
          if (s.length >= 2 && !/^(?:Microsoft|Root Entry|WordDocument|CompObj|\d+Table)$/i.test(s)) {
            lines.push(s);
          }
        }
      }
    }
    const blocks = lines.map(text => ({ type: 'text', text }));
    const parsed = parseBlocksToQuestions(blocks);
    const warnings = parsed.warnings || [];
    if (blocks.length === 0) {
      warnings.unshift('File .doc lama terenkripsi/tidak mengandung teks terbaca. Simpan ulang sebagai .docx, .pdf, atau .txt lalu unggah kembali.');
    }
    return { questions: parsed.questions, warnings };
  }

  async function parseFile(file) {
    const buf = await file.arrayBuffer();
    const ext = detectFormatFromBytes(file.name, file.type, buf);
    const textDecoder = new TextDecoder('utf-8');

    if (ext === '.docx') {
      return await parseDocxArrayBuffer(buf);
    }
    if (ext === '.pdf') {
      return await parsePdfArrayBuffer(buf);
    }
    if (ext === '.doc') {
      return parseLegacyDocBuffer(buf);
    }
    if (ext === '.rtf') {
      return parseRtfText(new TextDecoder('latin1').decode(buf));
    }
    if (ext === '.html' || ext === '.htm') {
      return await parseHtmlText(textDecoder.decode(buf));
    }
    if (ext === '.txt' || ext === '.md') {
      const txt = textDecoder.decode(buf);
      const blocks = txt.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(text => ({ type: 'text', text }));
      return parseBlocksToQuestions(blocks);
    }
    if (ext === '.csv') {
      return parseCsvText(textDecoder.decode(buf));
    }
    if (ext === '.json') {
      const data = JSON.parse(textDecoder.decode(buf));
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
    return null;
  }

  return {
    parseFile,
    compressImageDataUrl,
    inferExtensionFromMime
  };
})();
