// tema terang/gelap, dipanggil di head biar nggak kedip pas buka
(function () {
  var KEY = 'vpsacc_theme';
  var COLOR = { light: '#f4f4f4', dark: '#0a0a0a' };
  var systemTheme = window.matchMedia('(prefers-color-scheme: dark)');

  function get() {
    try {
      var v = localStorage.getItem(KEY);
      return v === 'light' || v === 'dark' ? v : 'auto';
    } catch (e) { return 'auto'; }
  }

  function paint(mode) {
    var root = document.documentElement;
    var effective = mode === 'auto' ? (systemTheme.matches ? 'dark' : 'light') : mode;
    root.setAttribute('data-theme', effective);
    // warna status bar browser ikut tema pilihan
    var metas = document.querySelectorAll('meta[name="theme-color"]');
    for (var i = 0; i < metas.length; i++) {
      var m = metas[i];
      if (!m.getAttribute('data-orig')) m.setAttribute('data-orig', m.getAttribute('content'));
      m.setAttribute('content', COLOR[effective]);
    }
  }

  function set(mode) {
    try {
      if (mode === 'auto') localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, mode);
    } catch (e) { /* abaikan */ }
    paint(mode);
  }

  window.vpsTheme = { get: get, set: set };
  systemTheme.addEventListener('change', function () {
    if (get() === 'auto') paint('auto');
  });
  paint(get());
})();
