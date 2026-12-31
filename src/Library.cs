using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using System.Xml;
using System.Xml.Linq;

namespace Shici {
    sealed class Library : IDisposable {
        readonly Database db;
        readonly Lexicon lex;
        public readonly string Files;
        public static JavaScriptSerializer Json(){return new JavaScriptSerializer {MaxJsonLength=48000000};}
        static string Stamp(){return DateTimeOffset.UtcNow.ToUnixTimeMilliseconds().ToString();}
        public Library(string dir,string resources){
            Files=Path.Combine(dir,"books");
            Directory.CreateDirectory(Files);
            string path=Path.Combine(dir,"study.sqlite");
            db=new Database(path);
            db.Query("CREATE TABLE IF NOT EXISTS books(id TEXT PRIMARY KEY,title TEXT,kind TEXT,body TEXT,pos TEXT,stamp INTEGER)");
            db.Query("CREATE TABLE IF NOT EXISTS cards(word TEXT PRIMARY KEY,payload TEXT,due INTEGER)");
            db.Query("CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY,v TEXT)");
            lex=new Lexicon(Path.Combine(resources,"dictionary.sqlite"));
            try {
                string backup=Path.Combine(dir,"backup");
                Directory.CreateDirectory(backup);
                string daily=Path.Combine(backup,DateTime.Today.ToString("yyyy-MM-dd")+".sqlite");
                if(!File.Exists(daily) && db.Scalar("SELECT 1 FROM books UNION SELECT 1 FROM cards LIMIT 1")!=null){
                    db.Query("VACUUM INTO ?",daily);
                    foreach(var old in Directory.GetFiles(backup,"????-??-??.sqlite").OrderByDescending(s=>s).Skip(7))
                        if(Regex.IsMatch(Path.GetFileName(old),@"^\d{4}-\d\d-\d\d\.sqlite$"))File.Delete(old);
                }
            } catch(IOException){/* A locked backup must not block reading. */}
        }
        public string Time {get{return db.Scalar("SELECT v FROM settings WHERE k='time'")??"";}}
        public void SetTime(string v){db.Query("INSERT OR REPLACE INTO settings VALUES('time',?)",v);}
        public static int Pending(string path){
            if(!File.Exists(path))return 0;
            using(var data=new Database(path,true)) {
                if(String.IsNullOrEmpty(data.Scalar("SELECT v FROM settings WHERE k='time'")))return 0;
                return Int32.Parse(data.Scalar("SELECT count(*) FROM cards WHERE due<=?",Stamp()));
            }
        }
        static string Hash(Stream stream){
            using(var sha=SHA256.Create())return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-","").ToLowerInvariant();
        }
        static string GetText(XElement element,XNamespace w){
            var b=new StringBuilder();
            foreach(var n in element.Descendants()){
                if(n.Name==w+"t")b.Append(n.Value);
                else if(n.Name==w+"tab"||n.Name==w+"br")b.Append(" ");
            }
            return b.ToString().Trim();
        }
        static string ReadWord(Stream s){
            var blocks=new List<object>();
            using(var archive=new ZipArchive(s,ZipArchiveMode.Read,true)){
                var entry=archive.GetEntry("word/document.xml");
                if(entry==null || entry.Length>40*1024*1024)throw new InvalidDataException("无法读取此 Word 的正文，请另存为普通 .docx。");
                XDocument doc;
                using(var f=entry.Open())
                using(var x=XmlReader.Create(f,new XmlReaderSettings {DtdProcessing=DtdProcessing.Prohibit,XmlResolver=null,MaxCharactersInDocument=40000000}))
                    doc=XDocument.Load(x);
                XNamespace w=doc.Root.Name.Namespace;
                var body=doc.Root.Element(w+"body");
                if(body==null)throw new InvalidDataException("Word 缺少正文。");
                foreach(var e in body.Elements()){
                    if(e.Name==w+"tbl"){
                        var rows=e.Elements(w+"tr").Select(row=>row.Elements(w+"tc")
                            .Select(cell=>GetText(cell,w)).ToArray()).Where(row=>row.Any(c=>c!="")).ToArray();
                        if(rows.Length>0)blocks.Add(new{type="table",rows=rows});
                        continue;
                    }
                    string text=GetText(e,w);
                    if(text=="")continue;
                    var style=e.Descendants(w+"pStyle").FirstOrDefault();
                    string v=style==null?"":(string)style.Attribute(w+"val")??"";
                    bool heading=Regex.IsMatch(v,@"^(Heading|标题|Title|[1-3]$)",RegexOptions.IgnoreCase)
                        ||Regex.IsMatch(text,@"^(Passage\s+\d+|参考答案汇总)$",RegexOptions.IgnoreCase);
                    blocks.Add(new{type=heading?"h":"p",text=text});
                }
            }
            if(blocks.Count==0)throw new InvalidDataException("未找到可读文字，可以粘贴英文或拖入文字版 PDF。");
            return Json().Serialize(blocks);
        }
        public object Import(string path){
            var file=new FileInfo(path);
            string kind=file.Extension.ToLowerInvariant().TrimStart('.');
            if(kind!="docx" && kind!="pdf" && kind!="txt")throw new ArgumentException("支持 .docx、.pdf 和 .txt，旧版 .doc 请先另存为 .docx。");
            if(file.Length==0 || file.Length>(kind=="txt"?8L:180L)*1024*1024)throw new ArgumentException("文件为空或过大。PDF 和 Word 限 180 MB，TXT 限 8 MB。");
            string title=Path.GetFileNameWithoutExtension(file.Name);
            using(var s=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.ReadWrite|FileShare.Delete)){
                var id=Hash(s);
                s.Position=0;
                if(db.Scalar("SELECT 1 FROM books WHERE id=?",id)!=null)return new{id=id,exists=true};
                string body="";
                if(kind=="pdf"){
                    byte[] head=new byte[1024];int got=s.Read(head,0,head.Length);s.Position=0;
                    if(!Encoding.ASCII.GetString(head,0,got).Contains("%PDF-"))throw new InvalidDataException("这个文件没有 PDF 文件头。");
                    string dest=Path.Combine(Files,id+".pdf");
                    using(var output=new FileStream(dest,FileMode.Create,FileAccess.Write,FileShare.None))s.CopyTo(output);
                }else if(kind=="docx")body=ReadWord(s);
                else {
                    using(var reader=new StreamReader(s,Encoding.UTF8,true,8192,true))body=reader.ReadToEnd();
                    if(body.Contains("\ufffd")){s.Position=0;using(var r=new StreamReader(s,Encoding.GetEncoding(936),true,8192,true))body=r.ReadToEnd();}
                    if(String.IsNullOrWhiteSpace(body))throw new InvalidDataException("没有读到文字。");
                }
                return Add(id,title,kind,body);
            }
        }
        object Add(string id,string title,string kind,string body){
            bool exists=db.Scalar("SELECT 1 FROM books WHERE id=?",id)!=null;
            if(!exists)db.Query("INSERT INTO books VALUES(?,?,?,?,?,?)",id,title,kind,body,"{}",Stamp());
            return new{id=id,exists=exists};
        }
        public Press.Article ReadEdition(string id){
            string body=db.Scalar("SELECT body FROM books WHERE kind='edition' AND id=?",id);
            return body==null?null:Json().Deserialize<Press.Article>(body);
        }
        public object StoreEdition(Press.Article article){
            string id;
            using(var m=new MemoryStream(Encoding.UTF8.GetBytes("edition\n"+article.url)))id=Hash(m);
            string body=Json().Serialize(article);
            var entry=db.Query("SELECT pos,body FROM books WHERE kind='edition' AND id=?",id).FirstOrDefault();
            string current=db.Scalar("SELECT v FROM settings WHERE k='edition'");
            if(entry==null||entry["body"]!=body||current!=id){
                db.Query("BEGIN IMMEDIATE");
                try{
                    db.Query(@"INSERT INTO books VALUES(?,?,'edition',?,'{}',?)
                        ON CONFLICT(id) DO UPDATE SET title=excluded.title,body=excluded.body,stamp=excluded.stamp
                        WHERE books.kind='edition'",id,article.title,body,Stamp());
                    db.Query("INSERT OR REPLACE INTO settings VALUES('edition',?)",id);
                    db.Query("COMMIT");
                }catch{db.Query("ROLLBACK");throw;}
            }
            return new{id=id,title=article.title,kind="edition",pos=entry==null?"{}":entry["pos"],
                day=article.day,date=article.date,source=article.source,words=article.words};
        }
        public object Run(Dictionary<string,string> msg){
            string id=msg.ContainsKey("id")?msg["id"]:"";
            switch(msg["op"]){
                case "start":
                    return new{books=db.Query("SELECT id,title,kind,pos FROM books ORDER BY stamp DESC"),
                       edition=db.Scalar("SELECT v FROM settings WHERE k='edition'"),
                       cards=db.Query("SELECT payload FROM cards ORDER BY rowid DESC").Select(r=>r["payload"]).ToArray(),
                       time=Time, last=db.Scalar("SELECT v FROM settings WHERE k='last'")};
                case "read": return db.Scalar("SELECT body FROM books WHERE id=?",id);
                case "paste":
                    string text=msg["text"].Trim();
                    if(text.Length==0||text.Length>2000000)throw new ArgumentException("请粘贴有效的文字（最多 200 万字）。");
                    using(var m=new MemoryStream(Encoding.UTF8.GetBytes(text)))return Add(Hash(m),msg["title"],"txt",text);
                case "position":
                    db.Query("UPDATE books SET pos=?,stamp=? WHERE id=?",msg["pos"],Stamp(),id);
                    db.Query("INSERT OR REPLACE INTO settings VALUES('last',?)",id);
                    return true;
                case "remove":
                    if(!Regex.IsMatch(id,"^[0-9a-f]{64}$"))throw new ArgumentException("文档编号无效。");
                    if(id==db.Scalar("SELECT v FROM settings WHERE k='edition'"))throw new ArgumentException("当前外刊请用「换一篇」更新。");
                    if(db.Scalar("SELECT kind FROM books WHERE id=?",id)=="pdf"){
                        string pdf=Path.Combine(Files,id+".pdf");
                        if(File.Exists(pdf))File.Delete(pdf);
                    }
                    db.Query("DELETE FROM books WHERE id=?",id);
                    return true;
                case "lookup":return lex.Find(msg["word"]);
                case "save":
                    long due;
                    if(!Int64.TryParse(msg["due"],out due)||String.IsNullOrWhiteSpace(msg["word"]))throw new ArgumentException("卡片信息不完整。");
                    db.Query("INSERT INTO cards VALUES(?,?,?) ON CONFLICT(word) DO UPDATE SET payload=excluded.payload,due=excluded.due",
                        msg["word"],msg["card"],msg["due"]);
                    return true;
                case "forget": db.Query("DELETE FROM cards WHERE word=?",msg["word"]);return true;
                default:throw new ArgumentException("未知操作。");
            }
        }
        public void Dispose(){lex.Dispose();db.Dispose();}
    }
}
