"""
Parser dokumen soal ujian mandiri tanpa dependensi eksternal (pure Python stdlib).
Mendukung:
- Microsoft Word (.docx): mengekstrak teks paragraf, tabel, serta gambar tertanam (PNG/JPG/GIF/WEBP/BMP/SVG).
- Dokumen HTML (.html / .htm): mengekstrak teks dan gambar data URL.
- Teks / Markdown (.txt / .md), CSV (.csv), dan JSON (.json).
- PDF (.pdf): ekstraktor teks & gambar JPEG dasar (FlateDecode / DCTDecode).
"""
import base64
import csv
import html.parser
import io
import json
import os
import posixpath
import re
import xml.etree.ElementTree as ET
import zipfile
import zlib

MIME_BY_EXT = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".bmp": "image/bmp",
    ".svg": "image/svg+xml",
}

OPT_INDEX = {"A": 0, "B": 1, "C": 2, "D": 3, "E": 4}


def _detect_format(file_name: str, raw_bytes: bytes) -> str:
    ext = os.path.splitext(file_name or "")[1].lower()
    head = raw_bytes[:512].lstrip()
    head_low = head.lower()

    if ext == ".pdf" or head.startswith(b"%PDF-"):
        return ".pdf"
    if ext == ".docx":
        return ".docx"
    if ext == ".doc":
        if head.startswith(b"PK\x03\x04"):
            return ".docx"
        if b"<html" in head_low or b"<!doctype" in head_low or b"mime-version:" in head_low:
            return ".html"
        if head.startswith(b"{\\rtf"):
            return ".rtf"
        return ".doc"
    if ext == ".rtf" or head.startswith(b"{\\rtf"):
        return ".rtf"
    if ext in (".html", ".htm"):
        return ".html"
    if ext == ".json":
        return ".json"
    if ext == ".csv":
        return ".csv"
    if ext in (".txt", ".md"):
        return ext

    # Auto-detect by magic bytes when filename from mobile picker lacks extension
    if head.startswith(b"PK\x03\x04"):
        return ".docx"
    if head.startswith(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"):
        return ".doc"
    if head_low.startswith(b"<!doctype") or head_low.startswith(b"<html"):
        return ".html"
    if head.startswith(b"{") or head.startswith(b"["):
        return ".json"
    return ext or ".txt"


def _split_inline_options(line: str) -> list:
    """Memecah baris yang memuat beberapa opsi sekaligus, mis: 'A. 10   B. 20   C. 30   D. 40'."""
    parts = re.split(r"(?=\s+(?:[A-Ea-e][.)]|\([A-Ea-e]\))\s+)", line.strip())
    if len(parts) <= 1:
        return [line]
    # Pastikan bagian pertama memang diawali huruf opsi sebelum memecah
    if not re.match(r"^(?:\*?\s*)?(?:[A-Ea-e][.)]|\([A-Ea-e]\))\s+", parts[0].strip()):
        return [line]
    return [p.strip() for p in parts if p.strip()]


def _parse_blocks_to_questions(blocks: list) -> tuple:
    """
    Mengubah daftar blok berurutan [{'type': 'text', 'text': ...} | {'type': 'image', 'dataUrl': ...}]
    menjadi daftar soal terstruktur: [{ q, options, answer, images }].
    """
    questions = []
    warnings = []
    pending_images = []
    bottom_keys = {}
    in_key_section = False
    cur = None

    pending_q_num = None
    pending_opt_mark = False

    def flush_current():
        nonlocal cur, pending_opt_mark
        pending_opt_mark = False
        if cur is None:
            return
        if cur["q"] and len(cur["options"]) >= 2:
            questions.append(cur)
        cur = None

    for blk in blocks:
        if blk.get("type") == "image":
            data_url = blk.get("dataUrl") or ""
            if not data_url:
                continue
            if cur is not None:
                if len(cur["images"]) < 4:
                    cur["images"].append(data_url)
            else:
                if len(pending_images) < 4:
                    pending_images.append(data_url)
            continue

        raw_text = str(blk.get("text") or "").strip()
        if not raw_text:
            continue

        # Deteksi baris gambar markdown atau placeholder data URL
        md_img = re.match(r"^!\[[^\]]*\]\((data:image/[^)]+)\)$", raw_text)
        if md_img:
            target_imgs = cur["images"] if cur is not None else pending_images
            if len(target_imgs) < 4:
                target_imgs.append(md_img.group(1))
            continue

        # Cek apakah memasuki bagian Kunci Jawaban di akhir dokumen
        if re.match(r"^(?:kunci\s+jawaban|daftar\s+kunci|jawaban\s+benar)\s*[:\-]?\s*$", raw_text, re.I):
            flush_current()
            pending_q_num = None
            in_key_section = True
            continue

        if in_key_section:
            # Format: "1. B  2. A  3. C" atau "1) B"
            pairs = re.findall(r"(\d+)\s*[.):\-]\s*([A-Ea-e])\b", raw_text)
            for num_s, let in pairs:
                bottom_keys[int(num_s)] = OPT_INDEX[let.upper()]
            continue

        for line in _split_inline_options(raw_text):
            # Jika baris sebelumnya berupa nomor soal berdiri sendiri ("1." atau "No. 1")
            if pending_q_num is not None:
                if not re.match(r"^(?:[A-Ea-e][.)]|\([A-Ea-e]\))\s*", line):
                    flush_current()
                    cur = {
                        "num": pending_q_num,
                        "q": line,
                        "options": [],
                        "answer": -1,
                        "images": list(pending_images),
                    }
                    pending_images.clear()
                    pending_q_num = None
                    continue
                pending_q_num = None

            # Jika baris sebelumnya berupa huruf opsi berdiri sendiri ("A." / "B)")
            if pending_opt_mark and cur is not None:
                pending_opt_mark = False
                opt_text = line
                is_marked_correct = False
                if re.search(r"(?:\s*\*|\s*\(benar\)|\s*\[benar\])$", opt_text, re.I):
                    is_marked_correct = True
                    opt_text = re.sub(r"(?:\s*\*|\s*\(benar\)|\s*\[benar\])$", "", opt_text, flags=re.I).strip()
                idx_pos = len(cur["options"])
                cur["options"].append(opt_text)
                if is_marked_correct:
                    cur["answer"] = idx_pos
                continue

            # 1. Baris Kunci Jawaban untuk soal aktif
            key_match = re.match(r"^(?:kunci(?:\s+jawaban)?|jawaban|kj)\s*[:=\-]\s*([A-Ea-e])\b", line, re.I)
            if key_match and cur is not None:
                cur["answer"] = OPT_INDEX[key_match[1].upper()]
                continue

            # Nomor soal berdiri sendiri pada tabel Word / PDF ("1." atau "1)" atau "No. 1")
            bare_q = re.match(r"^(?:(?:no|soal)\.?\s*)?(\d+)\s*[.):\-]\s*$", line, re.I)
            if bare_q and len(line) <= 12:
                pending_q_num = int(bare_q.group(1))
                continue

            # 2. Baris Nomor Soal Baru: "1. ...", "1) ...", "No. 1 ...", "Soal 1: ..."
            q_match = re.match(r"^(?:(?:no|soal)\.?\s*)?(\d+)\s*[.):\-]\s+(.+)$", line, re.I)
            if q_match and not re.match(r"^[A-Ea-e][.)]\s+", line):
                q_body = q_match.group(2).strip()
                if len(q_body) == 1 and q_body.upper() in OPT_INDEX and cur is None and len(questions) > 0:
                    bottom_keys[int(q_match.group(1))] = OPT_INDEX[q_body.upper()]
                    continue
                flush_current()
                cur = {
                    "num": int(q_match.group(1)),
                    "q": q_body,
                    "options": [],
                    "answer": -1,
                    "images": list(pending_images),
                }
                pending_images.clear()
                continue

            # Huruf opsi berdiri sendiri pada tabel ("A." / "B)")
            bare_opt = re.match(r"^(?:([A-Ea-e])[.)]|\(([A-Ea-e])\))\s*$", line)
            if bare_opt and cur is not None:
                pending_opt_mark = True
                continue

            # 3. Baris Pilihan Jawaban (A/B/C/D/E)
            opt_match = re.match(r"^(\*?)\s*(?:([A-Ea-e])[.)]|\(([A-Ea-e])\))\s+(.+)$", line)
            if opt_match and cur is not None:
                star_prefix = bool(opt_match.group(1))
                opt_text = opt_match.group(4).strip()
                is_marked_correct = star_prefix
                if re.search(r"(?:\s*\*|\s*\(benar\)|\s*\[benar\])$", opt_text, re.I):
                    is_marked_correct = True
                    opt_text = re.sub(r"(?:\s*\*|\s*\(benar\)|\s*\[benar\])$", "", opt_text, flags=re.I).strip()
                idx_pos = len(cur["options"])
                cur["options"].append(opt_text)
                if is_marked_correct:
                    cur["answer"] = idx_pos
                continue

            # 4. Lanjutan teks pertanyaan (multi-paragraf sebelum opsi muncul)
            if cur is not None and len(cur["options"]) == 0:
                cur["q"] = (cur["q"] + "\n" + line).strip()
            elif cur is not None and len(cur["options"]) > 0:
                cur["options"][-1] = (cur["options"][-1] + " " + line).strip()

    flush_current()

    # Terapkan kunci jawaban dari bagian akhir dokumen jika ada
    missing_key_nums = []
    for idx, q_obj in enumerate(questions):
        q_num = q_obj.pop("num", idx + 1)
        if q_obj["answer"] < 0 and q_num in bottom_keys:
            q_obj["answer"] = bottom_keys[q_num]
        if q_obj["answer"] < 0 or q_obj["answer"] >= len(q_obj["options"]):
            q_obj["answer"] = 0
            missing_key_nums.append(idx + 1)
        # Pastikan minimal/maksimal 4 opsi bila memungkinkan, atau pertahankan 2..5 opsi
        if len(q_obj["options"]) > 5:
            q_obj["options"] = q_obj["options"][:5]

    if missing_key_nums:
        sample = ", ".join(str(n) for n in missing_key_nums[:10])
        suffix = "..." if len(missing_key_nums) > 10 else ""
        warnings.append(
            f"Soal nomor {sample}{suffix} belum memiliki keterangan Kunci Jawaban di file sehingga disetel default ke Pilihan A. Silakan periksa/ubah kunci jawabannya."
        )

    return questions, warnings


def _extract_docx_blocks(raw_bytes: bytes) -> tuple:
    blocks = []
    warnings = []
    unsupported_img_count = 0

    with zipfile.ZipFile(io.BytesIO(raw_bytes)) as zf:
        if "word/document.xml" not in zf.namelist():
            raise ValueError("File DOCX tidak valid (word/document.xml tidak ditemukan).")

        # Baca pemetaan relasi rId -> file media
        rels_map = {}
        name_lookup = {n.lower(): n for n in zf.namelist()}
        rels_path = "word/_rels/document.xml.rels"
        if rels_path in zf.namelist():
            rels_root = ET.fromstring(zf.read(rels_path))
            for rel in rels_root:
                rid = rel.attrib.get("Id")
                target = rel.attrib.get("Target", "").replace("\\", "/")
                if rid and target:
                    if target.startswith("/"):
                        norm_target = target.lstrip("/")
                    else:
                        norm_target = posixpath.normpath(posixpath.join("word", target))
                    rels_map[rid] = norm_target

        media_cache = {}

        def get_image_data_url(rid: str):
            nonlocal unsupported_img_count
            if not rid or rid not in rels_map:
                return None
            if rid in media_cache:
                return media_cache[rid]
            media_path = rels_map[rid]
            real_path = media_path if media_path in zf.namelist() else name_lookup.get(media_path.lower())
            if not real_path:
                return None
            ext = os.path.splitext(real_path)[1].lower()
            mime = MIME_BY_EXT.get(ext)
            if not mime:
                unsupported_img_count += 1
                media_cache[rid] = None
                return None
            img_bytes = zf.read(real_path)
            b64 = base64.b64encode(img_bytes).decode("ascii")
            data_url = f"data:{mime};base64,{b64}"
            media_cache[rid] = data_url
            return data_url

        doc_root = ET.fromstring(zf.read("word/document.xml"))

        def local_name(tag: str) -> str:
            return tag.split("}", 1)[-1] if "}" in tag else tag

        def walk_paragraph(p_el):
            text_chunks = []
            found_images = []
            for elem in p_el.iter():
                lname = local_name(elem.tag)
                if lname == "t" and elem.text:
                    text_chunks.append(elem.text)
                elif lname == "tab":
                    text_chunks.append(" ")
                elif lname == "br":
                    txt_joined = "".join(text_chunks).strip()
                    if txt_joined:
                        blocks.append({"type": "text", "text": txt_joined})
                        text_chunks = []
                elif lname == "blip":
                    for attr_k, attr_v in elem.attrib.items():
                        if attr_k.endswith("embed") or attr_k.endswith("link"):
                            url = get_image_data_url(attr_v)
                            if url and url not in found_images:
                                found_images.append(url)
                elif lname == "imagedata":
                    for attr_k, attr_v in elem.attrib.items():
                        if attr_k.endswith("id"):
                            url = get_image_data_url(attr_v)
                            if url and url not in found_images:
                                found_images.append(url)

            final_txt = "".join(text_chunks).strip()
            if final_txt:
                blocks.append({"type": "text", "text": final_txt})
            for img_url in found_images:
                blocks.append({"type": "image", "dataUrl": img_url})

        def walk_container(node):
            for child in node:
                lname = local_name(child.tag)
                if lname == "p":
                    walk_paragraph(child)
                elif lname == "tbl":
                    for tr in child:
                        if local_name(tr.tag) == "tr":
                            for tc in tr:
                                if local_name(tc.tag) == "tc":
                                    walk_container(tc)
                elif lname in ("body", "sdt", "sdtContent"):
                    walk_container(child)

        walk_container(doc_root)

    if unsupported_img_count > 0:
        warnings.append(
            f"Ada {unsupported_img_count} gambar berformat lama (WMF/EMF) di dokumen Word yang tidak didukung browser. Gunakan format PNG/JPG agar gambar tampil."
        )
    return blocks, warnings


class _HTMLBlockExtractor(html.parser.HTMLParser):
    def __init__(self):
        super().__init__()
        self.blocks = []
        self._buf = []
        self._skip = False

    def _flush_text(self):
        txt = "".join(self._buf).strip()
        self._buf = []
        if txt:
            for ln in txt.splitlines():
                ln_s = ln.strip()
                if ln_s:
                    self.blocks.append({"type": "text", "text": ln_s})

    def handle_starttag(self, tag, attrs):
        t = tag.lower()
        if t in ("script", "style"):
            self._skip = True
            return
        if t in ("p", "div", "li", "tr", "h1", "h2", "h3", "h4", "br"):
            self._flush_text()
        if t == "img":
            self._flush_text()
            attr_dict = dict(attrs)
            src = (attr_dict.get("src") or "").strip()
            if src.startswith("data:image/"):
                self.blocks.append({"type": "image", "dataUrl": src})

    def handle_endtag(self, tag):
        t = tag.lower()
        if t in ("script", "style"):
            self._skip = False
            return
        if t in ("p", "div", "li", "tr", "h1", "h2", "h3", "h4"):
            self._flush_text()

    def handle_data(self, data):
        if not self._skip and data:
            self._buf.append(data)

    def close(self):
        super().close()
        self._flush_text()


def _iter_pdf_streams(raw_bytes: bytes):
    """Memindai pasangan (dict_bytes, stream_bytes) PDF dengan dukungan dict bersarang <<...>>."""
    pos = 0
    total = len(raw_bytes)
    while pos < total:
        idx = raw_bytes.find(b"stream", pos)
        if idx < 0:
            break
        after_kw = idx + 6
        if after_kw < total and raw_bytes[after_kw:after_kw + 2] == b"\r\n":
            data_start = after_kw + 2
        elif after_kw < total and raw_bytes[after_kw:after_kw + 1] in (b"\n", b"\r"):
            data_start = after_kw + 1
        else:
            pos = idx + 6
            continue

        # Pastikan sebelum keyword 'stream' memang akhir kamus '>>'
        prefix_window = raw_bytes[max(0, idx - 64):idx].rstrip()
        if not prefix_window.endswith(b">>"):
            pos = data_start
            continue

        # Ambil header dictionary di sekitar stream
        dict_start = raw_bytes.rfind(b"obj", max(0, idx - 2048), idx)
        header_b = raw_bytes[(dict_start + 3 if dict_start >= 0 else max(0, idx - 1024)):idx]

        end_idx = raw_bytes.find(b"endstream", data_start)
        if end_idx < 0:
            break
        stream_b = raw_bytes[data_start:end_idx]
        if stream_b.endswith(b"\r\n"):
            stream_b = stream_b[:-2]
        elif stream_b.endswith((b"\n", b"\r")):
            stream_b = stream_b[:-1]

        yield header_b, stream_b
        pos = end_idx + 9


def _parse_tounicode_cmap(text_cmap: str, cmap_dict: dict):
    """Mengekstrak pemetaan hex glyph -> Unicode dari stream ToUnicode PDF."""
    for blk in re.findall(r"beginbfchar(.*?)endbfchar", text_cmap, re.S):
        for src_hex, dst_hex in re.findall(r"<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>", blk):
            try:
                cmap_dict[src_hex.upper()] = bytes.fromhex(dst_hex).decode("utf-16-be", errors="ignore")
            except Exception:
                pass
    for blk in re.findall(r"beginbfrange(.*?)endbfrange", text_cmap, re.S):
        for line in blk.splitlines():
            m_arr = re.match(r"^\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*\[(.+)\]", line)
            if m_arr:
                start_code = int(m_arr.group(1), 16)
                end_code = int(m_arr.group(2), 16)
                w = len(m_arr.group(1))
                vals = re.findall(r"<([0-9A-Fa-f]+)>", m_arr.group(3))
                for offset, d_hex in enumerate(vals):
                    if start_code + offset > end_code:
                        break
                    try:
                        cmap_dict[f"{start_code + offset:0{w}X}"] = bytes.fromhex(d_hex).decode("utf-16-be", errors="ignore")
                    except Exception:
                        pass
                continue
            m_rng = re.match(r"^\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>", line)
            if m_rng:
                start_code = int(m_rng.group(1), 16)
                end_code = int(m_rng.group(2), 16)
                dst_code = int(m_rng.group(3), 16)
                w = len(m_rng.group(1))
                dw = len(m_rng.group(3))
                if end_code - start_code <= 512:
                    for offset in range(end_code - start_code + 1):
                        cur_hex = f"{start_code + offset:0{w}X}"
                        d_hex = f"{dst_code + offset:0{dw}X}"
                        try:
                            cmap_dict[cur_hex] = bytes.fromhex(d_hex).decode("utf-16-be", errors="ignore")
                        except Exception:
                            pass


def _decode_pdf_literal(p: str) -> str:
    p = p.replace("\\r\\n", "\n").replace("\\n", "\n").replace("\\r", "\n").replace("\\t", " ")
    p = p.replace("\\(", "(").replace("\\)", ")").replace("\\\\", "\\")
    p = re.sub(r"\\([0-7]{1,3})", lambda m: chr(int(m.group(1), 8)), p)
    return p


def _decode_pdf_hex(hex_str: str, cmap: dict) -> str:
    clean = re.sub(r"\s+", "", hex_str or "").upper()
    if not clean:
        return ""
    if clean.startswith("FEFF") and len(clean) >= 8 and len(clean) % 4 == 0:
        try:
            return bytes.fromhex(clean[4:]).decode("utf-16-be", errors="ignore")
        except Exception:
            pass
    if cmap and len(clean) % 4 == 0:
        out4 = []
        hits4 = 0
        for i in range(0, len(clean), 4):
            code = clean[i:i + 4]
            if code in cmap:
                out4.append(cmap[code])
                hits4 += 1
            else:
                v = int(code, 16)
                if 32 <= v <= 126:
                    out4.append(chr(v))
        if hits4 > 0:
            return "".join(out4)
    if cmap and len(clean) % 2 == 0:
        out2 = []
        hits2 = 0
        for i in range(0, len(clean), 2):
            code = clean[i:i + 2]
            if code in cmap:
                out2.append(cmap[code])
                hits2 += 1
            else:
                v = int(code, 16)
                if 32 <= v <= 126:
                    out2.append(chr(v))
        if hits2 > 0:
            return "".join(out2)
    try:
        raw = bytes.fromhex(clean)
        txt = raw.decode("latin-1", errors="ignore")
        if sum(1 for c in txt if 32 <= ord(c) <= 126) >= max(1, len(txt) // 2):
            return txt
    except Exception:
        pass
    return ""


def _extract_pdf_blocks(raw_bytes: bytes) -> tuple:
    """
    Ekstraktor PDF murni stdlib Python:
    - Mendekompresi stream FlateDecode + memetakan ToUnicode CMap (PDF Word/Google Docs/WPS).
    - Membaca operator teks Tj/TJ (literal & hex) serta perpindahan baris Tm/Td/TD/T*.
    - Mengekstrak gambar JPEG tertanam (/DCTDecode).
    """
    blocks = []
    warnings = []
    cmap = {}
    content_streams = []
    image_blocks = []

    for header_b, stream_b in _iter_pdf_streams(raw_bytes):
        if b"/Subtype /Image" in header_b or b"/Subtype/Image" in header_b:
            if b"/DCTDecode" in header_b and len(image_blocks) < 60:
                b64 = base64.b64encode(stream_b).decode("ascii")
                image_blocks.append({"type": "image", "dataUrl": f"data:image/jpeg;base64,{b64}"})
            continue

        content = stream_b
        if b"/FlateDecode" in header_b or b"/Fl" in header_b:
            try:
                content = zlib.decompress(stream_b)
            except Exception:
                try:
                    content = zlib.decompress(stream_b, -zlib.MAX_WBITS)
                except Exception:
                    continue

        if b"beginbfchar" in content or b"beginbfrange" in content:
            _parse_tounicode_cmap(content.decode("latin-1", errors="ignore"), cmap)
        elif b"BT" in content or b"Tj" in content or b"TJ" in content:
            content_streams.append(content.decode("latin-1", errors="ignore"))

    for text_str in content_streams:
        for tm in re.findall(r"BT(.*?)ET", text_str, re.S):
            line_buf = []
            tokens = re.findall(
                r"\(([^()\\]*(?:\\.[^()\\]*)*)\)|<([0-9A-Fa-f\s]+)>|(T\*|Td|TD|Tm|'|\"|-?\d+(?:\.\d+)?)",
                tm,
            )
            num_stack = []
            for lit_s, hex_s, op_s in tokens:
                if lit_s != "":
                    line_buf.append(_decode_pdf_literal(lit_s))
                    num_stack.clear()
                elif hex_s != "":
                    decoded_h = _decode_pdf_hex(hex_s, cmap)
                    if decoded_h:
                        line_buf.append(decoded_h)
                    num_stack.clear()
                elif op_s in ("T*", "Td", "TD", "Tm", "'", '"'):
                    dy = 0.0
                    if op_s in ("Td", "TD") and len(num_stack) >= 2:
                        try:
                            dy = abs(float(num_stack[-1]))
                        except Exception:
                            dy = 1.0
                    elif op_s == "Tm":
                        dy = 1.0
                    elif op_s in ("T*", "'", '"'):
                        dy = 1.0
                    num_stack.clear()
                    if dy > 0.5 or op_s in ("T*", "Tm", "'", '"'):
                        joined = "".join(line_buf).strip()
                        if joined:
                            blocks.append({"type": "text", "text": joined})
                        line_buf = []
                    elif line_buf and not line_buf[-1].endswith(" "):
                        line_buf.append(" ")
                else:
                    num_stack.append(op_s)
                    if len(num_stack) > 8:
                        num_stack.pop(0)
            tail = "".join(line_buf).strip()
            if tail:
                blocks.append({"type": "text", "text": tail})

    blocks.extend(image_blocks)

    if not blocks:
        warnings.append(
            "PDF ini berisi gambar scan atau font khusus tanpa teks. Disarankan salin teks soal ke Impor Banyak Soal atau gunakan Word (.docx) / Teks (.txt) agar terbaca sempurna."
        )
    return blocks, warnings


def _extract_rtf_blocks(raw_bytes: bytes) -> list:
    txt = raw_bytes.decode("latin-1", errors="ignore")
    txt = re.sub(r"\{\\\*[^{}]*\}", "", txt)
    txt = re.sub(r"\{\\(?:fonttbl|colortbl|stylesheet|info|pict|object)[^{}]*(?:\{[^{}]*\}[^{}]*)*\}", "", txt, flags=re.I)
    txt = txt.replace("\\par", "\n").replace("\\line", "\n").replace("\\tab", " ")
    txt = re.sub(r"\\'([0-9a-fA-F]{2})", lambda m: bytes.fromhex(m.group(1)).decode("cp1252", errors="ignore"), txt)
    txt = re.sub(r"\\[a-zA-Z]+-?\d*\s?", "", txt)
    txt = txt.replace("{", "").replace("}", "")
    return [{"type": "text", "text": ln.strip()} for ln in txt.splitlines() if ln.strip()]


def _extract_legacy_doc_blocks(raw_bytes: bytes) -> tuple:
    """Ekstraktor teks dasar untuk file Word .doc lama (OLE2 biner)."""
    lines = []
    # Ekstrak potongan teks UTF-16LE (standar internal Microsoft Word .doc)
    utf16_chunks = re.findall(rb"(?:[\x20-\x7e\n\r\t]\x00){4,}", raw_bytes)
    for ch in utf16_chunks:
        try:
            decoded = ch.decode("utf-16-le", errors="ignore")
            for ln in re.split(r"[\r\n\x07\x0b\x0c]+", decoded):
                s = ln.strip()
                if len(s) >= 2:
                    lines.append(s)
        except Exception:
            pass
    if len(lines) < 3:
        ascii_chunks = re.findall(rb"[\x20-\x7e\r\n]{6,}", raw_bytes)
        for ch in ascii_chunks:
            decoded = ch.decode("cp1252", errors="ignore")
            for ln in re.split(r"[\r\n]+", decoded):
                s = ln.strip()
                if len(s) >= 2 and not re.match(r"^(?:Microsoft|Root Entry|WordDocument|CompObj|\d+Table)$", s, re.I):
                    lines.append(s)
    blocks = [{"type": "text", "text": ln} for ln in lines]
    warnings = []
    if not blocks:
        warnings.append("File .doc lama terenkripsi/tidak mengandung teks terbaca. Simpan ulang sebagai .docx, .pdf, atau .txt lalu unggah kembali.")
    return blocks, warnings


def _parse_csv_questions(text: str) -> tuple:
    reader = csv.reader(io.StringIO(text))
    rows = [r for r in reader if any(cell.strip() for cell in r)]
    if not rows:
        return [], ["File CSV kosong."]

    start_idx = 0
    header_low = [c.strip().lower() for c in rows[0]]
    if any(k in " ".join(header_low) for k in ("soal", "pertanyaan", "opsi", "pilihan", "kunci")):
        start_idx = 1

    questions = []
    for row in rows[start_idx:]:
        if len(row) < 5:
            continue
        q_text = row[0].strip()
        opts = [c.strip() for c in row[1:5] if c.strip()]
        if not q_text or len(opts) < 2:
            continue
        raw_ans = row[5].strip().upper() if len(row) > 5 else "A"
        if raw_ans in OPT_INDEX:
            ans = OPT_INDEX[raw_ans]
        elif raw_ans.isdigit():
            ans = max(0, min(len(opts) - 1, int(raw_ans)))
        else:
            ans = 0
        imgs = []
        if len(row) > 6 and row[6].strip().startswith("data:image/"):
            imgs.append(row[6].strip())
        questions.append({"q": q_text, "options": opts, "answer": ans, "images": imgs})

    return questions, []


def parse_document_file(file_name: str, file_base64: str) -> dict:
    if not file_name or not file_base64:
        raise ValueError("Nama file dan isi file wajib dikirim.")

    if "," in file_base64 and file_base64.startswith("data:"):
        file_base64 = file_base64.split(",", 1)[1]

    try:
        raw_bytes = base64.b64decode(file_base64)
    except Exception as exc:
        raise ValueError(f"File base64 tidak valid: {exc}")

    ext = _detect_format(file_name, raw_bytes)
    warnings = []

    if ext == ".docx":
        blocks, doc_warnings = _extract_docx_blocks(raw_bytes)
        warnings.extend(doc_warnings)
        questions, parse_warnings = _parse_blocks_to_questions(blocks)
        warnings.extend(parse_warnings)
        return {"questions": questions, "warnings": warnings}

    if ext == ".doc":
        blocks, doc_warnings = _extract_legacy_doc_blocks(raw_bytes)
        warnings.extend(doc_warnings)
        questions, parse_warnings = _parse_blocks_to_questions(blocks)
        warnings.extend(parse_warnings)
        return {"questions": questions, "warnings": warnings}

    if ext == ".rtf":
        blocks = _extract_rtf_blocks(raw_bytes)
        questions, parse_warnings = _parse_blocks_to_questions(blocks)
        warnings.extend(parse_warnings)
        return {"questions": questions, "warnings": warnings}

    if ext in (".html", ".htm"):
        text = raw_bytes.decode("utf-8", errors="replace")
        extractor = _HTMLBlockExtractor()
        extractor.feed(text)
        extractor.close()
        questions, parse_warnings = _parse_blocks_to_questions(extractor.blocks)
        warnings.extend(parse_warnings)
        return {"questions": questions, "warnings": warnings}

    if ext == ".json":
        data = json.loads(raw_bytes.decode("utf-8", errors="replace"))
        arr = data.get("questions") if isinstance(data, dict) else data
        if not isinstance(arr, list):
            raise ValueError("Format JSON harus berupa array soal.")
        questions = []
        for item in arr:
            if not isinstance(item, dict):
                continue
            qt = str(item.get("q") or "").strip()
            opts = [str(o).strip() for o in (item.get("options") or []) if str(o).strip()]
            ans = int(item.get("answer", 0)) if str(item.get("answer", "")).lstrip("-").isdigit() else 0
            imgs = item.get("images") if isinstance(item.get("images"), list) else []
            if item.get("image") and not imgs:
                imgs = [str(item.get("image"))]
            if qt and len(opts) >= 2:
                questions.append({
                    "q": qt,
                    "options": opts[:5],
                    "answer": max(0, min(len(opts) - 1, ans)),
                    "images": [str(u) for u in imgs if str(u).startswith("data:image/")][:4],
                })
        return {"questions": questions, "warnings": warnings}

    if ext == ".csv":
        text = raw_bytes.decode("utf-8", errors="replace")
        questions, csv_warnings = _parse_csv_questions(text)
        warnings.extend(csv_warnings)
        return {"questions": questions, "warnings": warnings}

    if ext == ".pdf":
        blocks, pdf_warnings = _extract_pdf_blocks(raw_bytes)
        warnings.extend(pdf_warnings)
        questions, parse_warnings = _parse_blocks_to_questions(blocks)
        warnings.extend(parse_warnings)
        return {"questions": questions, "warnings": warnings}

    if ext in (".txt", ".md"):
        text = raw_bytes.decode("utf-8", errors="replace")
        blocks = [{"type": "text", "text": ln.strip()} for ln in text.splitlines() if ln.strip()]
        questions, parse_warnings = _parse_blocks_to_questions(blocks)
        warnings.extend(parse_warnings)
        return {"questions": questions, "warnings": warnings}

    raise ValueError(
        f"Format file '{ext}' belum didukung. Gunakan file Word (.docx), Teks (.txt), HTML (.html), CSV (.csv), JSON (.json), atau PDF (.pdf)."
    )
