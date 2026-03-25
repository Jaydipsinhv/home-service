/**
 * Widget Loader Script
 * Bootstraps the voice widget on the target website
 */

/**
 * Generate the loader script
 * @param {string} host - API host URL
 * @returns {string} - Loader JavaScript code
 */
export function getLoaderScript(host) {
  return `
(function() {
  var script = document.currentScript;
  var key = script.getAttribute('data-key');
  if (!key) {
    return;
  }

  var baseUrl = '${host}';

  // Load widget config
  fetch(baseUrl + '/widget/config/' + key)
    .then(function(res) { return res.json(); })
    .then(function(config) {
      if (config.error) {
        return;
      }

      // Create widget container
      var container = document.createElement('div');
      container.id = 'voice-widget-container';
      document.body.appendChild(container);

      // Load main widget script
      var widgetScript = document.createElement('script');
      widgetScript.src = baseUrl + '/widget/widget.js';
      widgetScript.onload = function() {
        if (window.VoiceWidget) {
          window.VoiceWidget.init({
            key: key,
            baseUrl: baseUrl,
            config: config
          });
        }
      };
      document.head.appendChild(widgetScript);
    })
    .catch(function() {
      // Silent fail - widget won't initialize
    });
})();
`.trim();
}
