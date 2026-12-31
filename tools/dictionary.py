"""Build the offline dictionary from skywind3000/ECDICT (ecdict.csv, MIT)."""
import csv
import re
import sqlite3
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

# Small, hand-written reading glosses for frequent collocations.
phrases = {
    'account for': '占（一定数量或比例）；解释……的原因；对……负责',
    'in the long run': '从长远来看；长久而言',
    'in the short run': '从短期来看',
    'take a break': '休息一下；暂时停下来',
    'take for granted': '认为……理所当然；想当然地认为',
    'make a difference': '产生影响；起作用',
    'make room for': '给……腾出空间；为……留出时间',
    'make time for': '为……抽出时间',
    'give rise to': '引起；导致',
    'be subject to': '受……影响；须遵守……；可能遭受……',
    'at the expense of': '以……为代价；由……付费',
    'in light of': '考虑到；鉴于',
    'in the light of': '考虑到；鉴于',
    'make ends meet': '使收支平衡；勉强维持生计',
    'fall short of': '未达到；低于预期',
    'look forward to': '期待；盼望（后接名词或动名词）',
    'come up with': '提出；想出；设法拿出',
    'in terms of': '就……而言；从……方面看',
    'as a result of': '由于；作为……的结果',
    'as a result': '因此；结果',
    'in spite of': '尽管；不顾',
    'in pursuit of': '为了追求……',
    'in contrast to': '与……形成对比',
    'pay attention to': '注意；留心',
    'keep in mind': '记住；牢记',
    'phase out': '逐步淘汰；分阶段停止使用',
    'a third of': '……的三分之一',
    'turn out': '结果是；最终成为；出席',
    'point out': '指出；指明',
    'put off': '推迟；使反感',
    'set aside': '留出；暂时搁置',
    'go for a walk': '去散步',
    'take a walk': '散步；走一走',
    'get back to': '回到；重新开始；稍后回复',
    'as well as': '以及；和……一样好',
    'comfort blanket':'安慰物；使人有安全感的事物',
    'confide in':'向……倾诉心事；信任',
    'in the face of':'面对……；尽管有……',
    'in order to':'为了；以便',
    'lead to':'导致；通向',
    'take advantage of':'利用；占……的便宜',
    'take into account':'把……考虑在内',
    'a great deal of':'大量的；许多（修饰不可数名词）',
    'a wide range of':'各种各样的；范围广泛的',
    'play a role in':'在……中起作用',
    'focus on':'集中注意力于；聚焦于',
    'on the other hand':'另一方面',
    'one step at a time':'一步一步地；循序渐进',
    'little by little':'一点一点地；逐渐地',
    'day by day':'一天天地；逐日',
    'a sense of':'一种……感',
    'slow down':'放慢速度；慢下来',
}

def normalize(s):
    return ' '.join(s.lower().replace('’',"'").split())

def entries(file):
    for r in csv.DictReader(file):
        k = normalize(r['word'])
        m = r['translation'].replace(r'\n', '\n').strip()
        if not k or not m:
            continue
        form = re.search(r'(?:^|/)0:([^/]+)',r['exchange'])
        lemma = normalize(form[1]) if form else ''
        yield k, r['phonetic'].strip(), m, lemma if k != lemma else '', 1 if k==r['word'] else 0

def main():
    path = Path(sys.argv[1]) if len(sys.argv)>1 else ROOT/'build/ecdict.csv'
    dest = ROOT/'runtime/dictionary.sqlite'
    build = ROOT/'build/dictionary-new.sqlite'
    build.parent.mkdir(exist_ok=True)
    db = sqlite3.connect(build)
    db.executescript('''
    PRAGMA journal_mode=off;
    PRAGMA synchronous=off;
    PRAGMA cache_size=-110000;
    DROP TABLE IF EXISTS words;
    CREATE TABLE words (k TEXT PRIMARY KEY, sound TEXT, meaning TEXT, lemma TEXT, priority INTEGER) WITHOUT ROWID;
    ''')
    sql = """INSERT INTO words VALUES(?,?,?,?,?) ON CONFLICT(k) DO UPDATE SET
             sound=excluded.sound,meaning=excluded.meaning,lemma=excluded.lemma,priority=excluded.priority
             WHERE excluded.priority>words.priority"""
    with path.open(encoding='utf-8-sig',newline='') as f:
        db.executemany(sql,entries(f))
    db.executemany(sql,((k,'',v,'',2) for k,v in phrases.items()))
    db.commit()
    count = db.execute("select count(*),sum(instr(k,' ')>0) from words").fetchone()
    assert count[0]>600000 and db.execute("pragma integrity_check").fetchone()[0]=='ok'
    db.close()
    build.replace(dest)
    print('words and phrases, multiword entries:', count)
if __name__=='__main__':
    main()
