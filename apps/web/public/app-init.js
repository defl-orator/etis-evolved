(function () {
  var ua = navigator.userAgent || '';
  var isPhone =
    (window.matchMedia &&
      window.matchMedia('(pointer: coarse)').matches &&
      window.matchMedia('(max-width: 960px)').matches) ||
    /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  if (/Android/i.test(ua)) {
    document.documentElement.classList.add('is-android-device');
  }
  if (
    /iPhone|iPad|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  ) {
    document.documentElement.classList.add('is-ios-device');
  }
  if (isPhone) {
    var meta = document.getElementById('etis-viewport-meta');
    if (meta) {
      meta.setAttribute(
        'content',
        'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover',
      );
    }
    document.documentElement.classList.add('is-mobile-device');
    document.addEventListener(
      'gesturestart',
      function (e) {
        e.preventDefault();
      },
      { passive: false },
    );
    document.addEventListener(
      'gesturechange',
      function (e) {
        e.preventDefault();
      },
      { passive: false },
    );
  }
  var activateAsyncFonts = function () {
    var fontLink = document.getElementById('etis-fonts-css');
    if (!fontLink) return;
    if (fontLink.sheet) {
      fontLink.media = 'all';
    } else {
      fontLink.addEventListener('load', function () {
        fontLink.media = 'all';
      });
    }
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', activateAsyncFonts);
  } else {
    activateAsyncFonts();
  }
})();
