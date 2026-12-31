"""Isolated offline checks for article selection, failure recovery and non-destructive PDF output."""
import sys
import tempfile
from pathlib import Path
from datetime import date,timedelta
root=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root/"press"))
import edition as w

def fake(num):
    sentence=("Research and evidence show why this matters. However, the data suggest that results "
              "vary because conditions change. While an experiment can test the effects of a single "
              "change, a new study found that the outcome also depends on the starting point.")
    return {"source":"TIME","title":"Why the starting point matters "+str(num),
            "section":"Ideas","byline":"By Test","date":"2026-12-29","words":900,
            "verification":{"grade":"A"},"signature":"0"*64,"url":f"https://time.com/article/test-{num}/",
            "blocks":[{"kind":"p","text":f"Example {num} in case {idx}. {sentence}"} for idx in range(20)]}

def check():
    with tempfile.TemporaryDirectory(dir=root) as folder:
        tmp=Path(folder)
        db=tmp/"press"
        out=tmp/"materials"
        out.mkdir()
        day=date(2026,12,31)
        articles=[fake(i) for i in range(3)]
        w.save(db/"candidates.json",{"day":str(day),"articles":articles})
        chosen=w.choose(articles,day,[],set())
        legacy=out/("外刊_2026-12-29_TIME_"+w.slug(chosen["title"])+".pdf")
        legacy.write_bytes(b"existing file")
        one=w.run(db,out,offline=True,today=day)["article"]
        assert legacy.read_bytes()==b"existing file" and one["pdf"]!=legacy.name
        pdf=out/one["pdf"]
        assert pdf.read_bytes().startswith(b"%PDF-")
        stat=pdf.stat().st_mtime_ns
        assert w.run(db,out,offline=True,today=day)["status"]=="cached"
        assert pdf.stat().st_mtime_ns==stat and len(list(out.glob("*.pdf")))==2
        pdf.unlink()
        assert w.run(db,out,offline=True,today=day)["article"]["pdf"]==pdf.name and pdf.is_file()
        two=w.run(db,out,change=True,offline=True,today=day)["article"]
        assert two["url"]!=one["url"] and len(list(out.glob("*.pdf")))==3
        reserve=w.run(db,out,offline=True,today=day+timedelta(days=1))
        assert reserve["status"]=="reserve" and len(list(out.glob("*.pdf")))==4
        failed=w.run(db,out,offline=True,today=day+timedelta(days=20))
        assert failed["status"]=="unavailable" and failed["article"]==reserve["article"]
        assert len(w.read(db/"edition.json",{})["history"])==3
        assert w.earlier(fake(1),{("time","why_the_starting_point")})
        print("OK: duplicate, collision, repair, switch, rollover, offline, history and legacy PDF matching")

if __name__=="__main__":
    check()
