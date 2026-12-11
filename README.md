# Aplikasi Ujian SAS SMP Anti-Curang (Kelas 7, 8, & 9)

Aplikasi CBT (Computer-Based Test) untuk **Sumatif Akhir Semester (SAS) SMP** kelas **7, 8, dan 9** yang mencakup **11 mata pelajaran lengkap** dengan sistem keamanan anti-curang terpadu.

## Fitur Utama

1. **Kelas 7, 8, & 9 — Semua Mata Pelajaran (11 Mapel per Kelas):**
   - Pendidikan Agama & Budi Pekerti (PABP)
   - Pendidikan Pancasila (PPKn)
   - Bahasa Indonesia
   - Matematika
   - Ilmu Pengetahuan Alam (IPA)
   - Ilmu Pengetahuan Sosial (IPS)
   - Bahasa Inggris
   - Pendidikan Jasmani, Olahraga, & Kesehatan (PJOK)
   - Informatika
   - Seni Budaya & Prakarya
   - Bahasa Daerah (Muatan Lokal)

2. **Penguncian Ujian Berurutan (1 Ujian Aktif):**
   - Siswa memilih dan mengerjakan **1 ujian** terlebih dahulu.
   - Selama ujian tersebut belum disubmit, **semua mata pelajaran lain otomatis terkunci**.
   - Setelah ujian pertama disubmit, kunci mata pelajaran lain otomatis terbuka.

3. **Kamera Anti-Curang (Deteksi Pergerakan Real-Time):**
   - Memantau siswa melalui webcam secara langsung.
   - Mendeteksi pergerakan berlebihan/mencurigakan, gerakan menoleh ke samping, wajah menghilang dari frame, kamera tertutup, atau terdeteksi lebih dari 1 orang.
   - Membunyikan bip peringatan serta menyimpan bukti foto (snapshot) ke log pengawas.

4. **Alarm & Batas Maksimal 3x Keluar Ujian:**
   - Setiap keluar dari web ujian (berpindah tab, minimize, pindah aplikasi, atau keluar fullscreen), **alarm sirine langsung berbunyi keras**.
   - Siswa memiliki batas **3 kali** keluar dari ujian (peringatan 1/3, 2/3, 3/3).
   - **Melebihi 3 kali keluar** (pelanggaran keluar ke-4), **jawaban langsung tersubmit secara otomatis**.

5. **Jadwal Harian SAS (Penguncian Mapel Hari Berikutnya):**
   - Secara default Hari 1 (Senin) membuka **Bahasa Indonesia** dan **IPA**, sementara mapel hari Selasa–Sabtu terkunci otomatis. Pengawas dapat mengubah hari aktif dan pemetaan jadwal tiap mapel di Panel Pengawas.

6. **Sistem Berlangganan Berbayar (Rp 100.000 / Bulan):**
   - Pengunjung wajib memiliki langganan aktif (**Rp 100.000 / 30 hari**) sebelum dapat mengakses bank soal dan fitur ujian.
   - Pembeli dapat membuat tagihan (invoice), mengirim konfirmasi pembayaran, atau memasukkan **Kode Lisensi** (`SAS-XXXX-XXXX-XXXX`) yang diberikan oleh pengelola.

7. **Panel Pengawas (Guru):**
   - PIN Default Demo: `123456`.
   - Menampilkan rekap nilai, pengaturan jadwal harian SAS, jumlah keluar web, jumlah deteksi gerakan kamera, foto bukti pelanggaran kamera, dan ekspor CSV.

## Cara Menjalankan

Jalankan perintah berikut di terminal dari folder proyek:

```bash
python3 server.py 8080
```

Lalu buka browser (disarankan Google Chrome / Microsoft Edge) ke alamat:
`http://localhost:8080`
