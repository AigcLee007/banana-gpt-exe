// Dedicated, non-elevated Windows x64 helper. Never send global keystrokes or use the clipboard.
using System;
using System.IO;
using System.Drawing;
using System.Text;
using System.Diagnostics;
using System.Threading;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Windows.Automation;
using System.Windows.Forms;
using H = System.IntPtr;

static class WindowAgent {
    delegate bool Visit(H hwnd,H arg);
    [DllImport("user32.dll")] static extern bool EnumWindows(Visit visit,H arg);
    [DllImport("user32.dll")] static extern bool EnumChildWindows(H h,Visit visit,H arg);
    [DllImport("user32.dll")] static extern int GetWindowThreadProcessId(H h,out int pid);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(H h);
    [DllImport("user32.dll")] static extern bool IsWindowEnabled(H h);
    [DllImport("user32.dll")] static extern bool IsIconic(H h);
    [DllImport("user32.dll")] static extern H GetForegroundWindow();
    [DllImport("user32.dll")] static extern H GetAncestor(H h,int relation);
    [DllImport("user32.dll")] static extern H WindowFromPoint(Point point);
    [DllImport("user32.dll")] static extern int GetWindowLong(H h,int key);
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(H h);
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(H value);
    [DllImport("user32.dll")] static extern bool GetWindowRect(H h,out Rect rect);
    [DllImport("user32.dll")] static extern bool GetClientRect(H h,out Rect rect);
    [DllImport("user32.dll")] static extern bool ClientToScreen(H h,ref Point point);
    [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref Input data);
    [DllImport("user32.dll")] static extern bool GetGUIThreadInfo(int thread,ref Gui data);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(H h,StringBuilder name,int count);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern H SendMessageTimeout(H h,uint msg,H w,H l,int flags,int timeout,out H result);
    [DllImport("advapi32.dll")] static extern bool OpenProcessToken(H process,uint access,out H token);
    [DllImport("advapi32.dll")] static extern bool GetTokenInformation(H token,int kind,out int elevated,int size,out int count);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(H h);
    [StructLayout(LayoutKind.Sequential)] struct Input { public int size; public uint time; }
    [StructLayout(LayoutKind.Sequential)] internal struct Rect { public int left,top,right,bottom; }
    [StructLayout(LayoutKind.Sequential)] struct Gui { public int size,flags; public H active,focus,capture,menu,move,caret; public Rect rect; }
    static void Require(bool ok){if(!ok)throw new InvalidOperationException();}
    static string Class(H h){var s=new StringBuilder(128);GetClassName(h,s,s.Capacity);return s.ToString();}
    static bool Normal(Process process){
        H token;
        if(!OpenProcessToken(process.Handle,8,out token))return false;
        try {int elevated,size;return GetTokenInformation(token,20,out elevated,4,out size)&&elevated==0;}
        finally{CloseHandle(token);}
    }
    internal static uint Last(){
        var input=new Input{size=Marshal.SizeOf(typeof(Input))};
        Require(GetLastInputInfo(ref input));return input.time;
    }
    static H Send(H h,uint msg,int arg,H data){
        H result;
        Require(SendMessageTimeout(h,msg,new H(arg),data,0x22,300,out result)!=H.Zero);
        return result;
    }
    static bool Editor(H child){
        string cls=Class(child);
        return (cls=="Edit"||cls=="RichEditD2DPT"||cls=="RichEditD2D") &&
            IsWindowEnabled(child)&&IsWindowVisible(child)&&(GetWindowLong(child,-16)&0x820)==0;
    }
    internal sealed class Target {
        public H window,edit;
        public int pid,thread;
        public long born;
        public Rect bounds,area;
        public uint dpi;
        public override string ToString(){
            return "记事本 · 进程 "+pid+" · 左上角 ("+bounds.left+", "+bounds.top+") · "+(bounds.right-bounds.left)+" × "+(bounds.bottom-bounds.top);
        }
        public bool Foreground(){return GetForegroundWindow()==window;}
        public void Guard(uint last){
            int id;
            Rect now,box;
            Require(!stop && !pause && last==Last() && Foreground() && IsWindowEnabled(window) && !IsIconic(window) &&
                GetWindowThreadProcessId(window,out id)!=0 && id==pid && GetWindowThreadProcessId(edit,out id)==thread &&
                id==pid && GetAncestor(edit,2)==window && Editor(edit) && GetDpiForWindow(window)==dpi &&
                GetWindowRect(window,out now)&&now.Equals(bounds)&&GetWindowRect(edit,out box)&&box.Equals(area));
            using(var p=Process.GetProcessById(pid))Require(p.StartTime.ToFileTimeUtc()==born);
            var gui=new Gui{size=Marshal.SizeOf(typeof(Gui))};
            Require(GetGUIThreadInfo(thread,ref gui)&&gui.focus==edit&&gui.active==window&&
                gui.capture==H.Zero&&gui.menu==H.Zero&&gui.move==H.Zero);
            // Reject occlusion including an intervening foreground popup.
            Rect r;Require(GetClientRect(edit,out r)&&r.right>40&&r.bottom>40);
            foreach(int x in new[]{12,r.right/2,r.right-12})
                foreach(int y in new[]{12,r.bottom/2,r.bottom-12}){
                    var point=new Point(x,y);
                    Require(ClientToScreen(edit,ref point)&&WindowFromPoint(point)==edit);
                }
        }
        public void Observe(){
            var a=AutomationElement.FromHandle(edit);
            Require(a.Current.ProcessId==pid&&!a.Current.IsPassword&&a.Current.IsEnabled&&!a.Current.IsOffscreen);
            var type=a.Current.ControlType;
            Require(type==ControlType.Edit||type==ControlType.Document);
        }
        public bool Matches(string expected){
            int size=Send(edit,14,0,H.Zero).ToInt32();
            if(size!=expected.Length)return false;
            H bytes=Marshal.AllocHGlobal(2*(size+1));
            try {
                return Send(edit,13,size+1,bytes).ToInt32()==size && Marshal.PtrToStringUni(bytes,size)==expected;
            } finally { Marshal.FreeHGlobal(bytes); }
        }
        public void Click(uint last){
            Guard(last);
            var point=new H((16<<16)|16);
            Send(edit,0x201,1,point);
            // Always release a button on the original control only.
            Send(edit,0x202,0,point);
            Guard(last);
        }
        public void Type(uint last,char letter,string prefix){
            Guard(last);
            Require(Matches(prefix));
            int selection=Send(edit,0xb0,0,H.Zero).ToInt32();
            Require((selection&65535)==prefix.Length && (selection>>16)==prefix.Length);
            Guard(last);
            Require(!stop&&!pause);
            Send(edit,0x102,letter,H.Zero);
            Require(Matches(prefix+letter));
        }
    }
    internal static List<Target> List(){
        var result=new List<Target>();
        EnumWindows(delegate(H top,H unused){
            try{
                if(Class(top)!="Notepad"||!IsWindowVisible(top)||IsIconic(top)||!IsWindowEnabled(top))return true;
                int pid;GetWindowThreadProcessId(top,out pid);
                using(var p=Process.GetProcessById(pid)){
                    var path=p.MainModule.FileName;
                    var system=Path.Combine(Environment.SystemDirectory,"notepad.exe");
                    var apps=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),"WindowsApps","Microsoft.WindowsNotepad_");
                    if(!(path.Equals(system,StringComparison.OrdinalIgnoreCase)||
                       (path.StartsWith(apps,StringComparison.OrdinalIgnoreCase)&&path.EndsWith(@"__8wekyb3d8bbwe\Notepad\Notepad.exe",StringComparison.OrdinalIgnoreCase))))return true;
                    if(!Normal(p))return true;
                    EnumChildWindows(top,delegate(H child,H arg){
                        if(!Editor(child))return true;
                        var t=new Target{pid=pid,window=top,edit=child,dpi=GetDpiForWindow(top),born=p.StartTime.ToFileTimeUtc()};
                        int childPid;t.thread=GetWindowThreadProcessId(child,out childPid);
                        if(childPid==pid&&t.dpi!=0&&GetWindowRect(top,out t.bounds)&&GetWindowRect(child,out t.area))result.Add(t);
                        return true;
                    },H.Zero);
                }
            }catch{}
            return result.Count<32;
        },H.Zero);
        return result;
    }
    internal static volatile bool stop,pause;
    internal static string prefix="";
    internal static string outcome="cancelled";
    internal static void Report(string state){Console.WriteLine(state+":"+prefix.Length);Console.Out.Flush();}
    [STAThread] public static void Main(){
        try{
            Require(Environment.Is64BitProcess&&Normal(Process.GetCurrentProcess()));
            SetProcessDpiAwarenessContext(new H(-4));
            string line=Console.ReadLine();
            Require(line!=null && line.Length<2048);
            string text=Encoding.UTF8.GetString(Convert.FromBase64String(line.Substring(1)));
            Require(text.Length>0&&text.Length<=240);
            foreach(char c in text)Require(!Char.IsControl(c)&&!Char.IsSurrogate(c));
            var inputThread=new Thread(delegate(){
                while(true){
                    string message=Console.ReadLine();
                    if(message=="pause"){pause=true;continue;}
                    stop=true;return;
                }
            });
            inputThread.IsBackground=true;inputThread.Start();
            Application.EnableVisualStyles();
            Application.Run(new Controller(text,line[0]=='1'));
        }catch{outcome="blocked";}
        Report(outcome);
    }
    sealed class Controller:Form{
        ComboBox windows=new ComboBox{DropDownStyle=ComboBoxStyle.DropDownList};
        CheckBox observe=new CheckBox{Text="允许检查空白编辑区并在本机逐字回读"};
        CheckBox click=new CheckBox{Text="允许在编辑区左上角单击一次"};
        CheckBox type=new CheckBox{Text="允许输入上面这段文字"};
        Button go=new Button{Text="授权本次"},refresh=new Button{Text="刷新窗口"};
        Label status=new Label();
        Target active;
        string text;
        bool clicking,clicked,waiting,running;
        int attempts;
        DateTime deadline;
        uint last;
        public Controller(string value,bool pointer){
            text=value;clicking=pointer;
            Text="艾特智绘 · 电脑操作授权";
            Font=new Font("Microsoft YaHei UI",10);
            FormBorderStyle=FormBorderStyle.FixedDialog;MaximizeBox=false;MinimizeBox=false;TopMost=true;
            StartPosition=FormStartPosition.CenterScreen;
            ClientSize=new Size(490,412);
            Add(windows,16,12,352,32);Add(refresh,374,10,100,32);
            Add(new TextBox{Text=text,ReadOnly=true,Multiline=true,ScrollBars=ScrollBars.Vertical},16,52,458,89);
            Add(observe,16,145,460,28);Add(type,16,174,460,28);Add(click,16,203,460,28);
            click.Visible=pointer;
            Add(new Label{Text="只操作空白记事本。请将两个窗口并排，授权后手动点击目标编辑区。移动鼠标、按键或切换窗口即暂停。"},16,239,458,54);
            Add(status,16,298,458,54);
            Add(go,16,358,130,38);
            var hold=new Button{Text="暂停"};Add(hold,154,358,136,38);
            var end=new Button{Text="停止并接管",BackColor=Color.MistyRose};Add(end,298,358,176,38);
            hold.Click+=delegate{pause=true;};
            end.Click+=delegate{stop=true;Close();};
            refresh.Click+=delegate{LoadWindows();};
            go.Click+=delegate{
                var selected=windows.SelectedItem as Target;
                if(selected==null||!observe.Checked||!type.Checked||(clicking&&!clicked&&!click.Checked)){
                    status.Text="请选择窗口并分别勾选需要的权限。";return;
                }
                if(++attempts>6){Close();return;}
                active=selected;waiting=true;pause=false;stable=DateTime.UtcNow;
                windows.Enabled=refresh.Enabled=go.Enabled=observe.Enabled=type.Enabled=click.Enabled=false;
                deadline=DateTime.UtcNow.AddSeconds(25);last=Last();
                status.Text="请点击所选记事本的空白编辑区，然后松开鼠标，等待一秒。";
                Report("waiting");
            };
            var timer=new System.Windows.Forms.Timer{Interval=55};
            timer.Tick+=delegate{timer.Stop();try{TickAction();}finally{if(!IsDisposed)timer.Start();}};
            Shown+=delegate{LoadWindows();Report("waiting");timer.Start();};
        }
        void Add(Control c,int x,int y,int w,int h){Controls.Add(c);c.SetBounds(x,y,w,h);}
        void LoadWindows(){
            windows.Items.Clear();
            foreach(var item in List())windows.Items.Add(item);
            if(windows.Items.Count==1)windows.SelectedIndex=0;
            status.Text=windows.Items.Count==0?"请打开普通权限的空白记事本，保持窗口可见，再点刷新。":"已识别 "+windows.Items.Count+" 个记事本编辑区。未读取文档。";
        }
        DateTime stable;
        void Halt(){
            running=waiting=pause=false;
            observe.Checked=type.Checked=click.Checked=false;
            go.Enabled=observe.Enabled=type.Enabled=click.Enabled=true;
            windows.Enabled=refresh.Enabled=prefix.Length==0&&!clicked;
            status.Text="已暂停 · "+prefix.Length+" 字。请核对焦点、遮挡、窗口位置与内容，再重新授权。";
            Report("paused");
        }
        void TickAction(){
            if(stop){Close();return;}
            if(!waiting&&!running){
                if(pause)Halt();
                return;
            }
            try{
                if(pause||DateTime.UtcNow>deadline){Halt();return;}
                if(waiting){
                    if(!active.Foreground()||last!=Last()||Control.MouseButtons!=MouseButtons.None){
                        stable=DateTime.UtcNow;last=Last();return;
                    }
                    if((DateTime.UtcNow-stable).TotalMilliseconds<900)return;
                    active.Guard(last);
                    active.Observe();
                    active.Guard(last);
                    Require(active.Matches(prefix));
                    if(clicking&&!clicked){active.Click(last);clicked=true;}
                    waiting=false;running=true;
                    Report("typing");return;
                }
                active.Type(last,text[prefix.Length],prefix);
                prefix+=text[prefix.Length];
                Report("typing");
                status.Text="正在操作所选记事本 · 已回读 "+prefix.Length+" / "+text.Length;
                if(prefix.Length==text.Length){
                    active.Guard(last);
                    Require(active.Matches(text));
                    outcome="verified";Close();
                }
            }catch{Halt();}
        }
    }
}
