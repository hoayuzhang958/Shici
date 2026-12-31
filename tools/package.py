"""Build from committed files only. Requires Python 3.10+, Git and Windows PowerShell."""
import hashlib
import re
import subprocess
import tempfile
import zipfile
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
VERSION=(ROOT/"VERSION").read_text().strip()
if not re.fullmatch(r"\d+\.\d+\.\d+",VERSION):
    raise ValueError("Invalid version")
PREFIX="Shici-v"+VERSION
OUT=ROOT/"dist"
PUBLIC={"LICENSE","使用说明.txt","THIRD_PARTY_NOTICES.md","CHANGELOG.md","VERSION"}
EXTRA={"README.md","README_EN.md","SECURITY.md",".gitignore",".gitattributes"}
SOURCE={"tools","src","tests","docs",".github"}
COMMON={"press","web","runtime"}
PRIVATE=re.compile(rb"\bsk-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----",re.I)
def audit(p,content,binary=False):
    file=p.as_posix()
    ok=PUBLIC|({"拾词.exe"} if binary else EXTRA)
    directories=COMMON if binary else COMMON|SOURCE
    if file not in ok and p.parts[0] not in directories:
        raise ValueError("Unexpected file "+file)
    if set(p.parts)&{"data",".git","__pycache__","WebView","backup","books","build","dist"}:
        raise ValueError("Private directory "+file)
    if p.suffix.lower() in {".sqlite",".db",".dpapi",".docx",".pdf",".log",".env",".pdb",".pyc",".tmp"} and file!="runtime/dictionary.sqlite":
        raise ValueError("Private file "+file)
    if p.parts[0]=="press" and p.name not in {"edition.py","sources.py","reading_pdf.py"}:
        raise ValueError("Unexpected reading data "+file)
    if not file.startswith("runtime/py/") and PRIVATE.search(content):
        raise ValueError("Possible credential "+file)
def pack(files,base,name,folder,binary):
    target=OUT/(PREFIX+"-"+name+".zip")
    with zipfile.ZipFile(target.with_suffix(".tmp"),"w",compression=zipfile.ZIP_DEFLATED) as z:
        for f in sorted(files):
            path=f.relative_to(base)
            data=f.read_bytes()
            audit(path,data,binary)
            z.writestr(folder+"/"+path.as_posix(),data)
    with zipfile.ZipFile(target.with_suffix(".tmp")) as z:
        if z.testzip() is not None:raise IOError("Broken archive")
    target.with_suffix(".tmp").replace(target)
    return hashlib.sha256(target.read_bytes()).hexdigest()+"  "+target.name

def main():
    if subprocess.check_output(["git","status","--porcelain","--untracked-files=no"],cwd=ROOT):
        raise RuntimeError("Commit tracked changes before packaging.")
    OUT.mkdir(exist_ok=True)
    (ROOT/"build").mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=ROOT/"build") as tmp:
        folder=Path(tmp)
        repo=folder/"source"
        subprocess.run(["git","archive","--format=zip","-o",str(folder/"src.zip"),"HEAD"],cwd=ROOT,check=True)
        with zipfile.ZipFile(folder/"src.zip") as z:z.extractall(repo)
        source=[p for p in repo.rglob("*") if p.is_file()]
        sums=[pack(source,repo,"Source","Shici-"+VERSION,False)]
        subprocess.run(["powershell.exe","-NoProfile","-ExecutionPolicy","Bypass","-File",str(repo/"tools"/"build.ps1")],cwd=repo,check=True)
        files=[repo/f for f in PUBLIC|{"拾词.exe"}]
        for name in COMMON:
            files.extend(p for p in (repo/name).rglob("*") if p.is_file())
        sums.append(pack(files,repo,"Windows-x64","Shici",True))
    (OUT/"SHA256SUMS.txt").write_text("\n".join(sums)+"\n",encoding="ascii")
    print("\n".join(sums))
if __name__=="__main__":
    main()
