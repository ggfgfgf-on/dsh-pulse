"""Build the test-only WinRT adapter outside the workspace, without installing it."""
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

root=Path(__file__).resolve().parent


def main():
    if len(sys.argv)<2 or sys.argv[1] not in ("pilot","run","flash","fault"):
        raise SystemExit("python -I -B build.py pilot|run|flash <fresh>")
    mode=sys.argv[1]
    if len(sys.argv)!=(2 if mode=="fault" else 3):
        raise SystemExit("unexpected arguments")
    compiler=Path(os.environ["ProgramFiles(x86)"])/"Microsoft Visual Studio"/"2022"/"BuildTools"/"VC"/"Auxiliary"/"Build"/"vcvars64.bat"
    with tempfile.TemporaryDirectory(prefix="pulse-longwait-") as tmp:
        for name in ("FrameSource.cpp","Wake.cpp"):
            shutil.copyfile(root.parent/"frameclock"/name,Path(tmp)/name)
        shutil.copyfile(root.parent/"online"/"Online.cpp",Path(tmp)/"Online.cpp")
        shutil.copyfile(root.parent/"online"/"Session.cpp",Path(tmp)/"Session.cpp")
        shutil.copyfile(root/"Gate.cpp",Path(tmp)/"Gate.cpp")
        env={**os.environ,"PULSE_VC_ENV":str(compiler)}
        command=('call "%PULSE_VC_ENV%" >nul && cl /nologo /std:c++17 /EHsc /O2 /utf-8 /W4 /LD /MD '
                 'Gate.cpp /link /OUT:FrameSource.dll user32.lib gdi32.lib WindowsApp.lib d3d11.lib')
        # cmd.exe interprets the static command line itself, including quoted environment paths.
        subprocess.run("cmd.exe /d /c "+command,cwd=tmp,env=env,check=True,timeout=55)
        program=root/("fault.py" if mode=="fault" else "measure.py")
        return subprocess.run([sys.executable,"-I","-B",str(program),str(Path(tmp)/"FrameSource.dll"),*sys.argv[1:]],
                              cwd=root).returncode


if __name__=="__main__":
    sys.exit(main())
