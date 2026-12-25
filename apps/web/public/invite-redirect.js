(function () {
  var p = new URLSearchParams(location.search);
  var c = (p.get('c') || p.get('code') || '').trim();
  location.replace(c ? '/invite/' + encodeURIComponent(c) : '/');
})();
