(function () {
  'use strict';

  var CONFIG_URL = 'config/affiliation-styles.json';

  function span(cls, text) {
    return '<span class="' + cls + '" data-style="' + cls + '">' + text + '</span>';
  }

  var SAMPLES = {
    full: span('department', 'Department of Computer Science') + ', ' + span('institution', 'Anna University') + ', ' +
          span('city', 'Chennai') + ', ' + span('country', 'India'),
    plain: 'Department of Computer Science, Anna University, Chennai, India',
    dupcountry: span('department', 'Department of Computer Science') + ', ' + span('institution', 'Anna University') + ', ' +
          span('country', 'Tamil Nadu') + ', ' + span('country', 'India'),
    wrongorder: span('country', 'India') + ', ' + span('city', 'Chennai') + ', ' + span('institution', 'Anna University') + ', ' +
          span('department', 'Department of Computer Science'),
    legacy: '<span class="institution">Anna University</span>, <span class="city">Chennai</span>, <span class="country">India</span>'
  };

  var savedHtml = SAMPLES.full;
  var editor = null;
  var configPromise = null;

  var dialog = document.getElementById('AddEditAffiliationDialog');
  var textarea = document.getElementById('aff_active_editor');
  var view = document.getElementById('aff_view');
  var codeBox = document.getElementById('aff_html');
  var clientSel = document.getElementById('client_sel');
  var note = document.getElementById('cfg_note');

  function getConfig() {
    if (!configPromise) {
      // fetch the JSON (works on a web server / Tomcat); fall back to the .js mirror on file://
      configPromise = AffiliationInlineEditorCK4.loadConfig(CONFIG_URL, window.AFFILIATION_STYLES_CONFIG);
    }
    return configPromise;
  }

  function render() {
    view.innerHTML = savedHtml;
    codeBox.textContent = savedHtml;
  }

  function showConfigNote() {
    getConfig().then(function (cfg) {
      var r = AffiliationInlineEditorCK4.resolveConfig(cfg, clientSel.value);
      var parts = [];
      for (var i = 0; i < r.styles.length; i++) {
        var s = r.styles[i];
        parts.push(s.label + (s.enabled ? '' : ' (off)') + ': ' + (s.allowMultiple ? 'multiple' : 'single') + (s.required ? ', required' : ''));
      }
      note.textContent = r.clientLabel + (r.usedFallback ? ' (fallback)' : '') + ' \u2192 ' + parts.join(' | ');
    });
  }

  function openDialog() {
    getConfig().then(function (cfg) {
      textarea.value = savedHtml;
      dialog.hidden = false;
      editor = new AffiliationInlineEditorCK4({
        target: textarea,
        config: cfg,
        client: clientSel.value,
        onChange: function (html) { /* live hook, runs on every edit */ }
      });
    });
  }

  function closeDialog() {
    if (editor) { editor.destroy(); editor = null; }   // always destroy, or reopening can conflict
    dialog.hidden = true;
  }

  document.getElementById('btn_edit').addEventListener('click', openDialog);

  document.getElementById('btn_update').addEventListener('click', function () {
    if (!editor) { return; }
    editor.confirmSave().then(function (ok) {          // warns: required / single / order
      if (!ok) { editor.focus(); return; }
      savedHtml = editor.getHTML();
      closeDialog();
      render();
    });
  });

  document.getElementById('btn_cancel').addEventListener('click', closeDialog);
  clientSel.addEventListener('change', showConfigNote);

  var sampleBtns = document.querySelectorAll('[data-sample]');
  for (var i = 0; i < sampleBtns.length; i++) {
    sampleBtns[i].addEventListener('click', function () {
      savedHtml = SAMPLES[this.getAttribute('data-sample')];
      render();
    });
  }

  render();
  showConfigNote();
})();
