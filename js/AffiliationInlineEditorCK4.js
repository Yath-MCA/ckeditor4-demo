/**
 * AffiliationInlineEditorCK4  v2
 * -----------------------------------------------------------------------------
 * Standalone class (plain <script>, no bundler) that turns an <input>/<textarea>/
 * <div> inside an existing dialog into a single-line CKEditor 4 INLINE editor
 * where the user selects a range and applies semantic inline styles
 * (institution, department, city, country ...).
 *
 * New in v2
 *  - Styles come from JSON: defaults + per-client overrides (lww, oup, brill, acs, plos ...)
 *  - Per style: allowMultiple (single / multiple), required, enabled, color, class, shortcut
 *  - Applying a style over an already-styled selection asks for confirmation (SweetAlert2)
 *  - Single-use styles can be MOVED (old element is unwrapped) after confirmation
 *  - Warnings on save: required style missing, single style used twice, order differs
 *  - Output cleanup: merges adjacent same-style spans, trims spaces inside spans, drops empties
 *
 * Needs: CKEditor 4 (global CKEDITOR). SweetAlert2 (global Swal) is optional;
 * without it the browser's confirm() is used.
 *
 * USAGE
 *   AffiliationInlineEditorCK4.loadConfig('config/affiliation-styles.json', window.FALLBACK_CONFIG)
 *     .then(function (cfg) {
 *        var aff = new AffiliationInlineEditorCK4({
 *          target: document.querySelector('#aff_active_editor'),
 *          config: cfg,
 *          client: 'lww'
 *        });
 *        // on Update:  aff.confirmSave().then(function (ok) { if (ok) { var html = aff.getHTML(); } });
 *        // on close:   aff.destroy();
 *     });
 */
(function (global) {
  'use strict';

  var VERSION = '2.0.0';
  var BASE_CSS_ID = 'aie-ck4-base-css';
  var uid = 0;

  var BUILTIN_CONFIG = {
    version: 1,
    defaults: {
      exclusive: true,
      orderHint: [],
      styles: [
        { name: 'institution', label: 'Institution', color: '#2563eb', element: 'span', 'class': 'institution', allowMultiple: true,  required: true,  shortcut: 'Alt+1' },
        { name: 'department',  label: 'Department',  color: '#7c3aed', element: 'span', 'class': 'department',  allowMultiple: true,  required: false, shortcut: 'Alt+2' },
        { name: 'city',        label: 'City',        color: '#059669', element: 'span', 'class': 'city',        allowMultiple: false, required: false, shortcut: 'Alt+3' },
        { name: 'country',     label: 'Country',     color: '#d97706', element: 'span', 'class': 'country',     allowMultiple: false, required: true,  shortcut: 'Alt+4' }
      ]
    },
    clients: {}
  };

  /* ------------------------------ helpers ------------------------------ */

  function hasOwn(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function isArray(a) { return Object.prototype.toString.call(a) === '[object Array]'; }

  function extend(a, b) {
    var out = {};
    var k;
    for (k in a) { if (hasOwn(a, k)) { out[k] = a[k]; } }
    if (b) { for (k in b) { if (hasOwn(b, k)) { out[k] = b[k]; } } }
    return out;
  }

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function truncate(s, n) {
    s = String(s).replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
    return s.length > n ? s.slice(0, n - 1) + '\u2026' : s;
  }

  function parseShortcut(text) {
    var CK = global.CKEDITOR;
    if (!text || !CK) { return null; }
    var parts = String(text).split('+');
    var code = 0;
    var hasMod = false;
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i].replace(/^\s+|\s+$/g, '');
      var low = p.toLowerCase();
      if (low === 'ctrl' || low === 'cmd') { code += CK.CTRL; hasMod = true; }
      else if (low === 'shift') { code += CK.SHIFT; hasMod = true; }
      else if (low === 'alt') { code += CK.ALT; hasMod = true; }
      else if (i === parts.length - 1) {
        if (/^[a-z0-9]$/i.test(p)) { code += p.toUpperCase().charCodeAt(0); }
        else if (/^f([1-9]|1[0-2])$/i.test(p)) { code += 111 + parseInt(p.slice(1), 10); }
        else { return null; }
      } else { return null; }
    }
    return hasMod ? code : null;
  }

  /* --------------------------- config resolving ------------------------- */

  function normStyle(s, warnings) {
    if (!s || typeof s !== 'object') { return null; }
    var name = s.name === undefined ? '' : String(s.name);
    if (!/^[a-z][a-z0-9_-]*$/i.test(name)) {
      warnings.push('Style skipped: invalid name "' + name + '"');
      return null;
    }
    var color = s.color === undefined ? '' : String(s.color);
    if (!/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(color)) {
      warnings.push('Style "' + name + '": invalid color "' + color + '", using grey');
      color = '#64748b';
    }
    var element = s.element === undefined ? 'span' : String(s.element).toLowerCase();
    if (!/^[a-z][a-z0-9-]*$/.test(element)) {
      warnings.push('Style "' + name + '": invalid element "' + element + '", using span');
      element = 'span';
    }
    var cls = s['class'] === undefined || s['class'] === '' ? name : String(s['class']);
    if (!/^[a-z_][a-z0-9_-]*$/i.test(cls)) {
      warnings.push('Style "' + name + '": invalid class "' + cls + '", using the name');
      cls = name;
    }
    return {
      name: name,
      label: s.label === undefined ? name : String(s.label),
      color: color,
      element: element,
      cls: cls,
      allowMultiple: s.allowMultiple !== false,
      required: s.required === true,
      enabled: s.enabled !== false,
      shortcut: s.shortcut === undefined ? '' : String(s.shortcut),
      _order: typeof s.sortOrder === 'number' ? s.sortOrder : s._order
    };
  }

  /**
   * raw     : parsed JSON { defaults:{styles,exclusive,orderHint}, clients:{id:{label,styles:{name:{...}}}} }
   * clientId: 'lww' | 'oup' | ... (case-insensitive) or empty for defaults only
   */
  function resolveConfig(raw, clientId) {
    var warnings = [];
    var cfg = raw;
    if (!cfg || typeof cfg !== 'object' || !cfg.defaults || !isArray(cfg.defaults.styles) || !cfg.defaults.styles.length) {
      if (raw) { warnings.push('Config is invalid or has no default styles - built-in defaults used'); }
      cfg = BUILTIN_CONFIG;
    }
    var defaults = cfg.defaults;

    var wanted = clientId ? String(clientId).toLowerCase() : '';
    var client = null;
    var clientKey = '';
    var usedFallback = false;
    var clientLabel = 'Defaults';
    if (wanted) {
      var clients = cfg.clients && typeof cfg.clients === 'object' ? cfg.clients : {};
      for (var ck in clients) {
        if (hasOwn(clients, ck) && ck.toLowerCase() === wanted) { client = clients[ck]; clientKey = ck; break; }
      }
      if (client) {
        clientLabel = client.label ? String(client.label) : clientKey.toUpperCase();
      } else {
        usedFallback = true;
        warnings.push('Unknown client "' + clientId + '" - defaults used');
      }
    }

    var overrides = client && client.styles && typeof client.styles === 'object' ? client.styles : {};
    var merged = [];
    var defaultNames = {};
    var i;
    for (i = 0; i < defaults.styles.length; i++) {
      var base = extend(defaults.styles[i], null);
      var nm = base.name;
      defaultNames[nm] = true;
      if (nm && hasOwn(overrides, nm)) {
        var ov = extend(overrides[nm], null);
        delete ov.name;
        base = extend(base, ov);
      }
      base.name = nm;
      base._order = typeof base.sortOrder === 'number' ? base.sortOrder : i;
      merged.push(base);
    }
    for (var key in overrides) {
      if (hasOwn(overrides, key) && !hasOwn(defaultNames, key)) {
        var add = extend(overrides[key], null);
        add.name = key;
        if (add.label === undefined) { add.label = key; }
        add._order = typeof add.sortOrder === 'number' ? add.sortOrder : 1000 + merged.length;
        merged.push(add);
      }
    }

    var styles = [];
    var seenName = {};
    var seenClass = {};
    for (i = 0; i < merged.length; i++) {
      var n = normStyle(merged[i], warnings);
      if (!n) { continue; }
      if (hasOwn(seenName, n.name)) { warnings.push('Duplicate style name "' + n.name + '" ignored'); continue; }
      seenName[n.name] = true;
      var classKey = n.element + '.' + n.cls;
      if (hasOwn(seenClass, classKey)) {
        warnings.push('Styles "' + seenClass[classKey] + '" and "' + n.name + '" share the same element/class (' + classKey + ')');
      } else {
        seenClass[classKey] = n.name;
      }
      styles.push(n);
    }
    styles.sort(function (a, b) { return a._order - b._order; });

    var anyEnabled = false;
    for (i = 0; i < styles.length; i++) { if (styles[i].enabled) { anyEnabled = true; } }
    if (!anyEnabled) {
      warnings.push('No enabled styles - built-in defaults used');
      var fb = resolveConfig(BUILTIN_CONFIG, '');
      fb.warnings = warnings.concat(fb.warnings);
      return fb;
    }

    var exclusive = client && client.exclusive !== undefined ? client.exclusive !== false : defaults.exclusive !== false;
    var hint = client && client.orderHint !== undefined ? client.orderHint : defaults.orderHint;

    return {
      clientId: clientKey ? clientKey.toLowerCase() : wanted,
      clientLabel: clientLabel,
      usedFallback: usedFallback,
      exclusive: exclusive,
      orderHint: isArray(hint) ? hint : [],
      styles: styles,
      warnings: warnings
    };
  }

  /** Loads JSON with fetch; falls back to the given object (needed when opened from file://). */
  function loadConfig(url, fallback) {
    var useFallback = function (why) {
      if (fallback) { return fallback; }
      throw new Error('Could not load config "' + url + '": ' + why);
    };
    if (typeof global.fetch !== 'function') { return Promise.resolve(useFallback('fetch not available')); }
    return global.fetch(url, { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) { throw new Error('HTTP ' + r.status); }
      return r.json();
    }).then(function (json) { return json; }, function (err) {
      return useFallback(err && err.message ? err.message : 'request failed');
    });
  }

  /* ----------------------------- output cleanup ------------------------- */

  function cleanStyledSpans(root) {
    var doc = root.ownerDocument || document;
    var changed = true;
    var guard = 0;
    while (changed && guard < 60) {
      changed = false;
      guard++;
      var els = root.querySelectorAll('[data-style]');
      for (var i = 0; i < els.length; i++) {
        var el = els[i];
        if (!el.parentNode) { continue; }

        if (el.textContent === '') {            // empty styled element
          el.parentNode.removeChild(el);
          changed = true;
          continue;
        }

        var nx = el.nextSibling;                // merge adjacent same-style element
        if (nx && nx.nodeType === 1 && nx.tagName === el.tagName &&
            nx.getAttribute('data-style') === el.getAttribute('data-style')) {
          while (nx.firstChild) { el.appendChild(nx.firstChild); }
          nx.parentNode.removeChild(nx);
          changed = true;
        }

        var first = el.firstChild;              // leading whitespace -> outside
        if (first && first.nodeType === 3) {
          var lead = /^[\s\u00a0]+/.exec(first.data);
          if (lead) {
            first.data = first.data.slice(lead[0].length);
            el.parentNode.insertBefore(doc.createTextNode(lead[0]), el);
            if (first.data === '') { el.removeChild(first); }
            changed = true;
          }
        }
        var last = el.lastChild;                // trailing whitespace -> outside
        if (last && last.nodeType === 3) {
          var trail = /[\s\u00a0]+$/.exec(last.data);
          if (trail) {
            last.data = last.data.slice(0, last.data.length - trail[0].length);
            el.parentNode.insertBefore(doc.createTextNode(trail[0]), el.nextSibling);
            if (last.data === '') { el.removeChild(last); }
            changed = true;
          }
        }
      }
    }
    root.normalize();
  }

  function cleanHtml(html) {
    var tmp = document.createElement('div');
    tmp.innerHTML = String(html || '');
    cleanStyledSpans(tmp);
    return tmp.innerHTML
      .replace(/^<p>/i, '').replace(/<\/p>\s*$/i, '')
      .replace(/(<br\s*\/?>|\s|&nbsp;)+$/gi, '');
  }

  /* --------------------------------- css -------------------------------- */

  function injectBaseCss() {
    if (document.getElementById(BASE_CSS_ID)) { return; }
    var css = [
      '.aie-wrap{border:1px solid #cbd5e1;border-radius:6px;background:#fff;font:14px/1.5 system-ui,sans-serif}',
      '.aie-toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:6px;border-bottom:1px solid #e2e8f0;background:#f8fafc;border-radius:6px 6px 0 0}',
      '.aie-btn{border:1px solid #cbd5e1;background:#fff;border-radius:4px;padding:2px 8px;cursor:pointer;font-size:12px;display:inline-flex;align-items:center;gap:5px}',
      '.aie-btn:hover{background:#f1f5f9}',
      '.aie-btn[disabled]{opacity:.5;cursor:default}',
      '.aie-badge{font-size:10px;line-height:1;padding:2px 5px;border-radius:9px;background:#e2e8f0;color:#334155}',
      '.aie-btn.is-active .aie-badge{background:rgba(255,255,255,.25);color:#fff}',
      '.aie-btn.is-full .aie-badge{background:#fde68a;color:#78350f}',
      '.aie-btn.is-missing .aie-badge{background:#fecaca;color:#7f1d1d}',
      '.aie-chip{margin-left:auto;font-size:11px;color:#475569;background:#e2e8f0;border-radius:9px;padding:2px 8px}',
      '.aie-chip.is-warn{background:#fde68a;color:#78350f}',
      '.aie-btn.aie-clear{border-color:#94a3b8;color:#334155}',
      '.aie-editor{padding:8px 10px;min-height:38px;outline:none;white-space:pre-wrap;word-break:break-word}',
      '.aie-editor.cke_editable_inline{cursor:text}',
      '.aie-editor [data-style]{border-bottom:2px solid var(--aie-c,#64748b);position:relative}',
      '.aie-labels .aie-editor{padding-top:16px}',
      '.aie-labels .aie-editor [data-style]::before{content:attr(data-style);position:absolute;top:-1.1em;left:0;font-size:9px;line-height:1;color:var(--aie-c,#64748b);text-transform:uppercase;pointer-events:none}'
    ];
    var el = document.createElement('style');
    el.id = BASE_CSS_ID;
    el.textContent = css.join('\n');
    document.head.appendChild(el);
  }

  function injectConfigCss(id, scope, styles) {
    var css = [];
    for (var i = 0; i < styles.length; i++) {
      var s = styles[i];
      css.push('.' + scope + ' .aie-editor [data-style="' + s.name + '"]{--aie-c:' + s.color + '}');
      css.push('.' + scope + ' .aie-btn[data-style="' + s.name + '"]{border-color:' + s.color + ';color:' + s.color + '}');
      css.push('.' + scope + ' .aie-btn[data-style="' + s.name + '"].is-active{background:' + s.color + ';color:#fff}');
    }
    var el = document.createElement('style');
    el.id = id;
    el.textContent = css.join('\n');
    document.head.appendChild(el);
  }

  /* -------------------------------- class ------------------------------- */

  /**
   * @param {Object}   options
   * @param {Element}  options.target        input | textarea | div (required)
   * @param {Object}   [options.config]      parsed JSON config (built-in defaults if omitted)
   * @param {string}   [options.client]      client id, e.g. 'lww'
   * @param {Function} [options.onChange]    function(html, text)
   * @param {boolean}  [options.showLabels]  style name above styled text (default true)
   * @param {boolean}  [options.hideTarget]  hide the original target (default true)
   * @param {string|boolean} [options.clickSelects]  'alt' (default) | 'always' | false
   * @param {Object}   [options.swalOptions] extra SweetAlert2 options (e.g. { target: dialogEl })
   */
  function AffiliationInlineEditorCK4(options) {
    if (!options || !options.target) {
      throw new Error('AffiliationInlineEditorCK4: options.target is required');
    }
    if (typeof global.CKEDITOR === 'undefined') {
      throw new Error('AffiliationInlineEditorCK4: CKEDITOR (v4) is not loaded');
    }

    this.target = options.target;
    this.onChange = typeof options.onChange === 'function' ? options.onChange : null;
    this.showLabels = options.showLabels === false ? false : true;
    this.hideTarget = options.hideTarget === false ? false : true;
    this.clickSelects = options.clickSelects === undefined ? 'alt' : options.clickSelects;
    this.swalOptions = options.swalOptions || {};

    this.cfg = resolveConfig(options.config || BUILTIN_CONFIG, options.client || '');
    this.styles = this.cfg.styles;
    this.styleMap = {};
    for (var i = 0; i < this.styles.length; i++) { this.styleMap[this.styles[i].name] = this.styles[i]; }
    for (var w = 0; w < this.cfg.warnings.length; w++) {
      if (global.console && global.console.warn) { global.console.warn('[AffiliationInlineEditorCK4] ' + this.cfg.warnings[w]); }
    }

    this.editor = null;
    this.wrap = null;
    this.host = null;
    this.buttons = {};
    this.badges = {};
    this.ckStyles = {};
    this.ready = false;
    this._destroyed = false;
    this._syncing = false;
    this._busy = false;
    this._uid = ++uid;

    var self = this;
    this._readyPromise = new Promise(function (resolve) { self._resolveReady = resolve; });

    injectBaseCss();
    this._build();
  }

  var P = AffiliationInlineEditorCK4.prototype;

  /* ---------------------------- static API ---------------------------- */

  AffiliationInlineEditorCK4.version = VERSION;
  AffiliationInlineEditorCK4.resolveConfig = resolveConfig;
  AffiliationInlineEditorCK4.loadConfig = loadConfig;
  AffiliationInlineEditorCK4.cleanHtml = cleanHtml;
  AffiliationInlineEditorCK4.builtinConfig = BUILTIN_CONFIG;

  /* ---------------------------- public API ---------------------------- */

  P.whenReady = function () { return this._readyPromise; };
  P.getConfig = function () { return this.cfg; };

  /** Clean inline HTML: no <p>, merged/trimmed styled spans. */
  P.getHTML = function () {
    var raw = this.ready ? this.editor.getData() : this.host.innerHTML;
    return cleanHtml(raw);
  };

  P.getText = function () {
    return this.ready ? this.editor.editable().getText() : (this.host.textContent || '');
  };

  P.setHTML = function (html) {
    var self = this;
    var clean = String(html || '').replace(/[\r\n]+/g, ' ');
    if (!this.ready) { this.host.innerHTML = clean; return; }
    this.editor.setData(clean, { callback: function () { self._sync(); self._refresh(); } });
  };

  /** Number of elements per style (after cleanup/merge). */
  P.getCounts = function () { return this._inspect().counts; };

  /**
   * Returns issues: [{type:'required'|'single'|'order', style, message}]
   * Empty field -> no issues.
   */
  P.validate = function () {
    var info = this._inspect();
    var issues = [];
    if (!info.text.replace(/\s+/g, '')) { return issues; }
    var i;
    for (i = 0; i < this.styles.length; i++) {
      var s = this.styles[i];
      if (!s.enabled) { continue; }
      var c = info.counts[s.name] || 0;
      if (s.required && c === 0) {
        issues.push({ type: 'required', style: s.name, message: s.label + ' is not marked' });
      }
      if (!s.allowMultiple && c > 1) {
        issues.push({ type: 'single', style: s.name, message: s.label + ' is marked ' + c + ' times (only 1 allowed)' });
      }
    }
    var hint = this.cfg.orderHint;
    if (hint.length) {
      var idx = [];
      for (i = 0; i < info.order.length; i++) {
        var p = hint.indexOf(info.order[i]);
        if (p > -1) { idx.push(p); }
      }
      var bad = false;
      for (i = 1; i < idx.length; i++) { if (idx[i] < idx[i - 1]) { bad = true; break; } }
      if (bad) {
        var names = [];
        for (i = 0; i < hint.length; i++) {
          names.push(this.styleMap[hint[i]] ? this.styleMap[hint[i]].label : hint[i]);
        }
        issues.push({ type: 'order', style: '', message: 'Order differs from the expected: ' + names.join(', ') });
      }
    }
    return issues;
  };

  /** Resolves true when there are no issues or the user chose "Save anyway". */
  P.confirmSave = function () {
    var issues = this.validate();
    if (!issues.length) { return Promise.resolve(true); }
    var lines = [];
    for (var i = 0; i < issues.length; i++) { lines.push(issues[i].message); }
    return this._confirm({
      icon: 'warning',
      title: 'Save with warnings?',
      intro: 'This affiliation has issues:',
      lines: lines,
      confirmText: 'Save anyway',
      cancelText: 'Go back'
    });
  };

  /**
   * Apply (toggle) a style on the current selection.
   * Resolves true when the document changed, false when cancelled/ignored.
   */
  P.applyStyle = function (name) {
    var self = this;
    var st = this.styleMap[name];
    if (!this.ready || this._busy || !st || !st.enabled) { return Promise.resolve(false); }

    var editor = this.editor;
    var CK = global.CKEDITOR;
    editor.focus();
    var sel = editor.getSelection();
    var native = sel && sel.getNative ? sel.getNative() : null;
    if (!native || native.rangeCount === 0) { this._notice('Select some text first'); return Promise.resolve(false); }
    var nr = native.getRangeAt(0);
    if (!this.host.contains(nr.commonAncestorContainer)) { this._notice('Select some text first'); return Promise.resolve(false); }

    if (nr.collapsed) {                         // caret inside a styled element -> use the whole element
      var around = this._styledAncestor(nr.startContainer);
      if (!around) { this._notice('Select some text first'); return Promise.resolve(false); }
      this._selectElement(around);
      sel = editor.getSelection();
      nr = sel.getNative().getRangeAt(0);
    }

    // same style everywhere in the selection -> toggle off
    if (this._allInStyle(nr, name)) {
      editor.fire('saveSnapshot');
      editor.removeStyle(this.ckStyles[name]);
      editor.fire('saveSnapshot');
      this._sync();
      this._refresh();
      return Promise.resolve(true);
    }

    var info = this._analyse(nr, name);
    var needReplace = this.cfg.exclusive && info.others.length > 0;
    var needMove = !st.allowMultiple && info.outsideSame.length > 0;

    var decision = Promise.resolve(true);
    var bookmarks = null;
    if (needReplace || needMove) {
      var lines = [];
      var i;
      for (i = 0; i < info.others.length && needReplace; i++) {
        var o = info.others[i];
        lines.push({ b: o.label, t: ' \u2013 \u201c' + o.text + '\u201d' + (o.partial ? ' (partly selected, it will be split)' : '') + ' becomes ' + st.label });
      }
      for (i = 0; i < info.outsideSame.length && needMove; i++) {
        var m = info.outsideSame[i];
        lines.push({ b: st.label, t: ' is already applied to \u201c' + m.text + '\u201d; it will be removed there' });
      }
      var title, okText;
      if (needReplace && needMove) { title = 'Apply ' + st.label + '?'; okText = 'Apply'; }
      else if (needReplace) { title = 'Replace style with ' + st.label + '?'; okText = 'Replace'; }
      else { title = 'Move ' + st.label + ' to the selection?'; okText = 'Move'; }

      this._busy = true;
      this._mute(true);
      editor.fire('lockSnapshot');
      bookmarks = sel.createBookmarks();
      editor.fire('unlockSnapshot');
      this._mute(false);

      decision = this._confirm({
        icon: 'question',
        title: title,
        intro: needReplace ? 'The selection already contains other styles:' : 'This style allows only one element:',
        lines: lines,
        confirmText: okText,
        cancelText: 'Cancel'
      });
    }

    return decision.then(function (ok) {
      if (bookmarks) {
        self._mute(true);
        editor.fire('lockSnapshot');
        editor.focus();
        editor.getSelection().selectBookmarks(bookmarks);
        editor.fire('unlockSnapshot');
        self._mute(false);
        self._busy = false;
      }
      if (!ok) { editor.focus(); return false; }

      editor.fire('saveSnapshot');
      if (needMove) {                           // single style: unwrap the old element(s)
        for (var a = 0; a < info.outsideSame.length; a++) {
          new CK.dom.element(info.outsideSame[a].el).remove(true);
        }
      }
      if (needReplace) {                        // exclusive: drop the other styles from the selection
        for (var key in self.ckStyles) {
          if (self.ckStyles.hasOwnProperty(key) && key !== name) { editor.removeStyle(self.ckStyles[key]); }
        }
      }
      editor.applyStyle(self.ckStyles[name]);
      editor.fire('saveSnapshot');
      self._sync();
      self._refresh();
      return true;
    });
  };

  /** Remove every style (also disabled ones) from the current selection. */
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
    this._refresh();
  };

  P.focus = function () { if (this.ready) { this.editor.focus(); } };

  P.destroy = function () {
    if (this._destroyed) { return; }
    this._destroyed = true;
    if (this.ready) { this._sync(); }
    if (this.editor) { this.editor.destroy(); }
    if (this.wrap && this.wrap.parentNode) { this.wrap.parentNode.removeChild(this.wrap); }
    var css = document.getElementById('aie-cfg-' + this._uid);
    if (css && css.parentNode) { css.parentNode.removeChild(css); }
    if (this.hideTarget) { this.target.style.display = this._prevDisplay; }
  };

  /* ----------------------------- internals ---------------------------- */

  P._mute = function (on) { this._syncing = on; };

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
    var byEl = {};
    var order = [];
    for (var i = 0; i < this.styles.length; i++) {      // disabled styles stay allowed: existing markup is preserved
      var s = this.styles[i];
      if (!hasOwn(byEl, s.element)) { byEl[s.element] = []; order.push(s.element); }
      byEl[s.element].push(s.cls);
    }
    var parts = [];
    for (var j = 0; j < order.length; j++) {
      parts.push(order[j] + '[data-style](' + byEl[order[j]].join(',') + ')');
    }
    return parts.join('; ');
  };

  P._inspect = function () {
    var raw = this.ready ? this.editor.getData() : this.host.innerHTML;
    var tmp = document.createElement('div');
    tmp.innerHTML = raw;
    cleanStyledSpans(tmp);
    var els = tmp.querySelectorAll('[data-style]');
    var counts = {};
    var order = [];
    for (var i = 0; i < els.length; i++) {
      var n = els[i].getAttribute('data-style');
      counts[n] = (counts[n] || 0) + 1;
      order.push(n);
    }
    return { counts: counts, order: order, text: tmp.textContent || '' };
  };

  P._styledAncestor = function (node) {
    while (node && node !== this.host) {
      if (node.nodeType === 1 && node.hasAttribute('data-style')) { return node; }
      node = node.parentNode;
    }
    return null;
  };

  P._selectElement = function (el) {
    var range = this.editor.createRange();
    range.selectNodeContents(new global.CKEDITOR.dom.element(el));
    this.editor.getSelection().selectRanges([range]);
  };

  /** true when every selected character already sits inside the given style. */
  P._allInStyle = function (nr, name) {
    var node = nr.commonAncestorContainer;
    while (node && node !== this.host) {
      if (node.nodeType === 1 && node.getAttribute('data-style') === name) { return true; }
      node = node.parentNode;
    }
    var frag = nr.cloneContents();
    var walker = document.createTreeWalker(frag, 4 /* NodeFilter.SHOW_TEXT */, null, false);
    var count = 0;
    var t;
    while ((t = walker.nextNode())) {
      if (t.data === '') { continue; }
      count++;
      var p = t.parentNode;
      var ok = false;
      while (p && p !== frag) {
        if (p.nodeType === 1 && p.getAttribute('data-style') === name) { ok = true; break; }
        p = p.parentNode;
      }
      if (!ok) { return false; }
    }
    return count > 0;
  };

  P._analyse = function (nr, name) {
    var els = this.host.querySelectorAll('[data-style]');
    var others = [];
    var outsideSame = [];
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      var sname = el.getAttribute('data-style');
      var label = this.styleMap[sname] ? this.styleMap[sname].label : sname;
      var text = truncate(el.textContent, 40);
      if (nr.intersectsNode(el)) {
        if (sname !== name) {
          var er = document.createRange();
          er.selectNodeContents(el);
          var full = nr.compareBoundaryPoints(0 /* START_TO_START */, er) <= 0 &&
                     nr.compareBoundaryPoints(2 /* END_TO_END */, er) >= 0;
          others.push({ el: el, label: label, text: text, partial: !full });
        }
      } else if (sname === name) {
        outsideSame.push({ el: el, label: label, text: text });
      }
    }
    return { others: others, outsideSame: outsideSame };
  };

  P._swalReady = function () {
    return typeof global.Swal !== 'undefined' && global.Swal && typeof global.Swal.fire === 'function';
  };

  P._notice = function (msg) {
    if (this._swalReady()) {
      global.Swal.fire(extend({
        toast: true, position: 'top', icon: 'info', title: msg,
        showConfirmButton: false, timer: 1800, heightAuto: false
      }, this.swalOptions));
    }
  };

  P._confirm = function (o) {
    var self = this;
    var html = '';
    var plain = '';
    var i;
    if (o.intro) { html += '<div style="text-align:left;margin-bottom:6px">' + esc(o.intro) + '</div>'; plain += o.intro + '\n'; }
    if (o.lines && o.lines.length) {
      html += '<ul style="text-align:left;margin:0;padding-left:20px">';
      for (i = 0; i < o.lines.length; i++) {
        var l = o.lines[i];
        if (typeof l === 'string') { html += '<li>' + esc(l) + '</li>'; plain += '- ' + l + '\n'; }
        else { html += '<li><b>' + esc(l.b) + '</b>' + esc(l.t) + '</li>'; plain += '- ' + l.b + l.t + '\n'; }
      }
      html += '</ul>';
    }
    if (this._swalReady()) {
      var base = {
        icon: o.icon || 'question', title: o.title, html: html,
        showCancelButton: true, confirmButtonText: o.confirmText || 'OK',
        cancelButtonText: o.cancelText || 'Cancel', reverseButtons: true,
        allowOutsideClick: false, returnFocus: false, heightAuto: false
      };
      return global.Swal.fire(extend(base, this.swalOptions)).then(function (r) {
        return !!(r && r.isConfirmed);
      });
    }
    return Promise.resolve(global.confirm(o.title + '\n\n' + plain));
  };

  P._isActive = function (name) {
    var path = this.editor.elementPath();
    if (!path) { return false; }
    return this.ckStyles[name].checkActive(path, this.editor);
  };

  P._build = function () {
    var self = this;
    var CK = global.CKEDITOR;
    var scope = 'aie-w-' + this._uid;

    var wrap = document.createElement('div');
    wrap.className = 'aie-wrap ' + scope + (this.showLabels ? ' aie-labels' : '');

    var toolbar = document.createElement('div');
    toolbar.className = 'aie-toolbar';

    var i;
    for (i = 0; i < this.styles.length; i++) {
      (function (s) {
        if (!s.enabled) { return; }             // disabled: no button, existing markup is kept
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'aie-btn';
        b.disabled = true;                      // enabled on instanceReady
        b.setAttribute('data-style', s.name);
        var tip = 'Apply ' + s.label + (s.shortcut ? ' (' + s.shortcut + ')' : '') + (s.allowMultiple ? '' : ' - single use') + (s.required ? ' - required' : '');
        b.title = tip;
        var lbl = document.createElement('span');
        lbl.textContent = s.label + (s.required ? ' *' : '');
        var badge = document.createElement('span');
        badge.className = 'aie-badge';
        badge.textContent = s.allowMultiple ? '0' : '0/1';
        b.appendChild(lbl);
        b.appendChild(badge);
        b.addEventListener('mousedown', function (e) { e.preventDefault(); });   // keep the text selection
        b.addEventListener('click', function () { self.applyStyle(s.name); });
        toolbar.appendChild(b);
        self.buttons[s.name] = b;
        self.badges[s.name] = badge;
      })(this.styles[i]);
    }

    var chip = document.createElement('span');
    chip.className = 'aie-chip' + (this.cfg.usedFallback || this.cfg.warnings.length ? ' is-warn' : '');
    chip.textContent = 'Config: ' + this.cfg.clientLabel + (this.cfg.usedFallback ? ' (fallback)' : '');
    if (this.cfg.warnings.length) { chip.title = this.cfg.warnings.join('\n'); }
    toolbar.appendChild(chip);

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
    host.id = 'aie_ck4_' + this._uid;
    host.setAttribute('contenteditable', 'true');
    host.innerHTML = this._readTarget();

    wrap.appendChild(toolbar);
    wrap.appendChild(host);
    this.wrap = wrap;
    this.host = host;

    this.target.parentNode.insertBefore(wrap, this.target.nextSibling);
    this._prevDisplay = this.target.style.display;
    if (this.hideTarget) { this.target.style.display = 'none'; }

    injectConfigCss('aie-cfg-' + this._uid, scope, this.styles);

    var byClass = {};
    for (i = 0; i < this.styles.length; i++) {
      var st = this.styles[i];
      var attrs = {};
      attrs['class'] = st.cls;
      attrs['data-style'] = st.name;
      this.ckStyles[st.name] = new CK.style({ element: st.element, attributes: attrs });
      byClass[st.element + '.' + st.cls] = st;
    }

    var editor = CK.inline(host, {
      toolbar: [],
      removePlugins: 'floatingspace,magicline,elementspath,resize,maximize,contextmenu,liststyle,tabletools,tableselection,tableresize,scayt,wsc',
      extraPlugins: '',
      customConfig: '',                         // ignore the main editor's config.js
      allowedContent: this._allowedContent(),
      enterMode: CK.ENTER_BR,
      shiftEnterMode: CK.ENTER_BR,
      autoParagraph: false,
      forcePasteAsPlainText: true,
      startupFocus: false,
      title: false
    });
    this.editor = editor;

    // normalise incoming markup: data-style <-> configured class (legacy / per-client class names)
    editor.on('pluginsLoaded', function () {
      editor.dataProcessor.dataFilter.addRules({
        elements: {
          '$': function (el) {
            var a = el.attributes;
            if (!a) { return; }
            var ds = a['data-style'];
            if (ds && hasOwn(self.styleMap, ds)) {
              if (el.name === self.styleMap[ds].element) { a['class'] = self.styleMap[ds].cls; }
              return;
            }
            if (a['class'] && !ds) {
              var parts = String(a['class']).split(/\s+/);
              for (var k = 0; k < parts.length; k++) {
                var key = el.name + '.' + parts[k];
                if (hasOwn(byClass, key)) {
                  a['data-style'] = byClass[key].name;
                  a['class'] = byClass[key].cls;
                  break;
                }
              }
            }
          }
        }
      });
    });

    editor.on('instanceReady', function () {
      self.ready = true;
      for (var k in self.buttons) {
        if (self.buttons.hasOwnProperty(k)) { self.buttons[k].disabled = false; }
      }
      self.clearBtn.disabled = false;

      // keyboard shortcuts from config
      for (var j = 0; j < self.styles.length; j++) {
        (function (s) {
          if (!s.enabled || !s.shortcut) { return; }
          var code = parseShortcut(s.shortcut);
          if (code === null) {
            if (global.console && global.console.warn) {
              global.console.warn('[AffiliationInlineEditorCK4] Style "' + s.name + '": invalid shortcut "' + s.shortcut + '" (needs Ctrl/Alt/Shift + key)');
            }
            return;
          }
          var cmd = 'aieStyle_' + s.name;
          editor.addCommand(cmd, { exec: function () { self.applyStyle(s.name); return true; }, editorFocus: true });
          editor.setKeystroke(code, cmd);
        })(self.styles[j]);
      }

      // Alt+click (or any click) selects the whole styled element
      if (self.clickSelects) {
        editor.editable().attachListener(editor.editable(), 'click', function (e) {
          var ev = e.data.$;
          if (self.clickSelects === 'alt' && !ev.altKey) { return; }
          var node = e.data.getTarget();
          var el = self._styledAncestor(node ? node.$ : null);
          if (el) { self._selectElement(el); self._refresh(); }
        });
      }

      self._refresh();
      self._resolveReady(self);
    });

    // single line: block Enter / Shift+Enter
    editor.on('key', function (e) {
      var kc = e.data.keyCode;
      if (kc === 13 || kc === (CK.SHIFT + 13)) { e.cancel(); }
    }, null, null, 1);

    // single line: flatten pasted line breaks
    editor.on('paste', function (e) {
      if (e.data && typeof e.data.dataValue === 'string') {
        e.data.dataValue = e.data.dataValue.replace(/<br\s*\/?>|[\r\n]+/gi, ' ');
      }
    });

    editor.on('change', function () { self._sync(); self._refresh(); });
    editor.on('selectionChange', function () { self._refresh(); });
    editor.on('key', function () { setTimeout(function () { self._refresh(); }, 0); });
  };

  /** Buttons: active state + usage badges (n or n/1) + required/full markers. */
  P._refresh = function () {
    if (!this.ready || this._destroyed) { return; }
    var counts = this._inspect().counts;
    for (var i = 0; i < this.styles.length; i++) {
      var s = this.styles[i];
      var btn = this.buttons[s.name];
      if (!btn) { continue; }
      var c = counts[s.name] || 0;
      this.badges[s.name].textContent = s.allowMultiple ? String(c) : c + '/1';
      if (this._isActive(s.name)) { btn.classList.add('is-active'); } else { btn.classList.remove('is-active'); }
      if (!s.allowMultiple && c >= 1) { btn.classList.add('is-full'); } else { btn.classList.remove('is-full'); }
      if (s.required && c === 0) { btn.classList.add('is-missing'); } else { btn.classList.remove('is-missing'); }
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
