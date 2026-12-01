# Affiliation Inline Style Editor - Demo

Open `index.html` in a browser (double-click works, no server or internet needed).

## Structure
- `index.html` - demo page + custom dialog
- `css/style.css` - demo styling
- `js/AffiliationInlineEditorCK4.js` - the standalone component (copy this into your project)
- `js/demo.js` - shows open / Update / Cancel wiring
- `vendor/ckeditor4/` - CKEditor 4.22.1 (open-source version, English only)

## Use in your own dialog
```js
var aff = new AffiliationInlineEditorCK4({ target: document.querySelector('#aff_active_editor') });
var html = aff.getHTML();   // on Update
aff.destroy();              // on close
```

## Notes
- Your main editor already loads CKEditor 4, so in your project skip `vendor/ckeditor4` and just add the component file.
- CKEditor 4.23+ is under the LTS commercial license; 4.22.1 is the last open-source release.
