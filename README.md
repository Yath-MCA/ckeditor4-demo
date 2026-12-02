# Affiliation Inline Style Editor - Demo v2

Open `index.html` in a browser (double-click works, no server or internet needed).

## Structure
- `index.html` - demo page: client dropdown, test data buttons, custom dialog
- `config/affiliation-styles.json` - styles + per-client overrides (source of truth)
- `config/affiliation-styles.js` - mirror of the JSON, only used when opened from file:// (browsers block fetch there)
- `js/AffiliationInlineEditorCK4.js` - the standalone component (copy this into your project)
- `js/demo.js` - open / Update / Cancel wiring
- `vendor/ckeditor4/` - CKEditor 4.22.1 (open-source version, English only)
- `vendor/sweetalert2/` - SweetAlert2 11.26.26 (MIT)

## Config
`defaults.styles` holds the base styles. `clients.<id>.styles.<name>` overrides only what differs.
Per style: `label, color, element, class, allowMultiple, required, enabled, shortcut, sortOrder`.
Client level: `label, exclusive, orderHint`. A style name that is not in the defaults is added for that client.
- `allowMultiple: false` -> single use; applying again asks to MOVE it.
- `required: true` -> warning on Update when missing (Save anyway / Go back).
- `enabled: false` -> no button, but existing markup is kept (not stripped).
- Unknown client -> defaults + console warning. Invalid entries -> skipped with a console warning.
The client overrides in the file are placeholders, replace them with the real rules.

## Use in your own dialog
```js
AffiliationInlineEditorCK4.loadConfig('config/affiliation-styles.json', window.AFFILIATION_STYLES_CONFIG)
  .then(function (cfg) {
    var aff = new AffiliationInlineEditorCK4({
      target: document.querySelector('#aff_active_editor'),
      config: cfg,
      client: 'lww'
    });
    // Update: aff.confirmSave().then(function (ok) { if (ok) { var html = aff.getHTML(); } });
    // Close:  aff.destroy();
  });
```
Options: `showLabels`, `hideTarget`, `clickSelects` ('alt' | 'always' | false), `swalOptions` (e.g. `{ target: yourDialogEl }`).
Methods: `getHTML, getText, setHTML, applyStyle, clearStyle, validate, confirmSave, getCounts, getConfig, whenReady, focus, destroy`.

## Notes
- In your project skip `vendor/ckeditor4` (main editor already loads CKEditor 4); keep SweetAlert2 if you don't already load it. Without it the component falls back to `confirm()`.
- CKEditor 4.23+ is under the LTS commercial license; 4.22.1 is the last open-source release.
- If your dialog traps focus (jQuery UI, Bootstrap), pass `swalOptions: { target: dialogElement }`.
