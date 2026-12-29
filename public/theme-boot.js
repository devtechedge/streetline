(function () {
  try {
    var saved = window.localStorage.getItem('streetline_ui_theme');
    var theme = saved === 'light' ? 'light' : 'dark';
    var root = document.documentElement;
    root.dataset.theme = theme;
    root.classList.toggle('dark', theme === 'dark');
    root.classList.toggle('light', theme === 'light');
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'light' ? '#dce3ec' : '#0c0e12');
  } catch (e) {
    document.documentElement.dataset.theme = 'dark';
  }
})();
