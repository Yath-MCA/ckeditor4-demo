(function () {
  'use strict';

  var SAMPLE = '<span class="department" data-style="department">Department of Computer Science</span>, ' +
               '<span class="institution" data-style="institution">Anna University</span>, ' +
               '<span class="city" data-style="city">Chennai</span>, ' +
               '<span class="country" data-style="country">India</span>';

  var savedHtml = SAMPLE;

  var dialog = document.getElementById('AddEditAffiliationDialog');
  var textarea = document.getElementById('aff_active_editor');
  var view = document.getElementById('aff_view');
  var codeBox = document.getElementById('aff_html');
  var editor = null;

  function render() {
    view.innerHTML = savedHtml;
    codeBox.textContent = savedHtml;
  }

  function openDialog() {
    textarea.value = savedHtml;          // existing innerHTML goes in
    dialog.hidden = false;
    editor = new AffiliationInlineEditorCK4({
      target: textarea,
      onChange: function (html) {
        // live hook: runs on every edit (optional)
      }
    });
  }

  function closeDialog() {
    if (editor) { editor.destroy(); editor = null; }  // always destroy, or reopening can conflict
    dialog.hidden = true;
  }

  document.getElementById('btn_edit').addEventListener('click', openDialog);

  document.getElementById('btn_update').addEventListener('click', function () {
    if (editor) { savedHtml = editor.getHTML(); }
    closeDialog();
    render();
  });

  document.getElementById('btn_cancel').addEventListener('click', closeDialog);

  render();
})();
