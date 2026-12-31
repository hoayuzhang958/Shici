using System;
using System.IO;
using System.Globalization;
using System.Linq;
using System.Collections.Generic;

namespace Shici {
    // All amounts in SQLite are integer 10^-8 CNY. One million tokens at
    // RMB 0.02 cost 2 units per token, without per-request rounding.
    internal sealed class Billing {
        internal sealed class Usage {
            public int? prompt_tokens {get;set;}
            public int? completion_tokens {get;set;}
            public int? prompt_cache_hit_tokens {get;set;}
            public int? prompt_cache_miss_tokens {get;set;}
            public Details prompt_tokens_details {get;set;}
        }
        internal sealed class Details { public int? cached_tokens {get;set;} }
        const string Schedule="flash-2026-12-31";
        readonly string file;
        static readonly CultureInfo Inv=CultureInfo.InvariantCulture;
        internal static DateTime Now {get{return DateTime.UtcNow.AddHours(8);}}
        static string Day(DateTime t){return t.ToString("yyyy-MM-dd",Inv);}
        static string Num(long n){return n.ToString(Inv);}
        public Billing(string dir){file=Path.Combine(dir,"usage.sqlite");}
        internal static bool Peak(DateTime t){
            if(t.DayOfWeek==DayOfWeek.Saturday||t.DayOfWeek==DayOfWeek.Sunday)return false;
            if(!(t.Hour>=9&&t.Hour<12||t.Hour>=14&&t.Hour<18))return false;
            int d=t.Month*100+t.Day;
            // State Council holiday schedules. Weekend make-up days remain off peak.
            if(t.Year==2026 && (d<=103||d>=215&&d<=223||d>=404&&d<=406||
                d>=501&&d<=505||d>=619&&d<=621||d>=925&&d<=927||d>=1001&&d<=1007))return false;
            if(t.Year==2027 && (d<=103||d>=205&&d<=213||d>=403&&d<=405||
                d>=501&&d<=505||d==609||d==915||d>=1001&&d<=1007))return false;
            return true;
        }
        Database Open(){
            var db=new Database(file);
            try{
                db.Query(@"CREATE TABLE IF NOT EXISTS events(
                  id TEXT PRIMARY KEY, day TEXT NOT NULL, hour INTEGER NOT NULL,
                  kind TEXT, model TEXT, status TEXT, plan TEXT, factor INTEGER,
                  hits INTEGER DEFAULT 0, misses INTEGER DEFAULT 0, output INTEGER DEFAULT 0,
                  cost INTEGER DEFAULT 0, assumed INTEGER DEFAULT 0)");
                db.Query("CREATE INDEX IF NOT EXISTS by_day ON events(day)");
                db.Query("CREATE TABLE IF NOT EXISTS limits(id INTEGER PRIMARY KEY,daily INTEGER,monthly INTEGER)");
                db.Query("INSERT OR IGNORE INTO limits VALUES(1,0,0)");
                return db;
            }catch{db.Dispose();throw;}
        }
        static string Limit(string s){
            decimal x;
            if(string.IsNullOrWhiteSpace(s))return "0";
            if(!decimal.TryParse(s,NumberStyles.AllowDecimalPoint,Inv,out x)||x<0||x>100000||decimal.Round(x,4)!=x)
                throw new ArgumentException("请输入 0 至 100000 的金额，最多四位小数。");
            return Num((long)(x*100000000));
        }
        public void SetLimits(string daily,string monthly){
            using(var db=Open())db.Query("UPDATE limits SET daily=?,monthly=? WHERE id=1",Limit(daily),Limit(monthly));
        }
        static Dictionary<string,string> Totals(Database db,string day){
            return db.Query(@"SELECT daily,monthly,
                (SELECT coalesce(sum(cost),0) FROM events WHERE day=?) AS today,
                (SELECT coalesce(sum(cost),0) FROM events WHERE day BETWEEN ? AND ?) AS month
                FROM limits WHERE id=1",day,day.Substring(0,8)+"01",day).Single();
        }
        public string Begin(bool phrase,string model,DateTime time,bool busy){
            string id=Guid.NewGuid().ToString("N"),day=Day(time);
            using(var db=Open()){
                var b=Totals(db,day);
                long daily=long.Parse(b["daily"]),monthly=long.Parse(b["monthly"]);
                if(daily>0&&long.Parse(b["today"])>=daily)throw new InvalidOperationException("已达到今日费用上限，可在「用量」中调整。");
                if(monthly>0&&long.Parse(b["month"])>=monthly)throw new InvalidOperationException("已达到本月费用上限，可在「用量」中调整。");
                if(busy&&(daily>0||monthly>0))throw new InvalidOperationException("已启用预算保护，请等上次精查完成再试。");
                db.Query(@"INSERT INTO events(id,day,hour,kind,model,status,plan,factor)
                    VALUES(?,?,?,?,?,'unknown',?,?)",id,day,Num(time.Hour),phrase?"phrase":"word",model,Schedule,Peak(time)?"2":"1");
            }
            return id;
        }
        public void Cached(bool phrase){
            var t=Now;
            using(var db=Open())db.Query("INSERT INTO events(id,day,hour,kind,status) VALUES(?,?,?,?,'local')",
                Guid.NewGuid().ToString("N"),Day(t),Num(t.Hour),phrase?"phrase":"word");
        }
        public void Rejected(string id){
            using(var db=Open())db.Query("UPDATE events SET status='rejected' WHERE id=? AND status='unknown'",id);
        }
        public void Complete(string id,Usage u){
            if(u==null||!u.prompt_tokens.HasValue||!u.completion_tokens.HasValue)return;
            int input=u.prompt_tokens.Value,output=u.completion_tokens.Value;
            if(input<0||output<0)return;
            int? reported=u.prompt_cache_hit_tokens??(u.prompt_tokens_details==null?null:u.prompt_tokens_details.cached_tokens);
            if(!reported.HasValue&&u.prompt_cache_miss_tokens.HasValue)reported=input-u.prompt_cache_miss_tokens.Value;
            bool assumed=!reported.HasValue||reported<0||reported>input;
            int hits=assumed?0:reported.Value,miss=input-hits;
            long offPeak=2L*hits+100L*miss+400L*output;
            using(var db=Open())db.Query(@"UPDATE events SET status='ok',hits=?,misses=?,output=?,cost=factor*?,assumed=?
                 WHERE id=? AND status='unknown'",Num(hits),Num(miss),Num(output),Num(offPeak),assumed?"1":"0",id);
        }
        public object Report(string period){
            var now=Now.Date;
            int count=period=="week"?7:period=="thirty"?30:period=="month"?now.Day:1;
            string today=Day(now),start=Day(now.AddDays(1-count));
            string slot=period=="day"?"hour":"day";
            using(var db=Open()){
                var rows=db.Query(@"SELECT "+slot+@" AS slot,kind,sum(cost) AS cost,sum(hits) AS hits,
                  sum(misses) AS misses,sum(output) AS output,sum(status='ok') AS calls,
                  sum(status='local') AS cached,sum(status='unknown') AS missing,
                  sum(status='rejected') AS failed,sum(assumed) AS assumed FROM events
                  WHERE day BETWEEN ? AND ? GROUP BY "+slot+",kind",start,today);
                return new {rows=rows,limits=Totals(db,today),today=today,start=start,count=count,peak=Peak(Now)};
            }
        }
    }
}
