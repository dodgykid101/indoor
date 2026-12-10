"""Create a local environment and install the tested inference dependencies."""
import os, subprocess, sys, venv
from pathlib import Path
ROOT=Path(__file__).resolve().parent
if not (3,10)<=sys.version_info[:2]<=(3,12):
    raise SystemExit('Please run setup with Python 3.10, 3.11 or 3.12. The pinned Torch build does not support newer Python.')
env=ROOT/'.venv'
venv.EnvBuilder(with_pip=True).create(env)
python=env/('Scripts/python.exe' if os.name=='nt' else 'bin/python')
subprocess.run([str(python),'-m','pip','install','numpy==1.26.4'],check=True)
cmd=[str(python),'-m','pip','install','torch==2.2.2']
if sys.platform!='darwin':cmd+=['--index-url','https://download.pytorch.org/whl/cpu']
subprocess.run(cmd,check=True)
subprocess.run([str(python),str(ROOT/'verify_package.py')],check=True)
print('Setup complete. Run: '+str(python)+' '+str(ROOT/'run.py'))
