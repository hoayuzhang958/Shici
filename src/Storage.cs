using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Collections.Generic;
using System.Text;
using System.Text.RegularExpressions;
using System.Linq;

namespace Shici {
    // The database connection and prepared statements are never exposed to the page.
    sealed class Database : IDisposable {
        const string dll = "winsqlite3.dll";
        [DllImport(dll)] static extern int sqlite3_open_v2(byte[] name,out IntPtr db,int flags,IntPtr vfs);
        [DllImport(dll)] static extern int sqlite3_close(IntPtr db);
        [DllImport(dll)] static extern IntPtr sqlite3_errmsg16(IntPtr db);
        [DllImport(dll)] static extern int sqlite3_busy_timeout(IntPtr db,int ms);
        [DllImport(dll)] static extern int sqlite3_prepare_v2(IntPtr db,byte[] sql,int length,out IntPtr stmt,IntPtr tail);
        [DllImport(dll)] static extern int sqlite3_bind_text16(IntPtr stmt,int i,[MarshalAs(UnmanagedType.LPWStr)]string s,int len,IntPtr free);
        [DllImport(dll)] static extern int sqlite3_step(IntPtr stmt);
        [DllImport(dll)] static extern int sqlite3_finalize(IntPtr stmt);
        [DllImport(dll)] static extern int sqlite3_column_count(IntPtr stmt);
        [DllImport(dll)] static extern IntPtr sqlite3_column_name16(IntPtr stmt,int i);
        [DllImport(dll)] static extern IntPtr sqlite3_column_text16(IntPtr stmt,int i);
        [DllImport(dll)] static extern int sqlite3_column_bytes16(IntPtr stmt,int i);

        IntPtr handle;
        static byte[] Utf(string text){return Encoding.UTF8.GetBytes(text+"\0");}
        void Check(int rc){
            if(rc!=0)throw new IOException("数据库错误 "+rc+" "+(handle==IntPtr.Zero?"":Marshal.PtrToStringUni(sqlite3_errmsg16(handle))));
        }
        public Database(string path,bool readOnly=false){
            Check(sqlite3_open_v2(Utf(path),out handle,(readOnly?1:6)|0x10000,IntPtr.Zero));
            Check(sqlite3_busy_timeout(handle,3000));
        }
        public List<Dictionary<string,string>> Query(string sql,params string[] args){
            var rows=new List<Dictionary<string,string>>();
            IntPtr stmt;
            Check(sqlite3_prepare_v2(handle,Utf(sql),-1,out stmt,IntPtr.Zero));
            try {
                for(int i=0;i<args.Length;i++){
                    string s=args[i]??"";
                    Check(sqlite3_bind_text16(stmt,i+1,s,s.Length*2,new IntPtr(-1)));
                }
                int n=sqlite3_column_count(stmt),rc;
                var columns=new string[n];
                for(int j=0;j<n;j++) columns[j]=Marshal.PtrToStringUni(sqlite3_column_name16(stmt,j));
                while((rc=sqlite3_step(stmt))==100){
                    var row=new Dictionary<string,string>();
                    for(int i=0;i<n;i++){
                        IntPtr val=sqlite3_column_text16(stmt,i);
                        row[columns[i]]=val==IntPtr.Zero?"":Marshal.PtrToStringUni(val,sqlite3_column_bytes16(stmt,i)/2);
                    }
                    rows.Add(row);
                }
                if(rc!=101) Check(rc);
                return rows;
            } finally {sqlite3_finalize(stmt);}
        }
        public string Scalar(string sql,params string[] args){
            var row=Query(sql,args).FirstOrDefault();
            return row==null?null:row.Values.First();
        }
        public void Dispose(){if(handle!=IntPtr.Zero){sqlite3_close(handle);handle=IntPtr.Zero;}}
    }

    sealed class Lexicon : IDisposable {
        readonly Database db;
        public Lexicon(string path){db=new Database(path,true);}
        Dictionary<string,string> Get(string k){
            return db.Query("SELECT k AS word, sound, meaning, lemma FROM words WHERE k=?",k).FirstOrDefault();
        }
        IEnumerable<string> Roots(string term) {
            var hit=Get(term);
            if(hit!=null && hit["lemma"]!="")yield return hit["lemma"];
            if(term.Length<4)yield break;
            if(term.EndsWith("'s")) yield return term.Substring(0,term.Length-2);
            if(term.EndsWith("ies")||term.EndsWith("ied"))yield return term.Substring(0,term.Length-3)+"y";
            if(term.EndsWith("ing")||term.EndsWith("ed")){
                string stem=term.Substring(0,term.Length-(term.EndsWith("ing")?3:2));
                yield return stem;
                yield return stem+"e";
                if(stem.Length>2 && stem.Last()==stem[stem.Length-2])yield return stem.Substring(0,stem.Length-1);
            }
            if(term.EndsWith("s"))yield return term.Substring(0,term.Length-1);
            if(term.EndsWith("es"))yield return term.Substring(0,term.Length-2);
        }
        public object Find(string term){
            string k=Regex.Replace(term.ToLowerInvariant().Replace('’','\''),@"\s+"," ").Trim();
            if(k.Length==0 || k.Length>150)throw new ArgumentException("请选择一个单词或短语。");
            var exact=Get(k);
            int i=k.IndexOf(' ');
            string first=i<0?k:k.Substring(0,i),tail=i<0?"":k.Substring(i);
            Dictionary<string,string> root=null;
            if(exact==null || i>=0 || exact["lemma"]!=""){
                foreach(string r in Roots(first).Distinct()){
                    if(r==first)continue;
                    var candidate=Get(r+tail);
                    if(candidate!=null){root=candidate;break;}
                }
            }
            return new {key=k, exact=exact, root=root};
        }
        public void Dispose(){db.Dispose();}
    }
}
