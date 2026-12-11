/**
 * Daftar hari jadwal SAS SMP (Hari 1 s.d. Hari 6) dan seluruh mata pelajaran SMP (Kelas 7, 8, 9).
 * Contoh default:
 * - Hari 1 (Senin): Bahasa Indonesia & IPA
 * - Hari 2 (Selasa) dst.: Terkunci hingga harinya tiba / dibuka oleh pengawas
 */
window.SAS_DAYS = [
  { day: 1, label: 'Hari 1 — Senin', shortLabel: 'Senin' },
  { day: 2, label: 'Hari 2 — Selasa', shortLabel: 'Selasa' },
  { day: 3, label: 'Hari 3 — Rabu', shortLabel: 'Rabu' },
  { day: 4, label: 'Hari 4 — Kamis', shortLabel: 'Kamis' },
  { day: 5, label: 'Hari 5 — Jumat', shortLabel: 'Jumat' },
  { day: 6, label: 'Hari 6 — Sabtu', shortLabel: 'Sabtu' }
];

window.SAS_SUBJECTS = [
  {
    id: 'pabp',
    name: 'Pendidikan Agama & Budi Pekerti',
    shortName: 'PABP',
    code: 'AGM',
    defaultDay: 2,
    durationMinutes: 45,
    color: '#059669',
    icon: '🕌',
    description: 'Akhlak mulia, keimanan, ibadah, dan toleransi beragama'
  },
  {
    id: 'ppkn',
    name: 'Pendidikan Pancasila',
    shortName: 'PPKn',
    code: 'PKN',
    defaultDay: 4,
    durationMinutes: 45,
    color: '#dc2626',
    icon: '🇮🇩',
    description: 'Pancasila, UUD 1945, norma hukum, dan kebinekaan'
  },
  {
    id: 'bindo',
    name: 'Bahasa Indonesia',
    shortName: 'B. Indonesia',
    code: 'BIN',
    defaultDay: 1,
    durationMinutes: 60,
    color: '#2563eb',
    icon: '📖',
    description: 'Teks deskripsi, narasi, eksposisi, argumentasi, dan sastra'
  },
  {
    id: 'matematika',
    name: 'Matematika',
    shortName: 'Matematika',
    code: 'MTK',
    defaultDay: 2,
    durationMinutes: 60,
    color: '#7c3aed',
    icon: '📐',
    description: 'Bilangan, aljabar, geometri, fungsi, dan statistika'
  },
  {
    id: 'ipa',
    name: 'Ilmu Pengetahuan Alam (IPA)',
    shortName: 'IPA',
    code: 'IPA',
    defaultDay: 1,
    durationMinutes: 60,
    color: '#0d9488',
    icon: '🔬',
    description: 'Fisika, biologi, kimia dasar, dan fenomena alam'
  },
  {
    id: 'ips',
    name: 'Ilmu Pengetahuan Sosial (IPS)',
    shortName: 'IPS',
    code: 'IPS',
    defaultDay: 3,
    durationMinutes: 45,
    color: '#d97706',
    icon: '🌍',
    description: 'Geografi, sejarah, ekonomi, dan interaksi sosial'
  },
  {
    id: 'binggris',
    name: 'Bahasa Inggris',
    shortName: 'B. Inggris',
    code: 'ENG',
    defaultDay: 3,
    durationMinutes: 60,
    color: '#0284c7',
    icon: '🌐',
    description: 'Reading comprehension, grammar, and functional texts'
  },
  {
    id: 'pjok',
    name: 'Pendidikan Jasmani & Kesehatan',
    shortName: 'PJOK',
    code: 'PJK',
    defaultDay: 5,
    durationMinutes: 40,
    color: '#ea580c',
    icon: '⚽',
    description: 'Kebugaran jasmani, permainan bola, atletik, dan kesehatan'
  },
  {
    id: 'informatika',
    name: 'Informatika',
    shortName: 'Informatika',
    code: 'INF',
    defaultDay: 4,
    durationMinutes: 45,
    color: '#4f46e5',
    icon: '💻',
    description: 'Berpikir komputasional, algoritma, jaringan, dan literasi digital'
  },
  {
    id: 'seni',
    name: 'Seni Budaya & Prakarya',
    shortName: 'Seni & Prakarya',
    code: 'SBP',
    defaultDay: 5,
    durationMinutes: 40,
    color: '#db2777',
    icon: '🎨',
    description: 'Seni rupa, musik, tari, teater, dan kerajinan prakarya'
  },
  {
    id: 'b_daerah',
    name: 'Bahasa Daerah (Muatan Lokal)',
    shortName: 'B. Daerah',
    code: 'BDA',
    defaultDay: 6,
    durationMinutes: 40,
    color: '#65a30d',
    icon: '🏛️',
    description: 'Unggah-ungguh basa, aksara daerah, dan sastra lokal'
  }
];
