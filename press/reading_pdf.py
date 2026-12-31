"""Typeset the article as selectable text, never as a screenshot."""
from __future__ import annotations

import os
import re
from datetime import date
from functools import lru_cache
from io import BytesIO
from pathlib import Path
from urllib.parse import urlsplit

from reportlab.lib.pagesizes import A4
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas

W,H=A4
M=56
WIDTH=W-2*M
INK="#18202D"
TEXT="#222A36"
BLUE="#115DAA"
MUTED="#515F72"
RULE="#C9D4E1"
FONTS=Path(os.environ.get("WINDIR","C:/Windows"))/"Fonts"
FACE={"Body":"georgia.ttf","Bold":"georgiab.ttf","UI":"segoeui.ttf","Label":"seguisb.ttf",
      "Symbols":"seguisym.ttf","Chinese":"simsun.ttc","Extra":"arial.ttf"}


@lru_cache(None)
def font(name):
    face=TTFont("News"+name,str(FONTS/FACE[name]))
    pdfmetrics.registerFont(face)
    return face


@lru_cache(8192)
def family(name,char):
    for key in dict.fromkeys((name,"UI","Extra","Symbols","Chinese")):
        if not (FONTS/FACE[key]).exists():
            continue
        if ord(char) in font(key).face.charToGlyph:
            return key
    return "UI"


def chunks(text,face):
    value=[]
    last=None
    for char in text:
        key=family(face,char)
        if last and key!=last:
            yield font(last).fontName,"".join(value)
            value=[]
        last=key
        value.append(char)
    if value:
        yield font(last).fontName,"".join(value)


@lru_cache(16000)
def width(text,face,size):
    return sum(pdfmetrics.stringWidth(part,f,size) for f,part in chunks(text,face))


def draw(c,x,top,s,face,size,color=INK,right=False):
    if right:
        x-=width(s,face,size)
    c.setFillColor(color)
    for f,part in chunks(s,face):
        c.setFont(f,size)
        c.drawString(x,H-top,part)
        x+=pdfmetrics.stringWidth(part,f,size)


def wrap(s,face,size,available=WIDTH,balance=False):
    words=[]
    for word in s.split():
        if width(word,face,size)>available:
            buffer=""
            for ch in word:
                if width(buffer+ch,face,size)>available:
                    words.append(buffer)
                    buffer=""
                buffer+=ch
            word=buffer
        words.append(word)
    n=len(words)
    widths=[width(w,face,size) for w in words]
    space=width(" ",face,size)
    # A small raggedness penalty keeps isolated words out of final lines.
    costs=[float("inf")]*n+[0]
    breaks=[0]*n
    for i in reversed(range(n)):
        span=0
        for j in range(i,n):
            span+=widths[j]+(space if j>i else 0)
            if span>available and j>i:
                break
            slack=available-span
            penalty=slack**2
            if j==n-1 and not balance:
                penalty=max(0,.25*available-span)**2 if i else 0
            cost=penalty+costs[j+1]
            if cost<costs[i]:
                costs[i]=cost
                breaks[i]=j+1
    lines=[]
    i=0
    while i<n:
        lines.append(" ".join(words[i:breaks[i]]))
        i=breaks[i]
    return lines


def clip(text,face,size,room):
    if width(text,face,size)<=room:
        return text
    part=text[:130]
    while part and width(part+"...",face,size)>room:
        part=part[:-1]
    return part.rstrip()+"..."


def layout(article,size):
    title_size=26 if len(article["title"])<=110 else 22
    title=wrap(article["title"],"Bold",title_size,balance=True)
    author=article.get("byline") or ""
    parts=date.fromisoformat(article["date"])
    published=parts.strftime("%B ")+str(parts.day)+", "+str(parts.year)
    meta="   ·   ".join(filter(None,(author,published,f'{article["words"]:,} words')))
    by=wrap(meta,"UI",10.5)
    first=78+len(title)*title_size*1.19+len(by)*14+22
    entries=[]
    for i,b in enumerate(article["blocks"]):
        heading=b["kind"]=="h2"
        bullet=b["kind"]=="li"
        face="Bold" if heading else "Body"
        pt=size+2 if heading else size
        leading=pt*(1.35 if heading else 1.48)
        indent=15 if bullet else 0
        lines=wrap(b["text"],face,pt,WIDTH-indent,balance=heading)
        for j,line in enumerate(lines):
            entries.append((i,j,len(lines),line,face,pt,leading,indent,heading,bullet))
    if not entries:
        raise ValueError("empty")
    pages=[]
    # Choose clean breaks globally to avoid single-line paragraph fragments or stranded headings.
    N=len(entries)
    def fits(start,end,top,strict=True):
        if end==N:
            return True
        before,after=entries[end-1],entries[end]
        if before[8]:
            return False
        if before[0]!=after[0]:
            return True
        return not strict or ((before[1]>=1 and after[2]-after[1]>=2) and end-start>=2)

    def options(start,top):
        y=top
        for i in range(start,N):
            block,j,_,_,_,_,leading,_,heading,_=entries[i]
            if j==0 and i>start:
                y+=10.5 if heading else 5.5
            y+=leading
            if y>H-63:
                break
            if fits(start,i+1,top):
                yield i+1,y
    # Minimum number of pages, with balanced bottom margins and a preference for complete paragraphs.
    @lru_cache(None)
    def plan(start):
        if start==N:
            return (0,0,[])
        best=None
        for end,y in reversed(list(options(start,first if start==0 else 62))):
            if end<N and end-start<4:
                continue
            tail=plan(end)
            if tail is None:
                continue
            gap=(H-63-y)
            cost=gap*gap*(.48 if end==N else 1)
            if end<N and entries[end-1][0]==entries[end][0]:
                cost+=2800
            candidate=(1+tail[0],cost+tail[1],[(start,end,y)]+tail[2])
            if best is None or candidate[:2]<best[:2]:
                best=candidate
        return best
    result=plan(0)
    if not result:
        raise ValueError("layout")
    pages=result[2]
    return title,title_size,by,first,entries,pages


def rule(c,y):
    c.setStrokeColor(RULE)
    c.setLineWidth(.65)
    c.line(M,H-y,W-M,H-y)


def make_pdf(article):
    stream=BytesIO()
    c=Canvas(stream,pagesize=A4,pageCompression=1,invariant=True)
    c.setTitle(article["title"])
    c.setAuthor(re.sub(r"^By\s+","",article.get("byline","")) or article["source"])
    c.setSubject(article["source"]+" / "+article["date"]+" / "+article["url"])
    c.setKeywords("Shici "+article["signature"])
    designs=[]
    for pt in (12.2,11.9,11.6,11.35):
        design=layout(article,pt)
        last=design[-1][-1][2]
        designs.append((len(design[-1]),-pt,design))
        if last>H*.74:
            break
    title,tpt,by,first,entries,pages=min(designs,key=lambda x:x[:2])[2]
    count=len(pages)
    host=urlsplit(article["url"]).hostname.removeprefix("www.")
    label=article["source"].upper()
    section=article.get("section","").replace("-"," ").upper()
    if section and section not in {label,"ARTICLE","FEATURE"}:
        label+="    /    "+section
    for page,(start,end,_) in enumerate(pages,1):
        c.setFillColor(BLUE)
        c.roundRect(M,H-47,4,12,1.4,stroke=0,fill=1)
        draw(c,M+11,45,clip(label,"Label",9.7,275),"Label",9.7,BLUE)
        draw(c,W-M,45,"SHICI    /    DAILY READING","Label",8.8,MUTED,True)
        rule(c,59)
        if page==1:
            top=78
            for line in title:
                top+=tpt*1.19
                draw(c,M,top,line,"Bold",tpt)
            top+=5
            for line in by:
                top+=14
                draw(c,M,top,line,"UI",10.5,MUTED)
            top=first
        else:
            top=62
        for i in range(start,end):
            _,j,_,line,face,size,leading,indent,heading,bullet=entries[i]
            if j==0 and i>start:
                top+=10.5 if heading else 5.5
            top+=leading
            if bullet and not j:
                draw(c,M+1,top,"•","UI",size,BLUE)
            draw(c,M+indent,top,line,face,size,INK if heading else TEXT)
        rule(c,H-46)
        link="Read original   /   "+host
        draw(c,M,H-28,link,"Label",9,BLUE)
        c.linkURL(article["url"],(M,24,M+width(link,"Label",9),38),relative=0,thickness=0)
        draw(c,W-M,H-28,f"{page:02d}   /   {count:02d}","Label",9,MUTED,True)
        c.showPage()
    c.save()
    return stream.getvalue()
