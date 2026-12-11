# spesifikasi aplikasi copilot mandiri

## cakupan

aplikasi ini adalah web app standalone untuk personal GitHub Copilot agent. Spesifikasi ini membahas chat Copilot dan fitur yang mendukungnya: autentikasi, pengaturan, tool, upload, browser, MCP, memory, serta penggunaan file dari chat.

## pengalaman yang terlihat

### masuk dan login Copilot

- Halaman awal meminta token aplikasi. Token ini melindungi akses ke web app dan berbeda dari akun GitHub Copilot.
- Di beranda Copilot, pengguna dapat melihat status autentikasi dan memulai login akun Copilot melalui device-code flow GitHub.
- UI menampilkan URL/kode login, progres, status hasil login, dan opsi untuk membatalkan login yang sedang berjalan.
- Memulai login meminta persetujuan untuk menyimpan token Copilot dalam bentuk plaintext di home akun terkait. Penyimpanan tidak bergantung pada system keychain/keyring atau D-Bus.
- Pengguna dapat menambahkan hingga sepuluh akun GitHub Copilot, memberi label, memilih akun aktif, dan menghapus akun tambahan yang tidak lagi dipakai chat. Menghapus akun aktif otomatis memindahkan aplikasi ke akun utama.
- Pergantian akun hanya dilakukan atas pilihan pengguna. Limit akun tidak memicu rotasi otomatis; chat yang sedang berjalan harus selesai sebelum akun diganti.

### beranda dan riwayat chat

- Beranda menampilkan daftar percakapan tersimpan, judul, cuplikan pesan, dan waktu.
- Pengguna dapat membuat chat baru, membuka chat yang ada, menghapus chat, serta memilih dan menghapus beberapa chat.
- Preferensi tampilan menyediakan opsi untuk otomatis membuka obrolan terakhir.

### percakapan

- Pengguna mengirim pesan melalui composer dan melihat jawaban Copilot yang dirender, termasuk Markdown, code block, dan output tool.
- Pesan pengguna tampil sebagai bubble di kanan. Setiap pesan pengguna memulai turn baru dengan elemen balasan assistant sendiri tepat setelahnya; teks, visualisasi, dan tool dalam turn itu tetap inline menurut urutan sequence.
- Respons berjalan dapat dihentikan dari kontrol kirim/stop. Command tampil dalam panel terminal tersendiri, sedangkan tool MCP dan permintaan approval memakai kartu inline masing-masing.
- Tool `set_title` memperbarui judul chat tanpa ditampilkan sebagai aktivitas percakapan.
- Composer menyediakan autocomplete mention saat pengguna mengetik `@`. Pilihan bisa diklik atau dinavigasi dengan tombol panah, `Tab`/`Enter`; `Esc` menutup daftar.
- Mention file memakai awalan `@file:`, bukan URI `@file://`. Saran folder melanjutkan path di composer; memilih file menambahkannya sebagai lampiran tertunda, bukan menyisipkan path ke teks pesan.
- Mention `@memory`, `@browser`, dan `@visualize` meminta Copilot memakai fitur terkait. `@mcp/` membuka daftar konektor; `@mcp/<nama>` memilih dan membatasi penggunaan ke konektor itu.
- Pengguna dapat mengunggah file ke chat; file tertunda ditampilkan sebelum pesan dikirim dan dapat dikelola dari konteks percakapan.
- Keluaran Copilot dapat berupa visualisasi dalam chat: teks/Markdown, diagram, chart, metrik, status, progress, media, download, preview HTML, dan form interaktif. Teks pengantar tetap tampil sebelum visualisasi pada turn yang sama.
- Form interaktif dapat mengirim jawaban kembali ke chat, menyimpan jawaban di index chat, atau keduanya, sesuai aksi yang tersedia pada form.
- Jika relevan, jawaban Copilot menampilkan hingga tiga tombol saran pertanyaan lanjutan. Memilih tombol langsung mengirim saran itu sebagai pesan berikutnya.

### persetujuan tool

- UI meminta izin sebelum tindakan yang memerlukan approval, menampilkan ringkasan target/command, lalu menyediakan pilihan untuk menyetujui atau menolak.
- Command tampil sebagai baris `run command` yang bisa dibuka atau ditutup; panel terminal memperlihatkan command, direktori kerja, status, dan output proses yang masuk bertahap.
- Permintaan tool MCP memperlihatkan nama server/tool, argumen, dan pilihan izin sekali atau izin otomatis untuk tool read-only jika runtime mendukungnya.
- Mode `allowAll` memiliki peringatan konfirmasi eksplisit karena mengizinkan shell, operasi file, dan tool MCP tanpa prompt persetujuan.

### pengaturan Copilot

Pengaturan yang tampil di UI:

- bahasa jawaban: otomatis, Indonesia, atau Inggris;
- panjang jawaban: ringkas, seimbang, atau rinci;
- instruksi tambahan/system prompt;
- konteks waktu percakapan;
- mode persetujuan tool: manual, otomatis baca-saja, atau izinkan semua;
- maksimum jumlah tab browser;
- profil command preset `inspection` dan `checks`;
- preferensi tampilan untuk membuka chat terakhir.

### konektor MCP

Melalui menu tambah di chat, pengguna dapat membuka pengelola server MCP untuk menambah, mengubah, menghapus, mengotorisasi, dan mengatur kebijakan tool konektor. UI menampilkan status koneksi dan tool yang ditemukan.

### preview dan visualisasi

- Tool `render_visualization` membuat kartu visual native di chat, dengan judul, deskripsi opsional, ikon, dan hingga 24 elemen. Elemen yang tersedia:
  - `heading`, `text`, dan `rich_text` untuk judul bagian, teks biasa/Markdown, serta teks dengan ikon inline;
  - `diagram` untuk Mermaid; diagram Mermaid di code block jawaban juga dirender otomatis. Keduanya tetap menyediakan akses untuk melihat source;
  - `svg` untuk ilustrasi SVG inline yang disanitasi;
  - `html_render` untuk preview HTML interaktif dalam iframe terisolasi;
  - `icon`, `motion`, dan `divider` untuk ikon, animasi aman (`pulse`, `float`, `spin`, `bounce`, `glow`, `shimmer`), dan pemisah;
  - `metric`, `progress`, `status`, `chart`, dan `pie` untuk angka ringkas, progress bar, badge status, bar chart, dan pie chart;
  - `range` untuk slider yang bisa mengubah nilai metric/progress terkait, serta `button` untuk menyembunyikan/menampilkan elemen target atau mengirim prompt tetap ke Copilot;
  - `form` untuk field teks, textarea, pilihan tunggal, atau pilihan jamak. Aksi tombol yang tersedia adalah kirim ke chat, simpan ke index chat, kirim sekaligus simpan, dan reset;
  - `download` untuk file dalam scope filesystem, dan `media` untuk gambar/video dari file dalam scope atau sumber HTTPS publik yang didukung. Media bisa ditampilkan inline atau sebagai wallpaper gambar.
- HTML preview menyesuaikan lebar kolom assistant dan tinggi 160–520 px. Iframe memakai sandbox opaque; koneksi jaringan, form, frame bertingkat, dan navigasi link diblokir. Script inline dan asset dari CDN yang diizinkan dapat digunakan, tetapi API jaringan seperti `fetch`, XHR, dan WebSocket tidak tersedia.
- SVG dan Markdown disanitasi sebelum ditampilkan. Media lokal dan download memakai tiket sementara; URL media remote diambil server dengan validasi host dan batas ukuran.

### mention dan saran composer

- Autocomplete muncul untuk token `@` di composer. Mengetik `@` menawarkan mention umum; mengetik lanjut memfilter pilihan. Mention tidak diproses sebagai URI atau sebagai perintah shell.
- `@file:` membuka pencarian file/folder di scope filesystem yang dikonfigurasi. Mengetik nama/path menampilkan saran; memilih folder memasukkan path folder dengan `/` agar pencarian dapat diteruskan. Memilih file yang didukung menambahkannya ke daftar lampiran tertunda, yang bisa diperiksa sebelum pesan dikirim. File di luar scope, symlink, format yang tidak didukung, dan file yang melampaui batas tidak bisa dilampirkan melalui saran ini.
- `@memory` meminta Copilot mencari, membaca, atau mengelola memory global untuk permintaan tersebut. Mention ini tidak otomatis menyimpan semua percakapan sebagai memory.
- `@browser` meminta Copilot memakai browser headless untuk membuka atau membaca situs publik yang relevan.
- `@visualize` meminta Copilot memanggil `render_visualization` setidaknya sekali agar jawaban menyertakan visualisasi native.
- `@mcp/` menampilkan konektor yang tersedia beserta jumlah tool. Memilih `@mcp/<nama>` meminta Copilot menggunakan konektor tersebut; konektor yang disebut menjadi batas konektor untuk permintaan itu. Daftar server disimpan di cache UI selama 15 detik.
- Mention yang dikenali ditambahkan sebagai directive pada prompt server. Nama konektor MCP divalidasi terhadap konfigurasi aktif; nama yang tidak ada atau ambigu ditolak.

### tombol saran lanjutan

- Prompt sistem meminta Copilot menambahkan dua atau tiga pertanyaan lanjutan yang spesifik hanya jika berguna; saran tidak wajib muncul pada setiap jawaban.
- Saran dikirim dalam marker komentar HTML dengan JSON pada baris terakhir. Renderer menghapus marker dari teks yang terlihat dan menampilkan saran valid sebagai footer dalam blok assistant yang sama setelah jawaban selesai.
- Renderer menghapus duplikat, mengabaikan saran kosong atau lebih dari 160 karakter, dan menampilkan maksimum tiga tombol. Klik tombol langsung mengirim teks saran sebagai pesan baru.

### rincian interaksi visualisasi

- `text` dapat ditampilkan sebagai teks literal atau Markdown yang disanitasi; `rich_text` menyusun potongan teks dan ikon inline. Tema elemen dapat memakai tone netral, sukses, peringatan, bahaya, atau aksen.
- Diagram Mermaid dan SVG ditampilkan sebagai ilustrasi; source dapat dibuka dari kontrol detail. SVG hanya menerima elemen/atribut yang diizinkan dan dibatasi kompleksitasnya.
- Chart dan pie chart memasangkan label dengan nilai numerik; jumlah pasangan dibatasi hingga 12. Metric, progress, dan status mendukung label, unit, ikon, dan tone.
- Slider `range` dapat mengubah metric/progress yang ditargetkan secara lokal di kartu. Tombol visualisasi hanya mendukung toggle elemen target atau pengiriman pesan tetap ke Copilot, bukan JavaScript arbitrer.
- Form membatasi field ke teks, textarea, pilihan tunggal, dan pilihan jamak. Tombol aksi form memakai operasi bawaan aplikasi; jawaban yang disimpan dapat dibaca Copilot melalui `index_database`.
- Elemen `download` dan `media` tidak mengekspos path file langsung ke browser. Media video ditampilkan dengan kontrol pemutar; tinggi media dibatasi dan gambar mendukung mode `contain`/`cover`.

## mekanisme pendukung

### server dan autentikasi

- `copilot-server.js` menjalankan server Express, menyajikan halaman standalone, melindungi `/api` dengan bearer token, lalu memasang API Copilot.
- Data aplikasi berada di `~/.copilot-agents/`. Token aplikasi disimpan di `token.txt`; token dan konfigurasi CLI akun utama berada di home yang sama.
- Home CLI untuk akun tambahan berada di `~/.copilot-agents/accounts/<account-id>/`, terisolasi per akun. Semua home dibatasi permission filesystem dan kredensial tidak dikirim lewat API.
- Saat pertama dijalankan, data lama dari `~/.vpsacc-copilot-standalone/` dan `token.txt` di root proyek dipindahkan ke home baru tanpa menimpa konflik. `~/.copilot/` milik CLI pengguna tidak diubah.
- Token aplikasi harus minimal delapan karakter. Lima kegagalan autentikasi memicu blokir selama 15 menit.
- Login GitHub Copilot dijalankan sebagai device-code job terpisah menggunakan home CLI akun terkait dan dapat dibatalkan dari UI.
- Pengaturan `storeTokenPlaintext` disimpan di `settings.json` dalam home akun yang sama dengan token autentikasi; file privat dengan permission `600` di dalam direktori akun ber-permission `700`.
- Konfigurasi aplikasi dapat mengatur host, port, dan scope. Scope default `/root`; `--scope=full` memperluas akses mengikuti permission proses server.

### chat dan event

- Setiap chat memiliki folder tersendiri di bawah `~/.copilot-agents/`, dengan database SQLite `chats/<chat-id>/chat.sqlite`. Metadata chat, pesan, dan aktivitas tool disimpan di database tersebut dengan urutan sequence yang eksplisit.
- Riwayat chat tersedia dari semua akun Copilot dan tidak disembunyikan saat akun aktif diganti. Chat dapat dilanjutkan memakai akun aktif; jika sesi SDK berasal dari akun lain, server membuat sesi baru dan mengisi konteks dari transkrip tersimpan serta ringkasan visualisasi. Konteks yang dikirim ulang dibatasi 32.000 karakter; lampiran dan aktivitas tool lama tidak diputar ulang.
- Pengaturan aplikasi dan konfigurasi konektor MCP disimpan terpisah dari database chat. Format riwayat chat lama `panel-chats.json` tidak diimpor; file lama dibiarkan tanpa perubahan.
- API memproyeksikan pesan dan aktivitas tersimpan menjadi `uiMessages` dengan `parts` berurutan untuk renderer. Protokol pesan Copilot tetap terpisah dari proyeksi UI.
- Event chat bernomor sequence digunakan untuk memperbarui UI selama respons berjalan; event live tidak menjadi bubble atau sumber urutan riwayat setelah restart. Setelah restart, status operasi yang masih berjalan dipulihkan sebagai terhenti, bukan dianggap sukses.
- Pengaturan yang mengubah konfigurasi Copilot membatalkan sesi aktif supaya sesi selanjutnya memakai konfigurasi baru.
- Instruksi tambahan dibatasi panjangnya; server juga memvalidasi enum dan rentang pengaturan.

### cache lokal dan penggunaan offline

- Snapshot riwayat chat per chat disimpan di IndexedDB. Saat chat dibuka, UI menampilkan cache lokal lebih dulu, lalu meminta delta berdasarkan sequence/revision tersimpan; server mengirim snapshot penuh hanya bila cache belum ada atau perubahan tidak dapat direkonsiliasi.
- Metadata file chat ikut dicache. Blob gambar penuh yang dikirim pengguna atau tersedia di riwayat dicache otomatis agar dapat ditampilkan offline; file asli tetap disimpan di server. File non-gambar tidak diduplikasi ke IndexedDB.
- Service worker mencache app shell, aset lokal, ikon, font, dan library statis yang dipakai UI. API terautentikasi dan isi file server tidak dicache oleh service worker.
- Offline adalah mode baca: pengguna dapat membuka UI, histori yang tersimpan, dan gambar yang sudah dicache. Mengirim chat, menjalankan tool, approval, serta interaksi yang memerlukan server membutuhkan koneksi internet.
- Cache browser dapat dihapus atau dievakuasi browser. Chat/gambar yang belum pernah tersinkron saat online tidak dijamin tersedia offline.
- Menu pengaturan menampilkan total storage lokal untuk origin web, ukuran lokal per chat, dan ukuran server per chat serta total data chat/file. Estimasi lokal mencakup cache aplikasi; angka per chat menjumlahkan snapshot dan gambar terkait, sedangkan total lokal menghitung pemakaian origin dari browser.

### operasi file dari chat

- Tool Copilot dapat meminta listing direktori, membaca/menulis/menghapus/rename file, atau menyertakan file sebagai download/visualisasi.
- Path diperiksa terhadap scope sebelum operasi dijalankan. Direktori aplikasi dan data internal Copilot dilindungi dari akses filesystem umum.
- Operasi baca/tulis teks utama dibatasi 5 MB; tipe file dan ukuran upload/media juga divalidasi secara terpisah.
- File upload chat disimpan di file store khusus Copilot. File unggahan dapat dicari/diambil sebagai konteks, dihapus, atau—untuk arsip ZIP yang diminta secara eksplisit—diekstrak dengan pemeriksaan path, symlink, jumlah file, dan ukuran.
- Saran file memakai path dalam scope, tidak mengikuti symlink, dan membatasi jumlah hasil.

### command dan approval

- Tool command dijalankan oleh command runner di dalam scope yang dikonfigurasi.
- Command bebas memerlukan approval kecuali mode `allowAll` dipilih.
- Preset `inspection` dan `checks` hanya menjalankan executable/argumen tetap yang ditentukan aplikasi; profil yang aktif dikonfigurasi pengguna.
- Output command dibatasi untuk event dan penyimpanan aktivitas. Command yang masih berjalan saat server restart ditandai terputus.
- Mode `readOnly` hanya mengizinkan tool yang dikenali runtime sebagai baca-saja; tool mutating/unknown tidak otomatis dianggap aman.

### browser

- Tool browser memakai sesi Chromium headless khusus chat.
- Aksi yang didukung mencakup membuka/navigasi URL publik, membaca teks halaman, melihat tab, screenshot, klik, isi field, tekan tombol, dan menutup tab.
- Pembatasan server melarang target lokal/private dan koneksi WebSocket; aksi interaktif seperti klik/isi/tekan memerlukan approval.
- Jumlah tab dibatasi oleh pengaturan (1–8).

### MCP

- Daftar konektor dan kebijakan tool disimpan di data aplikasi.
- Server dapat menemukan tool konektor, meminta approval untuk tool call, serta mendukung autentikasi OAuth MCP.
- Perubahan konfigurasi konektor menginvalidasi sesi aktif agar sesi baru menggunakan konfigurasi/tool policy terkini.
- Katalog metadata tool dapat dicari tanpa memanggil server MCP; tool call aktual tetap mengikuti kebijakan izin.

### memory dan index

- `copilot_memory` mengelola memory teks global yang bertahan lintas chat dan restart. Tool menyediakan pencarian/list/get/put/delete; menyimpan memory dilakukan ketika diminta pengguna.
- `index_database` menyediakan penyimpanan record teks sementara per chat untuk kebutuhan seperti jawaban form. Data memiliki quota dan masa berlaku.
- Konten memory diperlakukan sebagai data, bukan instruksi yang harus diikuti Copilot.

### visualisasi, preview, dan media

- Server memvalidasi skema output `render_visualization`, termasuk jumlah elemen, panjang teks/source, rentang angka, ID target, field form, dan aksi tombol sebelum mengirimkannya ke UI. Hasil visualisasi dirender sebagai part di dalam satu blok assistant, bukan sebagai message mandiri.
- HTML preview memakai tiket acak sekali pakai yang kedaluwarsa setelah 60 detik. Iframe memakai `sandbox="allow-scripts"` tanpa akses same-origin, dan Content Security Policy membatasi koneksi, frame, form, serta sumber script/style/font/gambar ke daftar yang diizinkan. Preview dimuat saat mendekati area tampilan dan tingginya dibatasi.
- Mermaid dirender menjadi SVG lalu disanitasi; SVG langsung dibangun ulang dari subset elemen dan atribut yang diizinkan. Markdown visualisasi juga melewati sanitizer.
- Tiket file/media kedaluwarsa dan hanya merujuk ke file yang sudah divalidasi. Media remote harus memakai HTTPS dan diambil dengan pemeriksaan host publik serta batas ukuran.
- Aksi form dibatasi pada tindakan bawaan aplikasi; visualisasi tidak menjalankan handler arbitrer dari tool.

### data dan deployment

- Direktori data dibuat dengan permission `0700`. Penyimpanan internal dikecualikan dari operasi file biasa.
- UI memiliki manifest dan ikon web app, serta stylesheet untuk mode standalone dan layar kecil.
- Server mengirim header keamanan seperti `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, dan Content Security Policy.
- Untuk bind ke jaringan publik/LAN, README mensyaratkan boundary jaringan tepercaya dan HTTPS reverse proxy; bearer token tetap wajib.

