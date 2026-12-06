(function () {
  var NAMESPACE = 'jeffrey-wei-yale-edu';
  var KEY = 'total';
  var SESSION_FLAG = 'vw-hit';

  function isBot() {
    return /bot|spider|crawler|monitor|preview|slurp|headless/i.test(navigator.userAgent);
  }

  // Counts the visit without displaying it. Read the running total at:
  // https://abacus.jasoncameron.dev/get/jeffrey-wei-yale-edu/total
  function count() {
    if (isBot() || sessionStorage.getItem(SESSION_FLAG)) return;
    fetch('https://abacus.jasoncameron.dev/hit/' + NAMESPACE + '/' + KEY)
      .then(function () { sessionStorage.setItem(SESSION_FLAG, '1'); })
      .catch(function () {});
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', count);
  } else {
    count();
  }
})();
