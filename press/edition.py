"""Local desktop worker. Output is one UTF-8 JSON message, never untrusted HTML."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys
import tempfile
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace

ROOT=Path(__file__).resolve().parent.parent
sys.path[:0]=[str(ROOT/"press")]
from sources import CN, HOSTS, CODES, canonical, collect, draw_random, evaluate, fp, read, save, Skip

PARAMS=SimpleNamespace(days=7,min_words=650,max_words=2600,min_score=70,
                       max_candidates=8,pool_target=4,strict=False,
                       trust_env=True,proxy=None,timeout=8,deadline=45)
FIELDS=("title","source","date","byline","section","url","words","blocks","signature","topic","verification")


def slug(title):
    plain=unicodedata.normalize("NFKD",title).encode("ascii","ignore").decode()
    return "_".join(re.findall(r"[a-zA-Z0-9]+",plain))[:96].rstrip("_") or "Reading"


def existing_titles(folder):
    # Match the user's earlier PDF naming convention. Do not open or transmit any personal files.
    result=set()
    for path in folder.glob("外刊*.pdf"):
        m=re.fullmatch(r"外刊\d+_(SciAm|Economist|TIME|Guardian)_([a-zA-Z0-9_]+)",path.stem,re.I)
        if m:
            result.add((m[1].casefold(),m[2].casefold().strip("_")))
    return result


def earlier(article,existing):
    title=article["title"]
    forms=[slug(title),slug(re.sub("[^a-zA-Z0-9 ]","",title)),slug(re.sub("[^a-zA-Z0-9 ]"," ",title))]
    return any(CODES[article["source"]].casefold()==code and
               any((text.casefold()+"_").startswith(prefix+"_") for text in forms)
               for code,prefix in existing)


def valid(item):
    return (isinstance(item,dict) and item.get("source") in HOSTS and
            bool(item.get("url")) and canonical(item["url"],item["source"])==item["url"] and
            isinstance(item.get("title"),str) and 0<len(item["title"])<=420 and
            re.fullmatch("[0-9a-f]{64}",item.get("signature","")) and
            all(b.get("kind") in {"p","h2","li"} and isinstance(b.get("text"),str) for b in item["blocks"]))


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def ensure_pdf(article,folder):
    from reading_pdf import make_pdf
    # Never replace existing files. If a name is occupied by a different PDF, choose another.
    folder.mkdir(parents=True,exist_ok=True)
    name=article.get("pdf","")
    if name.startswith("外刊_") and name.endswith(".pdf") and Path(name).name==name and ":" not in name:
        old=folder/name
        if old.is_file() and old.stat().st_size<20_000_000 and sha(old.read_bytes())==article.get("pdfHash"):
            return False
    raw=make_pdf(article)
    if not raw.startswith(b"%PDF-") or not raw.rstrip().endswith(b"%%EOF"):
        raise ValueError("Invalid PDF")
    digest=sha(raw)
    prefix=f'外刊_{article["date"]}_{CODES[article["source"]]}_{slug(article["title"])}'
    for suffix in ["","_"+digest[:10]]+[f"_{digest[:10]}_{n}" for n in range(2,20)]:
        target=folder/(prefix+suffix+".pdf")
        if target.exists():
            if not target.is_file() or target.stat().st_size!=len(raw) or sha(target.read_bytes())!=digest:
                continue
        else:
            with tempfile.NamedTemporaryFile(dir=folder,prefix=".shici-",suffix=".tmp",delete=False) as f:
                temp=Path(f.name)
                f.write(raw)
                f.flush()
                os.fsync(f.fileno())
            try:
                # On Windows rename is atomic and refuses to replace another file.
                if os.name=="nt":
                    os.rename(temp,target)
                else:
                    os.link(temp,target)
            finally:
                temp.unlink(missing_ok=True)
        article.update(pdf=target.name,pdfHash=digest)
        return True
    raise OSError("Filename conflict")


def choose(items,today,history,existing):
    candidates=[]
    for item in items:
        try:
            if valid(item) and not earlier(item,existing):
                candidates.append(evaluate(item,today,PARAMS))
        except (ValueError,TypeError,KeyError,Skip):
            continue
    picked=draw_random(candidates,1,int(today.strftime("%Y%m%d")),history)
    return picked[0] if picked else None


def download(today,path,history,enabled):
    past={a["url"] for a in history}
    pool=[]
    reports=[]
    with ThreadPoolExecutor(max_workers=4) as executor:
        futures=[executor.submit(collect,src,PARAMS,today,past) for src in sorted(enabled)]
        for future in futures:
            articles,report=future.result()
            pool.extend(articles)
            reports.append(report)
    save(path/"last-check.json",dict(day=str(today),sources=reports))
    return pool


def run(path,folder,change=False,offline=False,today=None,enabled=None):
    enabled=set(HOSTS if offline and enabled is None else enabled or ())
    if not enabled or not enabled.issubset(HOSTS):
        raise ValueError("No authorized sources")
    today=today or datetime.now(CN).date()
    day=today.isoformat()
    path.mkdir(parents=True,exist_ok=True)
    state=read(path/"edition.json",{})
    current=state.get("article")
    if current and not valid(current):
        raise ValueError("Invalid saved article")
    if current and current["source"] in enabled and not change and current["day"]==day:
        if ensure_pdf(current,folder):
            save(path/"edition.json",state)
        return {"article":current,"status":"cached"}
    history=state.get("history",[])
    existing=existing_titles(folder)
    cached=read(path/"candidates.json",{})
    prior=[a for a in cached.get("articles",[]) if a.get("source") in enabled]
    batch=prior if cached.get("day")==day else []
    picked=choose(batch,today,history,existing)
    mode="local"
    if not picked and not offline:
        batch=download(today,path,history,enabled)
        mode="online"
        if batch:
            save(path/"candidates.json",{"day":day,"articles":batch})
        picked=choose(batch,today,history,existing)
    if not picked:
        # In case of an outage use a recent unused candidate before falling back to the last issue.
        if cached.get("day")!=day:
            picked=choose(prior,today,history,existing)
            mode="reserve"
        if not picked:
            if current and ensure_pdf(current,folder):
                save(path/"edition.json",state)
            return {"article":current,"status":"unavailable"}
    article={k:picked.get(k,"") for k in FIELDS}
    article["day"]=day
    ensure_pdf(article,folder)
    history.append({k:article[k] for k in ("url","signature","topic","source","title","day")})
    save(path/"edition.json",{"article":article,"history":history})
    return {"article":article,"status":mode}


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("action",choices=["today","next"])
    parser.add_argument("--test",action="store_true")
    parser.add_argument("--sources",required=True)
    args=parser.parse_args()
    enabled={s for s,c in CODES.items() if c in args.sources.split(",")}
    base=ROOT/"build"/"sandbox" if args.test else ROOT/"data"
    dest=base/"materials" if args.test else ROOT.parent/"材料"
    folder=base/"press"
    folder.mkdir(parents=True,exist_ok=True)
    # Guard the entire selection + save, including across two adjacent app sessions.
    import msvcrt
    with (folder/"edition.lock").open("a+b") as lock:
        msvcrt.locking(lock.fileno(),msvcrt.LK_LOCK,1)
        try:
            return run(folder,dest,args.action=="next",args.test,enabled=enabled)
        finally:
            lock.seek(0)
            msvcrt.locking(lock.fileno(),msvcrt.LK_UNLCK,1)


if __name__=="__main__":
    try:
        result=main()
    except Exception as exc:
        result={"status":"error","reason":type(exc).__name__}
    sys.stdout.buffer.write(json.dumps(result,ensure_ascii=False).encode("utf-8"))
