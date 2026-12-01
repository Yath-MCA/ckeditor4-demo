/**
 * AffiliationInlineEditorCK4
 * -----------------------------------------------------------------------------
 * Standalone class (plain <script>, no module/bundler) that turns an
 * <input>/<textarea>/<div> inside an existing dialog into a single-line
 * CKEditor 4 INLINE editor where the user selects a range and applies
 * semantic inline styles: institution, department, city, country ...
 *
 * - Uses the CKEditor 4 you already load (global CKEDITOR). No extra library.
 * - Creates its own small editor instance. It is NOT the main editor, so the
 *   ICE lite track-changes plugin is not attached to it.
 * - Styles are mutually exclusive (a range can't be city AND country).
 * - Output is inline HTML with no <p>:
 *     <span class="city" data-style="city">Chennai</span>
 *
 * USAGE:
 *   <script src="AffiliationInlineEditorCK4.js"></script>
 *   <script>
 *     var aff = new AffiliationInlineEditorCK4({
 *       target: document.querySelector('#aff_active_editor'),  // input | textarea | div
 *       onChange: function (html, text) { }
 *     });
 *     // on Update: var html = aff.getHTML();
 *     // on close:  aff.destroy();
 *   </script>
 */
(function (global) {
  'use strict';

  var DEFAULT_STYLES = [
    { name: 'institution', label: 'Institution', color: '#2563eb' },
    { name: 'department',  label: 'Department',  color: '#7c3aed' },
    { name: 'city',        label: 'City',        color: '#059669' },
    { name: 'country',     label: 'Country',     color: '#d97706' }
  ];

  var CSS_ID = 'aie-ck4-styles';
  var uid = 0;

  function injectCss(styles) {
    if (document.getElementById(CSS_ID)) { return; }
    var css = [
      '.aie-wrap{border:1px solid #cbd5e1;border-radius:6px;background:#fff;font:14px/1.5 system-ui,sans-serif}',
      '.aie-toolbar{display:flex;flex-wrap:wrap;gap:6px;padding:6px;border-bottom:1px solid #e2e8f0;background:#f8fafc;border-radius:6px 6px 0 0}',
      '.aie-btn{border:1px solid #cbd5e1;background:#fff;border-radius:4px;padding:2px 8px;cursor:pointer;font-size:12px}',
      '.aie-btn:hover{background:#f1f5f9}',
      '.aie-btn[disabled]{opacity:.5;cursor:default}',
      '.aie-btn.aie-clear{margin-left:auto}',
      '.aie-editor{padding:8px 10px;min-height:38px;outline:none;white-space:pre-wrap;word-break:break-word}',
      '.aie-editor.cke_editable_inline{cursor:text}',
      '.aie-editor [data-style]{border-bottom:2px solid var(--aie-c,#64748b);position:relative}',
      '.aie-labels .aie-editor{padding-top:16px}',
      '.aie-labels .aie-editor [data-style]::before{content:attr(data-style);position:absolute;top:-1.1em;left:0;font-size:9px;line-height:1;color:var(--aie-c,#64748b);text-transform:uppercase;pointer-events:none}'
    ];
    for (var i = 0; i < styles.length; i++) {
      var s = styles[i];
      css.push('.aie-editor [data-style="' + s.name + '"]{--aie-c:' + s.color + '}');
      css.push('.aie-btn[data-style="' + s.name + '"]{border-color:' + s.color + ';color:' + s.color + '}');
      css.push('.aie-btn[data-style="' + s.name + '"].is-active{background:' + s.color + ';color:#fff}');
    }
    var el = document.createElement('style');
    el.id = CSS_ID;
    el.textContent = css.join('\n');
    document.head.appendChild(el);
  }

  function AffiliationInlineEditorCK4(options) {
    if (!options || !options.target) {
      throw new Error('AffiliationInlineEditorCK4: options.target is required');
    }
    if (typeof global.CKEDITOR === 'undefined') {
      throw new Error('AffiliationInlineEditorCK4: CKEDITOR (v4) is not loaded');
    }

    this.target = options.target;
    this.styles = options.styles && options.styles.length ? options.styles : DEFAULT_STYLES;
    this.onChange = typeof options.onChange === 'function' ? options.onChange : null;
    this.showLabels = options.showLabels === false ? false : true;
    this.hideTarget = options.hideTarget === false ? false : true;

    this.editor = null;
    this.wrap = null;
    this.host = null;
    this.buttons = {};
    this.ckStyles = {};
    this.ready = false;
    this._destroyed = false;
    this._syncing = false;

    injectCss(this.styles);
    this._build();
  }

  var P = AffiliationInlineEditorCK4.prototype;

  /* ---------------------------- public API ---------------------------- */

  /** Inline HTML without wrapping <p> and without trailing <br>. */
  P.getHTML = function () {
    var html = this.ready ? this.editor.getData() : this.host.innerHTML;
    return String(html || '')
      .replace(/^<p>/i, '').replace(/<\/p>\s*$/i, '')
      .replace(/(<br\s*\/?>|\s)+$/gi, '');
  };

  P.getText = function () {
    return this.ready ? this.editor.editable().getText() : (this.host.textContent || '');
  };

  P.setHTML = function (html) {
    var self = this;
    var clean = String(html || '').replace(/[\r\n]+/g, ' ');
    if (!this.ready) { this.host.innerHTML = clean; return; }
    this.editor.setData(clean, {
      callback: function () { self._sync(); self._refreshButtons(); }
    });
  };

  /** Toggle a style on the current selection. */
  P.applyStyle = function (name) {
    if (!this.ready || !this.ckStyles[name]) { return; }
    var editor = this.editor;
    editor.focus();
    editor.fire('saveSnapshot');
    if (this._isActive(name)) {
      editor.removeStyle(this.ckStyles[name]);
    } else {
      // exclusive: remove every other style first
      for (var key in this.ckStyles) {
        if (this.ckStyles.hasOwnProperty(key) && key !== name) {
          editor.removeStyle(this.ckStyles[key]);
        }
      }
      editor.applyStyle(this.ckStyles[name]);
    }
    editor.fire('saveSnapshot');
    this._sync();
    this._refreshButtons();
  };

  /** Remove any style from the current selection. */
  P.clearStyle = function () {
    if (!this.ready) { return; }
    var editor = this.editor;
    editor.focus();
    editor.fire('saveSnapshot');
    for (var key in this.ckStyles) {
      if (this.ckStyles.hasOwnProperty(key)) { editor.removeStyle(this.ckStyles[key]); }
    }
    editor.fire('saveSnapshot');
    this._sync();
    this._refreshButtons();
  };

  P.focus = function () {
    if (this.ready) { this.editor.focus(); }
  };

  P.destroy = function () {
    if (this._destroyed) { return; }
    this._destroyed = true;
    if (this.ready) { this._sync(); }
    if (this.editor) { this.editor.destroy(); }
    if (this.wrap && this.wrap.parentNode) { this.wrap.parentNode.removeChild(this.wrap); }
    if (this.hideTarget) { this.target.style.display = this._prevDisplay; }
  };

  /* ----------------------------- internals ---------------------------- */

  P._readTarget = function () {
    var t = this.target;
    var tag = t.tagName.toLowerCase();
    var v = (tag === 'input' || tag === 'textarea') ? (t.value || '') : (t.innerHTML || '');
    return v.replace(/[\r\n]+/g, ' ');
  };

  P._writeTarget = function (html) {
    var t = this.target;
    var tag = t.tagName.toLowerCase();
    if (tag === 'input' || tag === 'textarea') {
      t.value = html;
      t.dispatchEvent(new Event('input', { bubbles: true }));
    } else {
      t.innerHTML = html;
    }
  };

  P._allowedContent = function () {
    var names = [];
    for (var i = 0; i < this.styles.length; i++) { names.push(this.styles[i].name); }
    return 'span[data-style](' + names.join(',') + ')';
  };

  P._isActive = function (name) {
    var path = this.editor.elementPath();
    if (!path) { return false; }
    return this.ckStyles[name].checkActive(path, this.editor);
  };

  P._build = function () {
    var self = this;
    uid++;

    var wrap = document.createElement('div');
    wrap.className = 'aie-wrap' + (this.showLabels ? ' aie-labels' : '');

    var toolbar = document.createElement('div');
    toolbar.className = 'aie-toolbar';

    for (var i = 0; i < this.styles.length; i++) {
      (function (s) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'aie-btn';
        b.disabled = true; // enabled on instanceReady
        b.setAttribute('data-style', s.name);
        b.textContent = s.label;
        b.addEventListener('mousedown', function (e) { e.preventDefault(); }); // keep selection
        b.addEventListener('click', function () { self.applyStyle(s.name); });
        toolbar.appendChild(b);
        self.buttons[s.name] = b;
      })(this.styles[i]);
    }

    var clear = document.createElement('button');
    clear.type = 'button';
    clear.className = 'aie-btn aie-clear';
    clear.disabled = true;
    clear.textContent = 'Clear style';
    clear.addEventListener('mousedown', function (e) { e.preventDefault(); });
    clear.addEventListener('click', function () { self.clearStyle(); });
    toolbar.appendChild(clear);
    this.clearBtn = clear;

    var host = document.createElement('div');
    host.className = 'aie-editor';
    host.id = 'aie_ck4_' + uid;
    host.setAttribute('contenteditable', 'true');
    host.innerHTML = this._readTarget();

    wrap.appendChild(toolbar);
    wrap.appendChild(host);
    this.wrap = wrap;
    this.host = host;

    this.target.parentNode.insertBefore(wrap, this.target.nextSibling);
    this._prevDisplay = this.target.style.display;
    if (this.hideTarget) { this.target.style.display = 'none'; }

    // one CKEDITOR.style per semantic style
    for (var j = 0; j < this.styles.length; j++) {
      var st = this.styles[j];
      var attrs = {};
      attrs['class'] = st.name;
      attrs['data-style'] = st.name;
      this.ckStyles[st.name] = new global.CKEDITOR.style({ element: 'span', attributes: attrs });
    }

    var editor = global.CKEDITOR.inline(host, {
      // no toolbar, no floating UI, no extras
      toolbar: [],
      removePlugins: 'floatingspace,magicline,elementspath,resize,maximize,contextmenu,liststyle,tabletools,tableselection,tableresize,scayt,wsc',
      extraPlugins: '',
      customConfig: '',            // ignore the main editor's config.js
      allowedContent: this._allowedContent(),
      enterMode: global.CKEDITOR.ENTER_BR,
      shiftEnterMode: global.CKEDITOR.ENTER_BR,
      autoParagraph: false,
      forcePasteAsPlainText: true,
      disableNativeSpellChecker: false,
      startupFocus: false
    });
    this.editor = editor;

    editor.on('instanceReady', function () {
      self.ready = true;
      for (var k in self.buttons) {
        if (self.buttons.hasOwnProperty(k)) { self.buttons[k].disabled = false; }
      }
      self.clearBtn.disabled = false;
      self._refreshButtons();
    });

    // single line: block Enter / Shift+Enter
    editor.on('key', function (e) {
      var kc = e.data.keyCode;
      if (kc === 13 || kc === (global.CKEDITOR.SHIFT + 13)) { e.cancel(); }
    }, null, null, 1);

    // single line: flatten pasted line breaks
    editor.on('paste', function (e) {
      if (e.data && typeof e.data.dataValue === 'string') {
        e.data.dataValue = e.data.dataValue.replace(/<br\s*\/?>|[\r\n]+/gi, ' ');
      }
    });

    editor.on('change', function () { self._sync(); });
    editor.on('selectionChange', function () { self._refreshButtons(); });
    editor.on('key', function () { setTimeout(function () { self._refreshButtons(); }, 0); });
  };

  P._refreshButtons = function () {
    if (!this.ready || this._destroyed) { return; }
    for (var i = 0; i < this.styles.length; i++) {
      var name = this.styles[i].name;
      var btn = this.buttons[name];
      if (btn) {
        if (this._isActive(name)) { btn.classList.add('is-active'); }
        else { btn.classList.remove('is-active'); }
      }
    }
  };

  P._sync = function () {
    if (this._syncing || this._destroyed) { return; }
    this._syncing = true;
    var html = this.getHTML();
    this._writeTarget(html);
    if (this.onChange) { this.onChange(html, this.getText()); }
    this._syncing = false;
  };

  global.AffiliationInlineEditorCK4 = AffiliationInlineEditorCK4;
})(window);
