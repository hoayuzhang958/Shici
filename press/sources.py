#!/usr/bin/env python3
"""Daily English reading. Public pages only. No model, browser account or paid calls."""
from __future__ import annotations

import email.utils
import hashlib
import html
import json
import os
import random
import re
import tempfile
import time
from collections import Counter
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urljoin, urlsplit
from xml.etree import ElementTree as ET

import requests
from lxml import html as LH

SCI, ECO, TIME, GU = "Scientific American", "The Economist", "TIME", "The Guardian"
NASA = "NASA"
HOSTS = {NASA:"www.nasa.gov", SCI: "www.scientificamerican.com", ECO: "www.economist.com",
         TIME: "time.com", GU: "www.theguardian.com"}
CODES = {NASA:"NASA", SCI: "SciAm", ECO: "Economist", TIME: "TIME", GU: "Guardian"}
FEEDS = {
    NASA: [("/feed/", "rss"), ("/feed/?paged=2", "rss")],
    SCI: [("/latest/", "html"), ("/news/", "backup")],
    TIME: [("/feed/", "rss"), ("/section/ideas/", "html")],
    ECO: [("/latest/rss.xml", "rss"), ("/weeklyedition/", "backup")],
    GU: [("/news/series/the-long-read/rss", "rss"), ("/commentisfree/rss", "rss")],
}
CN = timezone(timedelta(hours=8))
URL_BLACKLIST = re.compile(r"/(podcasts?|audio|video|watch|crossword|puzzle|games?|cartoon|gallery|live|graphic-detail|economic-and-financial-indicators|letters|obituary|sport|sportblog|sponsored|press-releases?)/|sign-up|newsletter|/book-club-|/what-to-watch|/the-year-in-covers|/daily-quiz|/interactive/graphic-detail", re.I)
BAD_TITLE = re.compile(r"^(?:live updates?|watch:|photos?:|the best movies|the best shows|what to watch|in pictures|your daily|the week in|corrections|obituary|quick crossword|the world this week|sponsored|advertisement)\b|\b(?:gift guide|best deals|lottery results|how to watch|photo essay|partner content|paid post)\b", re.I)
LOCK = re.compile(r"subscribe (?:now )?to (?:unlock|continue|keep reading|read (?:the |this )?(?:full|rest|article))|already a subscriber\??\s*(?:log|sign) in|this (?:story|article) is (?:only )?(?:available|exclusive) (?:to|for) subscribers|log in to (?:read|continue)|you.ve reached (?:your|the) (?:free )?(?:article )?limit|continue reading with a subscription|this is a preview of", re.I)
PROMO = re.compile(r"^(?:advertisement$|read more(?:\b|:)|related (?:stories|articles)|sign up (?:now|here|for|to)|subscribe to our|support the guardian|listen to this article|more from time\b|explore more|on supporting science journalism|click here to|get our newsletter|follow us on|correction:|this article appeared in the|this article originally appeared in|this story was republished|editor[’']s note:)", re.I)
WORDS = re.compile(r"[A-Za-z]+(?:[’'\-][A-Za-z]+)*")
END = re.compile(r"""[.!?][”’"'»)\]*■♦\d\s]*$""")
THEMES = [
    ("科技与人工智能", r"\b(ai|tech|technology|computers?|digital|robots?|algorithms?|artificial intelligence|chatbots?|automation|chips?)\b"),
    ("经济与商业", r"\b(econom\w*|trade|business|markets?|prices?|inflation|finance|tax\w*|growth|debt|costs?|capitalism|wealth|tariffs?|banks?)\b"),
    ("心理与健康", r"\b(health|medical|brain\w*|psycholog\w*|sleep|cancer|stress|mental|memory|happiness|anxiety|medicine|depression|loneliness)\b"),
    ("环境与气候", r"\b(climate|energy|glaciers?|warming|el ni.o|wildfires?|environment|carbon|weather|emissions?|flood\w*)\b"),
    ("科学与自然", r"\b(science|research\w*|quantum|matter|astrophysics|astronomy|space|physics|animals?|mathematics|evolution|universe|planets?|biology)\b"),
    ("国际与政治", r"\b(law|government|trump|politic\w*|diploma\w*|election|war|peace|democracy|foreign|military|security|president)\b"),
]
PREFERRED = re.compile(r"\b(ideas|analysis|opinion|commentisfree|long read|leaders|briefing|finance and economics|science and technology|international|essay|feature|explainer)\b", re.I)


class Skip(Exception):
    """A safe, non-sensitive reason for rejecting one input."""


def clean(s):
    # libxml2 may leave HTML5 named entities like &odblac; unexpanded.
    text=re.sub(r"&[a-zA-Z0-9]{2,32};",lambda m:html.unescape(m.group()),s or "")
    return re.sub(r"\s+", " ", text.replace("\u00ad", "")).strip()


def plaintext(s):
    return clean(html.unescape(re.sub(r"<[^>]+>", " ", s or "")))


def fp(text):
    return re.sub(r"[\W_]+", "", text).casefold()


def pubdate(raw):
    if not raw:
        return None
    try:
        return date.fromisoformat(raw.strip()[:10])
    except (ValueError, TypeError, AttributeError):
        try:
            return email.utils.parsedate_to_datetime(raw).date()
        except (ValueError, TypeError, OverflowError, AttributeError):
            return None


def allowed(url, src):
    try:
        u = urlsplit(url)
        return (u.scheme == "https" and u.hostname in {HOSTS[src], HOSTS[src].removeprefix("www."), "www."+HOSTS[src].removeprefix("www.")}
                and not u.username and not u.password and u.port in {None, 443}
                and "\\" not in url)
    except (ValueError, AttributeError):
        return False


def canonical(link, src):
    url = urljoin("https://"+HOSTS[src]+"/", link or "")
    if not allowed(url, src):
        return ""
    path = urlsplit(url).path
    if not path or URL_BLACKLIST.search(path):
        return ""
    types = {
        NASA: r"^/(?:missions|science-research|general|humans-in-space|technology|learning-resources|aeronautics|earth|centers-and-facilities)/(?:[\w-]+/)*[\w-]+/?$",
        SCI: r"^/article/[\w-]+/?$",
        ECO: r"^/[\w-]+/(?:[\w-]+/)?\d{4}/\d{2}/\d{2}/[\w-]+/?$",
        TIME: r"^/(?:article/(?:\d{4}/\d{2}/\d{2}/)?|\d+/)[\w-]+/?$",
        GU: r"^/(?:news|commentisfree|science|environment|technology|business)/\d{4}/[a-z]{3}/\d{2}/[\w-]+/?$",
    }
    if not re.match(types[src], path, re.I):
        return ""
    return "https://"+HOSTS[src]+path.rstrip("/")+("/" if src in (TIME, SCI, NASA) else "")


class Web:
    def __init__(self, args, src):
        self.args, self.src = args, src
        self.s = requests.Session()
        self.s.trust_env = args.trust_env and not args.proxy
        if args.proxy:
            self.s.proxies.update({"https":args.proxy, "http":args.proxy})
        self.s.headers.update({"User-Agent":"Shici/1.0 (+https://github.com/hoayuzhang958/Shici)"})
        # Do not send cookies, account credentials or .netrc secrets.
        self.s.auth = lambda r: r
        self.end = time.monotonic()+args.deadline
        self.requests = 0

    def get(self, url, params=None):
        # Only retry transport errors. No repeat attempts for HTTP refusals or a paywall.
        try:
            return self._get(url,params)
        except Skip as ex:
            if str(ex) not in {"ConnectTimeout","ReadTimeout","ConnectionError","ChunkedEncodingError"} or time.monotonic()+2>=self.end:
                raise
            time.sleep(.6)
            return self._get(url,params)

    def _get(self, url, params=None):
        for _ in range(4):
            if params is None and not allowed(url, self.src):
                raise Skip("跨站跳转")
            if params is not None:
                raise Skip("非官方接口")
            remain = self.end-time.monotonic()
            if remain < .2:
                raise Skip("超出时间预算")
            self.requests += 1
            self.s.cookies.clear()
            try:
                with self.s.get(url, params=params, timeout=min(remain, self.args.timeout),
                                stream=True, allow_redirects=False) as r:
                    if r.is_redirect and params is None:
                        url = urljoin(url, r.headers["Location"])
                        continue
                    if r.status_code != 200:
                        raise Skip("HTTP "+str(r.status_code))
                    buf = bytearray()
                    for chunk in r.iter_content(65536):
                        if time.monotonic()>self.end:
                            raise Skip("超出时间预算")
                        buf.extend(chunk)
                        if len(buf)>7_000_000:
                            raise Skip("页面过大")
                    return bytes(buf), url
            except requests.RequestException as ex:
                raise Skip(type(ex).__name__) from None
        raise Skip("跳转过多")


def feed_items(raw, src):
    if b"<!DOCTYPE" in raw.upper() or b"<!ENTITY" in raw.upper():
        raise Skip("非标准 RSS")
    items = []
    for it in ET.fromstring(raw).iter("item"):
        url = canonical((it.findtext("link") or "").strip(), src)
        if not url:
            continue
        items.append(dict(url=url, title=plaintext(it.findtext("title")),
                    date=it.findtext("pubDate") or "", dek=plaintext(it.findtext("description"))[:360],
                    section=it.findtext("category") or urlsplit(url).path.split("/")[1],
                    byline=it.findtext("{http://purl.org/dc/elements/1.1/}creator") or "",
                    ref=it.findtext("{http://purl.org/rss/1.0/modules/content/}encoded") or ""))
    return items


def listing(raw, src):
    root = LH.fromstring(raw.decode("utf8","replace"))
    items = {}
    for a in root.xpath("//a[@href]"):
        url = canonical(a.get("href"),src)
        if not url:
            continue
        slug = url.rstrip("/").split("/")[-1].replace("-"," ")
        title = clean(a.text_content()) or a.get("aria-label") or slug
        if len(title)>200 or len(title)<12:
            title = slug
        m = re.search(r"/(\d{4})/(\d\d)/(\d\d)/",url)
        day = "-".join(m.groups()) if m else ""
        items.setdefault(url, dict(url=url,title=title,date=day,dek="",
                         section="Ideas" if src==TIME else urlsplit(url).path.split("/")[1]))
    return list(items.values())


def metadata_priority(item, today):
    title=item["title"]
    day=pubdate(item.get("date"))
    if art["source"]==NASA:
        # Engineering case studies often explain constraints through test results and conditions.
        logic+=signals("if|requires?|in order to|to prevent|can cause|ensures?|depending on|enables?")
        evidence+=signals("tests?|tested|testing|results?|measurements?|evaluat(?:e|ed|ion)|demonstrated")
    age=(today-day).days if day else 3
    return (12 if PREFERRED.search(item["section"].replace("-"," ")) else 0) + (
        10 if re.search(r"\b(how|why|explains?|what|behind|lessons?|paradox|effects?|impact|evidence|rise|decline|future|crisis|problem|must|should)\b|\?",title,re.I) else 0
    ) + (4 if item.get("ref") else 0) - min(28,age*2)


def gather(web, today, log):
    src=web.src
    allitems={}
    endpoints=FEEDS[src]
    for path,kind in endpoints:
        if kind=="backup" and allitems:
            continue
        try:
            raw,_=web.get("https://"+HOSTS[src]+path)
            items=feed_items(raw,src) if kind=="rss" else listing(raw,src)
            if src==NASA:
                items=[dict(i,body=i["ref"],ref="") for i in items if i.get("ref")]
            for item in items:
                day=pubdate(item.get("date"))
                if not item["title"] or BAD_TITLE.search(item["title"]):
                    continue
                if day and not 0<=(today-day).days<=web.args.days:
                    continue
                allitems.setdefault(item["url"],item)
            log.append({"entry":path,"links":len(items)})
        except Exception as ex:
            log.append({"entry":path,"error":str(ex) if isinstance(ex,Skip) else type(ex).__name__})
    return sorted(allitems.values(),key=lambda a:-metadata_priority(a,today))

def meta(tree, name):
    return clean(tree.xpath("string((//meta[@name=$n or @property=$n]/@content)[1])",n=name))


def sciam_reference(tree):
    # Secondary comparison only: never use hidden text to fill gaps in the visible article.
    raw=tree.xpath("string(//script[@id='__DATA__'])")
    m=re.search(r"JSON\.parse\(\x60(.*)\x60\)", raw, re.S)
    if not m:
        return {}
    txt=m.group(1)
    for data in (txt,txt.replace("\\\\","\\"),txt.replace("\\\\","\\").replace("\\\x60","\x60")):
        try:
            return json.loads(data)["initialData"]["article"]
        except (ValueError,KeyError,TypeError):
            pass
    return {}


def structured(tree):
    for raw in tree.xpath('//script[@type="application/ld+json"]/text()'):
        try:
            obj=json.loads(raw)
        except ValueError:
            continue
        for o in obj.get("@graph",[obj]) if isinstance(obj,dict) else obj if isinstance(obj,list) else []:
            if isinstance(o,dict) and "Article" in str(o.get("@type")):
                return o
    return {}


def blocks_from(tree, sci=False):
    for el in tree.xpath(".//script|.//style|.//aside|.//nav|.//figure|.//figcaption|.//footer|.//form|.//button|.//noscript|.//*[@hidden or @aria-hidden='true']"):
        el.drop_tree()
    if LOCK.search(clean(tree.text_content())):
        raise Skip("订阅或预览提示")
    xp=".//p | .//h2 | .//h3 | .//h4 | .//li[not(.//p) and not(.//li)] | .//blockquote[not(.//p)]"
    if sci and tree.xpath(".//p[@data-block]"):
        xp=".//p[@data-block] | .//h2[@data-block] | .//h3[@data-block] | .//h4[@data-block] | .//li[not(.//p) and not(.//li)]"
    out=[]
    for n in tree.xpath(xp):
        txt=clean(n.text_content())
        classes=set(n.get("class","").split())
        if not txt or PROMO.search(txt) or "font-graphik-compact" in classes:
            continue
        if n.tag=="p" and {"font-editorial","text-h4"}<=classes:
            continue  # TIME embedded video heading, not the article's h2/h3
        if txt.startswith("This article is from Proof Positive"):
            continue
        if len(txt)<3 or (txt.lower().startswith("by ") and len(txt)<50 and not out):
            continue
        out.append(dict(kind="h2" if n.tag.startswith("h") else ("li" if n.tag=="li" else "p"),text=txt))
    return out


def ref_paras(item, sci):
    if sci:
        return [t for t in (plaintext(chunk["content"]) for chunk in sci.get("content",[])
                if chunk.get("tag")=="p" and isinstance(chunk.get("content"),str) and chunk["content"].strip())
                if not t.startswith("This article is from Proof Positive")]
    if item.get("ref"):
        ref=LH.fragment_fromstring(item["ref"],create_parent="div")
        return [b["text"] for b in blocks_from(ref) if b["kind"]=="p"]
    return []


def paragraphs_match(blocks, reference):
    # Ignore punctuation and very short labels but compare the order of every substantive paragraph.
    a=[fp(b["text"]) for b in blocks if b["kind"]=="p" and len(fp(b["text"]))>=10]
    b=[fp(x) for x in reference if not PROMO.search(x) and len(fp(x))>=10]
    return len(a),len(b),a==b and len(b)>=5


def extract(src, item, raw):
    api=bool(item.get("body"))
    tree=LH.fragment_fromstring(item["body"],create_parent="div") if api else LH.fromstring(raw.decode("utf8","replace"))
    ld=structured(tree)
    sci=sciam_reference(tree) if src==SCI else {}
    containers={
        TIME: ["//article[@id='article-body']","//div[contains(@class,'article-content')]","//article"],
        SCI: ["//article//div[contains(@class,'article__body')]","//article//div[contains(@class,'body-')]"],
        ECO: ["//article//*[@itemprop='articleBody']","//article//div[contains(@class,'article__body')]","//article"],
        GU: ["//*[@id='article-body-blocks']","//*[@data-gu-name='body']","//article//*[@itemprop='articleBody']"],
    }
    if not api:
        for xp in containers[src]:
            found=tree.xpath(xp)
            if found:
                break
        if not found:
            raise Skip("无可靠正文容器")
        body=found[0]
        if LOCK.search(clean(" ".join(tree.xpath("//main//text()[not(ancestor::script or ancestor::style)]")))):
            raise Skip("订阅或预览提示")
        if body.xpath("ancestor-or-self::*[@hidden or @aria-hidden='true']"):
            raise Skip("不可见正文")
        canon=tree.xpath("string(//link[@rel='canonical']/@href)")
        if canon and canonical(canon,src)!=item["url"]:
            raise Skip("正文链接不符")
    else:
        body=tree
    title=meta(tree,"og:title") or clean(tree.xpath("string(//h1)")) or item["title"]
    title=re.sub(r"\s*\|\s*(The Guardian|TIME|The Economist|Scientific American)$","",title).strip()
    if not title or BAD_TITLE.search(title) or re.search(r"just a moment|access denied|verify you are human|robot check",title,re.I):
        raise Skip("标题或页面类型不符")
    published=meta(tree,"article:published_time") or ld.get("datePublished") or sci.get("published_at_date") or tree.xpath("string(//time/@datetime)") or item["date"]
    day=pubdate(published)
    if not day:
        raise Skip("无法确认发布日期")
    author=meta(tree,"author") or item.get("byline","")
    if author.casefold()==src.casefold():
        author=item.get("byline","") or author
    section=meta(tree,"article:section") or sci.get("primary_category") or item["section"]
    dek=meta(tree,"og:description") or meta(tree,"description") or item.get("dek","")
    blocks=blocks_from(body,src==SCI)
    if src==NASA:
        # RSS includes standalone navigation and reference lists after the actual story.
        for pos,b in enumerate(blocks):
            if re.match(r"^(?:references:?$|for more information about NASA|https://www\.nasa\.gov/)",b["text"],re.I):
                blocks=blocks[:pos]
                break
    text=" ".join(b["text"] for b in blocks if b["kind"]!="h2")
    words=len(WORDS.findall(text))
    count,refcount,equal=paragraphs_match(blocks,ref_paras(item,sci))
    check={"paragraphs":count,"reference_paragraphs":refcount,"matches":equal,
           "check":"单一页面结构","grade":"B","provider_restricted":str(ld.get("isAccessibleForFree")).lower()=="false"}
    if src==NASA:
        check["check"]="官方 RSS 正文"
    if refcount>=5:
        if not equal:
            raise Skip("段落对照不一致（网页 %d，对照 %d）"%(count,refcount))
        check.update(grade="A",check="网页与内嵌段落一致" if src==SCI else "网页与 RSS 段落一致")
    if check["provider_restricted"]:
        raise Skip("站点标记受限")
    reported=str(ld.get("wordCount") or item.get("wordcount") or "")
    if reported.isdigit() and int(reported)>0:
        ratio=words/int(reported)
        if ratio<.8 or ratio>1.20:
            raise Skip("页面字数与提取结果不符")
        check["provider_words"]=int(reported)
        if api and abs(1-ratio)<.1:
            check.update(grade="A",check="官方 API 正文及字数核对")
    return dict(source=src,title=title,byline=("By "+author if author and not author.lower().startswith("by ") else author),
                url=item["url"],date=str(day),date_display=str(day),section=section,
                dek=clean(dek),blocks=blocks,words=words,footer_notes=[],verification=check)


def evaluate(art, today, args):
    day=pubdate(art.get("date"))
    if not day or not 0<=(today-day).days<=args.days:
        raise Skip("日期不在范围内")
    n=art["words"]
    minimum=600 if art["source"]==NASA else args.min_words
    if not minimum<=n<=args.max_words:
        raise Skip("篇幅范围外（%d 词）"%n)
    blocks=art["blocks"]
    paras=[b["text"] for b in blocks if b["kind"]!="h2"]
    if len(paras)<5 or len([p for p in paras if len(WORDS.findall(p))>=18])<4:
        raise Skip("有效段落不足")
    if blocks[-1]["kind"]=="h2" or not END.search(paras[-1]) or re.search(r"(\.\.\.|…)\W*$",paras[-1]):
        raise Skip("结尾疑似截断")
    if len(set(map(fp,paras)))<.9*len(paras):
        raise Skip("重复段落过多")
    text=" ".join(paras)
    if LOCK.search(text) or not re.search(r"\b(the|and|that|of)\b",text,re.I):
        raise Skip("非英文主文或含订阅提示")
    title=art["title"]
    topic=next((k for k,p in THEMES if re.search(p,title,re.I)),None)
    if not topic:
        topic=next((k for k,p in THEMES if re.search(p,(art.get("section") or "")+" "+(art.get("dek") or ""),re.I)),"社会与文化")
    # Transparent rule signals, not a model's semantic/evidence judgement.
    def signals(pattern):
        return len(set(re.findall(r"\b(?:"+pattern+r")\b",text.lower())))
    logic=signals("because|therefore|as a result|consequently|one reason|in part|driven by|led to|due to|explains?|means that|leads? to|effects? of|why|depends on")
    evidence=signals("study|studies|data|evidence|research|researchers|survey|surveyed|experiment|according to|analysis|found that|report|reports|estimated|statistics|percent|published")
    nuance=signals("but|however|although|despite|while|instead|yet|whereas|in contrast|on the other hand|rather than|critics|trade-off|unclear|even if")
    if art["source"]==NASA:
        # Engineering case studies often explain constraints through test results and conditions.
        logic+=signals("if|requires?|in order to|to prevent|can cause|ensures?|depending on|enables?")
        evidence+=signals("tests?|tested|testing|results?|measurements?|evaluat(?:e|ed|ion)|demonstrated")
    age=(today-day).days
    timeliness=23 if age<=3 else 18 if age<=7 else 10 if age<=14 else 4
    focus=bool(PREFERRED.search(art["section"].replace("-"," ")) or re.search(
        r"\b(why|how|what|behind|cost|paradox|rise|decline|future|impact|challenge|problem|lesson|crisis|should|must|evidence)\b|\?",title,re.I))
    if art["source"]==NASA:
        focus=focus or bool(re.search(r"explained|research|technical bulletin|^TB ",title,re.I))
    points={"recency":timeliness,"reasoning":min(logic*4,16),"evidence":min(evidence*3,15),
            "contrast":min(nuance*3,12),"focus":10 if focus else 4,
            "length":14 if 800<=n<=1600 else 10 if minimum<=n<=2200 else 4,
            "verification":10 if art["verification"]["grade"]=="A" else 4}
    score=sum(points.values())
    if logic+evidence<3:
        raise Skip("因果或证据信号不足")
    if score<args.min_score:
        raise Skip("低于候选分数线（%d 分）"%score)
    art.update(topic=topic,score=score,signals=points,
               signature=hashlib.sha256(fp(text).encode()).hexdigest(),
               reason="、".join(t for ok,t in [(age<=3,"三天内发布"),(logic>=3,"有因果分析线索"),
                   (evidence>=4,"含研究或数据线索"),(nuance>=4,"有对比转折"),(800<=n<=1600,"篇幅适合精读")] if ok))
    return art

def collect(src, args, today, past):
    web=Web(args,src)
    log={"source":src,"entries":[],"attempts":[],"accepted":0}
    pool=[]
    start=time.monotonic()
    try:
        candidates=gather(web,today,log["entries"])
        log["candidates"]=len(candidates)
        blocked=0
        for item in candidates:
            if len(pool)>=args.pool_target or len(log["attempts"])>=args.max_candidates:
                break
            if item["url"] in past:
                log["historical_skips"]=log.get("historical_skips",0)+1
                continue
            if time.monotonic()>=web.end:
                log["stop"]="超出时间预算"
                break
            row={"url":item["url"]}
            log["attempts"].append(row)
            try:
                if item.get("body"):
                    raw=b""
                else:
                    raw,final=web.get(item["url"])
                    if canonical(final,src)!=item["url"]:
                        raise Skip("跳转至其他文章或订阅页")
                blocked=0
                art=extract(src,item,raw)
                row.update(title=art["title"],words=art["words"],date=art["date"],verification=art["verification"])
                evaluate(art,today,args)
                if args.strict and art["verification"]["grade"]!="A":
                    raise Skip("严格模式需要第二份正文或官方字数佐证")
                row.update(result="accepted",score=art["score"])
                pool.append(art)
            except Exception as ex:
                reason=str(ex) if isinstance(ex,Skip) else type(ex).__name__
                row.update(result="skipped",reason=reason)
                if reason in ("HTTP 403","HTTP 429","HTTP 401","HTTP 451","HTTP 503"):
                    blocked+=1
                    if reason!="HTTP 403" or blocked>=2:
                        log["stop"]="站点限制，停止此来源"
                        break
    except Exception as ex:
        log["error"]=type(ex).__name__
    finally:
        web.s.close()
    log.update(accepted=len(pool),requests=web.requests,seconds=round(time.monotonic()-start,1))
    return pool,log


def draw_random(pool, total, seed=None, history=()):
    """One source per turn, quality-weighted near the top. Stable regardless of network completion order."""
    rng=random.Random(seed) if seed is not None else random.SystemRandom()
    candidates=sorted(pool,key=lambda x:(x["source"],x["url"]))
    recent=list(history[-2:])
    seen_urls={a["url"] for a in history}
    seen_sigs={a["signature"] for a in history if a.get("signature")}
    seen_titles={fp(a["title"]) for a in history if a.get("title")}
    taken=Counter()
    result=[]
    while len(result)<total:
        available=[a for a in candidates if a["url"] not in seen_urls
                   and (not a.get("signature") or a["signature"] not in seen_sigs)
                   and fp(a["title"]) not in seen_titles]
        if not available:
            break
        if total==1 and any(a.get("verification",{}).get("grade")=="A" for a in available):
            available=[a for a in available if a.get("verification",{}).get("grade")=="A"]
        def merit(a):
            penalty=(6 if recent and recent[-1]["source"]==a["source"] else 0)
            if a.get("topic") and any(r.get("topic")==a["topic"] for r in recent):
                penalty+=8
            return a.get("score",0)-penalty
        floor=min(taken[a["source"]] for a in available)
        # Never let source completion order determine the choice for --draw 1.
        turn=[a for a in available if taken[a["source"]]==floor]
        best=max(map(merit,turn))
        good=[a for a in turn if merit(a)>=best-12]
        sources=sorted({a["source"] for a in good})
        s=rng.choices(sources,weights=[1/(1+(best-max(merit(a) for a in good if a["source"]==x))/5) for x in sources])[0]
        group=[a for a in good if a["source"]==s]
        a=rng.choices(group,weights=[1/(1+(best-merit(x))/4) for x in group])[0]
        idx=len(result)+1
        short="_".join(re.findall("[A-Za-z0-9]+",a["title"])[:6])[:52]
        result.append(dict(a,index=idx,pdf_filename=f"外刊{idx:02d}_{CODES[s]}_{short}.pdf"))
        taken[s]+=1
        seen_urls.add(a["url"])
        if a.get("signature"):
            seen_sigs.add(a["signature"])
        seen_titles.add(fp(a["title"]))
        recent=(recent+[a])[-2:]
    return result


def save(path, data):
    path.parent.mkdir(parents=True,exist_ok=True)
    content=data if isinstance(data,str) else json.dumps(data,ensure_ascii=False,indent=2)
    with tempfile.NamedTemporaryFile("w",encoding="utf-8",dir=path.parent,delete=False) as f:
        f.write(content)
    os.replace(f.name,path)


def read(path, default):
    return json.loads(path.read_text(encoding="utf-8-sig")) if path.exists() else default
