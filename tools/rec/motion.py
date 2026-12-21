import subprocess, sys, os
import numpy as np
from PIL import Image
path = sys.argv[1]
dur = float(subprocess.run(['ffprobe','-v','error','-show_entries','format=duration','-of','csv=p=0',path],capture_output=True,text=True).stdout.strip() or 0)
if dur <= 0:
    print('FLAT empty'); raise SystemExit(0)
prev = None; steps = 0; changed = 0; peak = 0.0
for i in range(12):
    t = max(0.05, dur * i / 11 * 0.98)
    p = f'/tmp/mo_{os.getpid()}_{i}.png'
    subprocess.run(['ffmpeg','-v','error','-y','-ss',str(t),'-i',path,'-frames:v','1','-vf','scale=480:-1',p], check=False)
    try:
        a = np.asarray(Image.open(p).convert('L'), dtype=float)
    except Exception:
        continue
    if prev is not None:
        d = np.abs(a - prev)
        n = int((d > 6).sum())
        peak = max(peak, float(d.mean()))
        if n >= 20: steps += 1
        changed = max(changed, n)
    prev = a
    os.remove(p)
verdict = 'FLAT' if steps == 0 else 'MOVES'
print(f'{verdict} steps {steps}/11 maxpx {changed} peak {peak:.2f}')
