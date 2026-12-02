/* Mirror of affiliation-styles.json for file:// use. The JSON is the source of truth. */
window.AFFILIATION_STYLES_CONFIG = {
  "version": 1,
  "defaults": {
    "exclusive": true,
    "orderHint": ["department", "institution", "city", "country"],
    "styles": [
      { "name": "institution", "label": "Institution", "color": "#2563eb", "element": "span", "class": "institution", "allowMultiple": true,  "required": true,  "shortcut": "Alt+1" },
      { "name": "department",  "label": "Department",  "color": "#7c3aed", "element": "span", "class": "department",  "allowMultiple": true,  "required": false, "shortcut": "Alt+2" },
      { "name": "city",        "label": "City",        "color": "#059669", "element": "span", "class": "city",        "allowMultiple": false, "required": false, "shortcut": "Alt+3" },
      { "name": "country",     "label": "Country",     "color": "#d97706", "element": "span", "class": "country",     "allowMultiple": false, "required": true,  "shortcut": "Alt+4" }
    ]
  },
  "clients": {
    "lww":   { "label": "LWW",   "styles": { "country": { "required": true } } },
    "oup":   { "label": "OUP",   "styles": { "department": { "allowMultiple": false } } },
    "brill": { "label": "Brill", "styles": { "city": { "enabled": false } } },
    "acs":   { "label": "ACS",   "styles": { "country": { "class": "aff-country" } } },
    "plos":  { "label": "PLOS",  "styles": {} }
  }
};
