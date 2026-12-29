using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

// Only the dedicated application writes this ledger. The host opens the same
// account-scoped file read-only and queries task state and posting events separately.
sealed class InboxStore : IDisposable {
    const string Sqlite="winsqlite3.dll";
    [DllImport(Sqlite,CallingConvention=CallingConvention.Cdecl)] static extern int sqlite3_open_v2(byte[] path,out IntPtr db,int flags,IntPtr vfs);
    [DllImport(Sqlite,CallingConvention=CallingConvention.Cdecl)] static extern int sqlite3_close_v2(IntPtr db);
    [DllImport(Sqlite,CallingConvention=CallingConvention.Cdecl)] static extern int sqlite3_busy_timeout(IntPtr db,int ms);
    [DllImport(Sqlite,CallingConvention=CallingConvention.Cdecl)] static extern int sqlite3_prepare_v2(IntPtr db,byte[] text,int size,out IntPtr stmt,IntPtr tail);
    [DllImport(Sqlite,CallingConvention=CallingConvention.Cdecl)] static extern int sqlite3_bind_text16(IntPtr stmt,int index,byte[] val,int length,IntPtr copy);
    [DllImport(Sqlite,CallingConvention=CallingConvention.Cdecl)] static extern int sqlite3_step(IntPtr stmt);
    [DllImport(Sqlite,CallingConvention=CallingConvention.Cdecl)] static extern int sqlite3_finalize(IntPtr stmt);
    [DllImport(Sqlite,CallingConvention=CallingConvention.Cdecl)] static extern int sqlite3_column_count(IntPtr stmt);
    [DllImport(Sqlite,CallingConvention=CallingConvention.Cdecl)] static extern IntPtr sqlite3_column_text16(IntPtr stmt,int col);
    [DllImport(Sqlite,CallingConvention=CallingConvention.Cdecl)] static extern int sqlite3_column_bytes16(IntPtr stmt,int col);
    [DllImport(Sqlite,CallingConvention=CallingConvention.Cdecl)] static extern int sqlite3_changes(IntPtr db);
    readonly FileStream writer;readonly string scope;IntPtr db;
    internal readonly string Instance;
    internal sealed class InputIssue:InvalidOperationException {
        internal readonly string Code;
        internal InputIssue(string code):base(Hint(code)){Code=code;}
        internal static string Hint(string code){
            switch(code){
                case "title":return "待办标题为 1–100 个字符。";
                case "ref":return "来源编号最多 48 个字符。";
                case "person":return "经办人最多 48 个字符。";
                case "date":return "截止日请留空或使用有效的 yyyy-MM-dd 日期。";
                case "note":return "备注最多 160 个字符。";
                case "format":return "请使用不含换行或控制字符的单行文字，首尾不留空格。";
                case "save":return "已改动已存草稿。请先在收件箱点「保存草稿」更新，再按当前内容核验。";
                default:return null;
            }
        }
    }
    internal sealed class Card {
        public string Title,Reference,Assigned,Due,Note;
        public Card(){}
        internal string[] Fields {get{return new[]{Title,Reference,Assigned,Due,Note};}}
        internal void Validate(){
            if(Fields.Any(x=>x==null||x!=x.Trim()||x.Any(c=>Char.IsControl(c)||c==0x2028||c==0x2029||CharUnicodeInfo.GetUnicodeCategory(c)==UnicodeCategory.Format)))throw new InputIssue("format");
            if(Title.Length==0||Title.Length>100)throw new InputIssue("title");
            if(Reference.Length>48)throw new InputIssue("ref");
            if(Assigned.Length>48)throw new InputIssue("person");
            if(Note.Length>160)throw new InputIssue("note");
            DateTime value;
            if(Due!=""&&!DateTime.TryParseExact(Due,"yyyy-MM-dd",CultureInfo.InvariantCulture,DateTimeStyles.None,out value))throw new InputIssue("date");
        }
        internal string Digest(string operation){
            return Hash(operation+"/"+String.Join("",Fields.Select(x=>x.Length.ToString(CultureInfo.InvariantCulture)+":"+x)));
        }
        internal string Details(){return String.Join(Environment.NewLine,new[]{"待办标题："+Title,"来源编号："+Reference,"经办人："+Assigned,"截止日："+Due,"备注："+Note});}
    }
    internal sealed class Item {
        internal string Operation,Created,Finished;internal Card Data;
    }
    internal static string Hash(string text){
        using(var sha=SHA256.Create())return BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(text))).Replace("-","").ToLowerInvariant();
    }
    static byte[] Utf8(string value){return Encoding.UTF8.GetBytes(value+"\0");}
    static void Check(int rc){if(rc!=0)throw new IOException("待办库不可用或已被占用。");}
    List<string[]> Query(string sql,params string[] args){
        IntPtr statement;Check(sqlite3_prepare_v2(db,Utf8(sql),-1,out statement,IntPtr.Zero));
        try{
            for(int i=0;i<args.Length;i++){
                var value=Encoding.Unicode.GetBytes(args[i]+"\0");
                Check(sqlite3_bind_text16(statement,i+1,value,value.Length-2,new IntPtr(-1)));
            }
            var result=new List<string[]>();int columns=sqlite3_column_count(statement);
            for(;;){
                int rc=sqlite3_step(statement);if(rc==101)return result;if(rc!=100)throw new IOException();
                var row=new string[columns];
                for(int i=0;i<columns;i++){
                    var ptr=sqlite3_column_text16(statement,i);int bytes=sqlite3_column_bytes16(statement,i);
                    if(bytes>32768)throw new InvalidDataException();
                    row[i]=ptr==IntPtr.Zero?null:Marshal.PtrToStringUni(ptr,bytes/2);
                }
                result.Add(row);
            }
        }finally{sqlite3_finalize(statement);}
    }
    void OneChange(string sql,params string[] args){Query(sql,args);if(sqlite3_changes(db)!=1)throw new IOException();}
    void Atomic(Action work){
        Query("BEGIN IMMEDIATE");
        try{work();Query("COMMIT");}
        catch{try{Query("ROLLBACK");}catch{}throw;}
    }
    static void LocalOnly(string file){
        if((File.GetAttributes(file)&FileAttributes.ReparsePoint)!=0)throw new InvalidDataException();
    }
    internal InboxStore(string bucket){
        if(!Regex.IsMatch(bucket,@"\A[a-f0-9]{64}\z"))throw new ArgumentException();scope=bucket;
        string account=Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        if(!Path.IsPathRooted(account)||new DriveInfo(Path.GetPathRoot(account)).DriveType!=DriveType.Fixed)throw new IOException();
        string dir=Path.Combine(account,"DSH-Pulse","Inbox-v1");Directory.CreateDirectory(dir);
        LocalOnly(Path.GetDirectoryName(dir));LocalOnly(dir);
        string path=Path.Combine(dir,scope+".sqlite");
        foreach(string suffix in new[]{"",".writer","-journal","-wal","-shm"})if(File.Exists(path+suffix))LocalOnly(path+suffix);
        writer=new FileStream(path+".writer",FileMode.OpenOrCreate,FileAccess.ReadWrite,FileShare.None);
        try{
            Check(sqlite3_open_v2(Utf8(path),out db,2|4|0x10000,IntPtr.Zero));Check(sqlite3_busy_timeout(db,300));
            Query("PRAGMA foreign_keys=ON");Query("PRAGMA trusted_schema=OFF");Query("PRAGMA synchronous=FULL");
            Query("PRAGMA journal_mode=DELETE");
            Atomic(()=>{
                Query("CREATE TABLE IF NOT EXISTS inbox_meta (id INTEGER PRIMARY KEY CHECK(id=1),v INTEGER NOT NULL,bucket TEXT NOT NULL,instance TEXT NOT NULL)");
                Query("INSERT OR IGNORE INTO inbox_meta VALUES (1,1,?,?)",scope,Guid.NewGuid().ToString("N"));
                Query("CREATE TABLE IF NOT EXISTS intents (op TEXT PRIMARY KEY,epoch INTEGER NOT NULL,pid INTEGER NOT NULL,birth TEXT NOT NULL,hwnd TEXT NOT NULL,control TEXT NOT NULL,link TEXT NOT NULL,refkey TEXT NOT NULL,created TEXT NOT NULL)");
                Query("CREATE TABLE IF NOT EXISTS tasks (op TEXT PRIMARY KEY REFERENCES intents(op),refkey TEXT NOT NULL UNIQUE,body TEXT NOT NULL,body_hash TEXT NOT NULL,posted TEXT NOT NULL,finished TEXT)");
                Query("CREATE TABLE IF NOT EXISTS postings (op TEXT PRIMARY KEY REFERENCES intents(op),link TEXT NOT NULL,epoch INTEGER NOT NULL,result TEXT NOT NULL CHECK(result IN ('applied','refused')),observed TEXT NOT NULL,revision INTEGER NOT NULL,changes INTEGER NOT NULL,proof TEXT NOT NULL,reason TEXT NOT NULL,posted TEXT NOT NULL)");
                Query("CREATE TABLE IF NOT EXISTS completions (op TEXT PRIMARY KEY REFERENCES tasks(op),finished TEXT NOT NULL)");
                Query("CREATE TABLE IF NOT EXISTS drafts (id INTEGER PRIMARY KEY CHECK(id=1),token TEXT NOT NULL,body TEXT NOT NULL)");
            });
            Instance=Query("SELECT instance FROM inbox_meta WHERE id=1 AND v=1 AND bucket=?",scope).Single()[0];
            if(!Regex.IsMatch(Instance,@"\A[a-f0-9]{32}\z"))throw new InvalidDataException();
            // The exclusive writer lock proves the previous application cannot commit
            // an orphaned reservation. Close it explicitly, never infer success.
            Atomic(()=>{
                if(Query("SELECT t.op FROM tasks t LEFT JOIN postings p ON p.op=t.op WHERE p.op IS NULL OR p.result<>'applied' LIMIT 1").Count!=0)throw new InvalidDataException();
                Query("INSERT INTO postings SELECT i.op,i.link,i.epoch,'refused','draft',0,0,'','interrupted',? FROM intents i LEFT JOIN postings p ON i.op=p.op WHERE p.op IS NULL",Now());
            });
        }catch{Dispose();throw;}
    }
    static string Now(){return DateTime.UtcNow.ToString("o",CultureInfo.InvariantCulture);}
    byte[] Context(string op){return Encoding.UTF8.GetBytes("Pulse/inbox/v1/"+scope+"/"+Instance+"/"+op);}
    string RefKey(Card card,string op){
        return card.Reference==""?"op:"+op:Hash(scope+"/"+card.Reference.Normalize(NormalizationForm.FormKC).ToUpperInvariant());
    }
    string Protect(string id,Card card){
        return Convert.ToBase64String(ProtectedData.Protect(Encoding.UTF8.GetBytes(new JavaScriptSerializer().Serialize(card.Fields)),Context(id),DataProtectionScope.CurrentUser));
    }
    Card ReadCard(string id,string body){
        byte[] raw=ProtectedData.Unprotect(Convert.FromBase64String(body),Context(id),DataProtectionScope.CurrentUser);
        var values=new JavaScriptSerializer().Deserialize<string[]>(Encoding.UTF8.GetString(raw));
        if(values==null||values.Length!=5)throw new InvalidDataException();
        var card=new Card{Title=values[0],Reference=values[1],Assigned=values[2],Due=values[3],Note=values[4]};
        card.Validate();return card;
    }
    internal Card LoadDraft(out string version){
        var row=Query("SELECT token,body FROM drafts WHERE id=1").SingleOrDefault();
        version=row==null?null:row[0];return row==null?null:ReadCard("draft/"+version,row[1]);
    }
    internal string SaveDraft(string current,Card card){
        card.Validate();var token=Guid.NewGuid().ToString("N");string body=Protect("draft/"+token,card);
        Atomic(()=>{
            if(current==null)OneChange("INSERT INTO drafts VALUES(1,?,?)",token,body);
            else OneChange("UPDATE drafts SET token=?,body=? WHERE id=1 AND token=?",token,body,current);
        });
        return token;
    }
    internal void Discard(string token){
        if(token!=null)Atomic(()=>OneChange("DELETE FROM drafts WHERE id=1 AND token=?",token));
    }
    internal void Reserve(string op,long epoch,int pid,string birth,string hwnd,string control,Card card,string link,string draft){
        card.Validate();if(link!=card.Digest(op))throw new InvalidDataException();
        Atomic(()=>{
            if(draft!=null)OneChange("DELETE FROM drafts WHERE id=1 AND token=?",draft);
            else if(Query("SELECT 1 FROM drafts").Count!=0)throw new InvalidOperationException("已有其他草稿，请重新打开收件箱核对。");
            OneChange("INSERT INTO intents VALUES(?,?,?,?,?,?,?,?,?)",op,epoch.ToString(CultureInfo.InvariantCulture),pid.ToString(CultureInfo.InvariantCulture),birth,hwnd,control,link,RefKey(card,op),Now());
        });
    }
    void RefuseRow(string op,string reason){
        OneChange("INSERT INTO postings SELECT i.op,i.link,i.epoch,'refused','draft',0,0,'',?,? FROM intents i WHERE i.op=? AND NOT EXISTS (SELECT 1 FROM tasks WHERE op=i.op)",reason,Now(),op);
    }
    internal void Release(string op,string reason){
        Atomic(()=>{if(Query("SELECT 1 FROM postings WHERE op=?",op).Count==0)RefuseRow(op,reason);});
    }
    internal string Post(string op,Card card,Func<bool> authorized){
        card.Validate();var link=card.Digest(op);string key=RefKey(card,op);
        string encoded=Protect(op,card);
        string proof=Hash(encoded),reason="posted";
        Atomic(()=>{
            if(Query("SELECT 1 FROM intents i WHERE op=? AND link=? AND refkey=? AND NOT EXISTS(SELECT 1 FROM postings p WHERE p.op=i.op)",op,link,key).Count!=1)throw new InvalidDataException();
            if(!authorized()){reason="expired";RefuseRow(op,reason);return;}
            if(Query("SELECT 1 FROM tasks WHERE refkey=?",key).Count!=0){reason="duplicate";RefuseRow(op,reason);return;}
            string time=Now();
            OneChange("INSERT INTO tasks(op,refkey,body,body_hash,posted) VALUES(?,?,?,?,?)",op,key,encoded,proof,time);
            OneChange("INSERT INTO postings SELECT i.op,i.link,i.epoch,'applied','registered',1,1,?,'created',? FROM intents i WHERE i.op=?",proof,time,op);
            if(!authorized())throw new OperationCanceledException();
        });
        return reason;
    }
    internal void FinishTask(Item entry){
        Atomic(()=>{
            string stamp=Now();
            OneChange("UPDATE tasks SET finished=? WHERE op=? AND finished IS NULL AND posted=? AND EXISTS(SELECT 1 FROM postings p WHERE p.op=tasks.op AND p.proof=tasks.body_hash AND p.result='applied')",stamp,entry.Operation,entry.Created);
            OneChange("INSERT INTO completions VALUES(?,?)",entry.Operation,stamp);
        });
    }
    internal Item Find(string key,bool byOperation){
        if(String.IsNullOrWhiteSpace(key))return null;
        string clause=byOperation?"t.op=?":"t.refkey=?";
        string value=byOperation?key.Trim().ToLowerInvariant():RefKey(new Card{Reference=key.Trim()},"");
        var row=Query(SelectItems+" WHERE "+clause,value).SingleOrDefault();
        return row==null?null:Unpack(row);
    }
    const string SelectItems="SELECT t.op,t.body,t.body_hash,t.posted,t.finished,p.proof,i.link,p.link,p.result,c.finished FROM tasks t JOIN postings p ON p.op=t.op JOIN intents i ON i.op=t.op LEFT JOIN completions c ON c.op=t.op";
    Item Unpack(string[] r){
        if(r[2]!=r[5]||Hash(r[1])!=r[2]||r[6]!=r[7]||r[8]!="applied"||r[4]!=r[9])throw new InvalidDataException();
        var card=ReadCard(r[0],r[1]);
        if(card.Digest(r[0])!=r[6])throw new InvalidDataException();
        return new Item{Operation=r[0],Data=card,Created=r[3],Finished=r[4]};
    }
    internal Item[] Page(bool completed,int index,out int count){
        string condition=completed?"IS NOT NULL":"IS NULL";
        count=Int32.Parse(Query("SELECT COUNT(*) FROM tasks WHERE finished "+condition).Single()[0],CultureInfo.InvariantCulture);
        if(index<0||index>Math.Max(0,(count-1)/25))throw new InvalidOperationException("请返回第一页刷新列表。");
        var rows=Query(SelectItems+" WHERE t.finished "+condition+" ORDER BY t.posted DESC,t.op LIMIT 25 OFFSET ?",(25*index).ToString(CultureInfo.InvariantCulture));
        if(rows.Count!=Math.Min(25,count-25*index))throw new InvalidDataException();
        return rows.Select(Unpack).ToArray();
    }
    public void Dispose(){if(db!=IntPtr.Zero){sqlite3_close_v2(db);db=IntPtr.Zero;}if(writer!=null)writer.Dispose();}
}
