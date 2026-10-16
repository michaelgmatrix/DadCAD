#!/bin/zsh
python3 - "$0" <<'RESTORE'
import sys,shutil,datetime
from pathlib import Path
backup=Path(sys.argv[1]).resolve().parent
root=backup.parent.parent
current=backup/('before-restore-'+datetime.datetime.now().strftime('%Y%m%d-%H%M%S'))
for name in ['src/app.js','src/style.css','dist/DadCAD.html','dist/ThinkerCAD.html']:
    saved=current/name;saved.parent.mkdir(parents=True,exist_ok=True)
    shutil.copy2(root/name,saved)
    shutil.copy2(backup/name,root/name)
print('Previous UI restored. Reload DadCAD. The replaced files were saved in',current)
RESTORE
