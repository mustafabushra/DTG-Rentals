# يبني public/widget/DTG.scriptable من widget/DTG-Widget.js — شغّله بعد أي تعديل على السكربت
import json, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
src = (root / 'widget' / 'DTG-Widget.js').read_text(encoding='utf-8')
json.dump({"always_run_in_app": False, "icon": {"color": "deep-blue", "glyph": "building"}, "name": "DTG", "script": src, "share_sheet_inputs": []},
          open(root / 'public' / 'widget' / 'DTG.scriptable', 'w', encoding='utf-8'), ensure_ascii=False)
